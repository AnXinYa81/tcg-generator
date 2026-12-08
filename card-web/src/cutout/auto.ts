/** 调度双档抠图Worker；默认CPU，GPU仅由调试参数显式启用。 */
import {CUTOUT_MODELS, type CutoutDevice, type CutoutTier} from './model-cache';

export type {CutoutTier} from './model-cache';

export interface CutoutProgress {
  stage: 'loading' | 'inference';
  percent: number;
  detail: string;
}

interface CutoutResponse {
  id: number;
  type: 'progress' | 'result' | 'error' | 'ready';
  stage?: 'loading' | 'inference';
  percent?: number;
  detail?: string;
  blob?: Blob;
  message?: string;
}

interface PendingRequest {
  device: CutoutDevice;
  resolve: (blob: Blob) => void;
  reject: (error: Error) => void;
  onProgress: (progress: CutoutProgress) => void;
  timeoutId: number;
}

const workers = new Map<CutoutDevice, Worker>();
const pending = new Map<number, PendingRequest>();
const CUTOUT_TIMEOUT_MS = 45_000;
let nextRequestId = 1;
let generation = 0;
let preloadStarted = false;
let preloadReady = false;
let preloadUpdate: ((progress: CutoutProgress) => void) | undefined;
const preloadSubscribers = new Set<(progress: CutoutProgress) => void>();

/** 停止指定设备线程并结算等待任务。
 * @param device 需要停止的设备。
 * @param error 失败或取消原因。
 * @returns 无返回值。
 * 副作用：释放Worker，拒绝其等待任务。
 */
function stopWorker(device: CutoutDevice, error: Error): void {
  workers.get(device)?.terminate();
  workers.delete(device);
  if (device === 'cpu') preloadStarted = false;
  for (const [id, request] of pending) {
    if (request.device !== device) continue;
    window.clearTimeout(request.timeoutId);
    pending.delete(id);
    request.reject(error);
  }
}

/** 复用每种设备的独立线程，避免CPU和WebGPU运行时互相污染。
 * @param device 执行设备。
 * @returns 可接收任务的Worker。
 * 副作用：按需启动线程并注册消息监听。
 */
function getWorker(device: CutoutDevice): Worker {
  const existing = workers.get(device);
  if (existing) return existing;
  const worker = new Worker(new URL('./cutout.worker.ts', import.meta.url), {type: 'module'});
  worker.addEventListener('message', (event: MessageEvent<CutoutResponse>) => {
    const response = event.data;
    if (response.id === 0) {
      if (response.type === 'ready') {
        preloadReady = true;
        preloadStarted = true;
        preloadUpdate?.({stage: 'loading', percent: 100, detail: '模型预加载完成'});
      } else if (response.type === 'progress' && response.stage) {
        preloadUpdate?.({
          stage: response.stage,
          percent: response.percent ?? 0,
          detail: response.detail ?? '',
        });
      }
      return;
    }
    const request = pending.get(response.id);
    if (!request) return;
    if (response.type === 'progress' && response.stage) {
      request.onProgress({stage: response.stage, percent: response.percent ?? 0, detail: response.detail ?? ''});
      return;
    }
    pending.delete(response.id);
    window.clearTimeout(request.timeoutId);
    if (response.type === 'result' && response.blob) request.resolve(response.blob);
    else request.reject(new Error(response.message ?? '本地抠图失败'));
  });
  worker.addEventListener('error', event => stopWorker(device, new Error(event.message || '抠图线程启动失败')));
  workers.set(device, worker);
  return worker;
}

/** 按调用方请求预加载CPU主模型，首页不自动调用，失败允许上传任务重试。
 * @returns 无返回值。
 * 副作用：后台下载与模型预热，不修改卡面、不弹窗。
 */
export function preloadAutoMask(onProgress?: (progress: CutoutProgress) => void): void {
  if (onProgress) {
    preloadSubscribers.add(onProgress);
    if (preloadReady) onProgress({stage: 'loading', percent: 100, detail: '模型已就绪'});
  }
  preloadUpdate = progress => preloadSubscribers.forEach(subscriber => subscriber(progress));
  if (preloadStarted) return;
  preloadStarted = true;
  getWorker('cpu').postMessage({id: 0, type: 'preload', tier: 'quick', device: 'cpu'});
}

/** 取消图片任务，保留空闲线程与已经完成的模型会话。
 * @returns 无返回值。
 * 副作用：取消当前任务并释放忙碌线程。
 */
export function cancelAutoMask(): void {
  generation += 1;
  for (const device of new Set([...pending.values()].map(request => request.device))) {
    stopWorker(device, new Error('抠图任务已取消'));
  }
}

/** 释放页面持有的所有后台线程。
 * @returns 无返回值。
 * 副作用：终止预加载和图片任务。
 */
export function disposeAutoMask(): void {
  cancelAutoMask();
  for (const device of [...workers.keys()]) stopWorker(device, new Error('页面已关闭'));
  preloadSubscribers.clear();
  preloadUpdate = undefined;
}

/** 向设备线程派发任务，整个GPU回退链共用一个45秒截止时间。
 * @param source 保留在主线程的源图。
 * @param imageHash 解码Worker计算的降采样像素SHA-256。
 * @param tier 快抠或精抠。
 * @param device 本次设备。
 * @param deadline 整次任务截止时间。
 * @param version 取消代号。
 * @param onProgress 下载和推理状态。
 * @returns 人物蒙版Blob。
 * 副作用：复制并转移ImageBitmap。
 */
async function run(
  source: ImageBitmap, imageHash: string, tier: CutoutTier, device: CutoutDevice, deadline: number,
  version: number, onProgress: (progress: CutoutProgress) => void,
): Promise<Blob> {
  const bitmap = await createImageBitmap(source);
  if (version !== generation) {
    bitmap.close();
    throw new Error('抠图任务已取消');
  }
  const id = nextRequestId++;
  return new Promise((resolve, reject) => {
    const timeoutId = window.setTimeout(() => {
      stopWorker(device, new Error('抠图超过45秒，已保留当前图片，可重新尝试'));
    }, Math.max(1, deadline - performance.now()));
    pending.set(id, {device, resolve, reject, onProgress, timeoutId});
    try {
      getWorker(device).postMessage({
        id, type: 'cutout', bitmap, imageHash, tier, device,
        bypassCache: new URLSearchParams(location.search).get('force') === 'gpu',
      }, [bitmap]);
    } catch (error: unknown) {
      pending.delete(id);
      window.clearTimeout(timeoutId);
      bitmap.close();
      reject(error instanceof Error ? error : new Error('无法启动本地抠图'));
    }
  });
}

/** 默认CPU执行512快抠与1024精抠；GPU仅由?force=gpu调试覆盖。
 * @param source 已定向的上传位图。
 * @param imageHash 解码Worker基于1024px内图像像素计算的SHA-256。
 * @param onProgress 下载真实百分比和推理阶段。
 * @param tier 档位，默认快抠。
 * @returns 按降采样图像hash和档位缓存的PNG蒙版。
 * 副作用：本地推理及IndexedDB读写，图片不会上传。
 */
export async function createAutoMask(
  source: ImageBitmap, imageHash: string, onProgress: (progress: CutoutProgress) => void,
  tier: CutoutTier = 'quick',
): Promise<Blob> {
  const version = generation;
  const deadline = performance.now() + CUTOUT_TIMEOUT_MS;
  const force = new URLSearchParams(location.search).get('force');
  const device: CutoutDevice = force === 'gpu' ? 'gpu' : 'cpu';
  if (import.meta.env.DEV) {
    console.info('[cutout-runtime] ' + JSON.stringify({
      device,
      model: CUTOUT_MODELS[tier],
      debugOverride: force === 'gpu'
    }));
  }
  return run(source, imageHash, tier, device, deadline, version, onProgress);
}
