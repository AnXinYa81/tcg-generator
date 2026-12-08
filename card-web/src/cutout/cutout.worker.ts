/** 在独立线程执行CPU快抠与精抠，缓存模型会话、真实下载进度和双档结果。 */
import type {Config} from '@imgly/background-removal';
import {AUTOMATIC_MASK_VERSION, mergeConfidentCoverage, refineAutomaticMask} from './refine-mask';
import {
  CUTOUT_MODELS, RECOVERY_MODEL, installModelCacheFetch, MODEL_PUBLIC_PATH, prepareModelResources,
  readCachedBlob, saveCachedBlob,
  type CutoutDevice, type CutoutModel, type CutoutTier,
} from './model-cache';

interface CutoutRequest {
  id: number;
  type: 'preload' | 'cutout';
  bitmap?: ImageBitmap;
  imageHash?: string;
  tier: CutoutTier;
  device: CutoutDevice;
  bypassCache?: boolean;
}

let queue = Promise.resolve();
const runtimePromises = new Map<string, Promise<{
  library: typeof import('@imgly/background-removal'); config: Config;
}>>();
let downloadProgress: ((loaded: number, total: number) => void) | undefined;

/** 加载一次模型会话；下载和预热结果由当前线程后续任务复用。
 * @param device CPU或GPU运行设备。
 * @param model 主模型或衣服补全模型。
 * @returns 已就绪的库与稳定配置。
 * 副作用：预取资源、动态导入库并创建推理会话。
 */
function loadRuntime(device: CutoutDevice, model: CutoutModel) {
  const key = device + ':' + model;
  let runtimePromise = runtimePromises.get(key);
  if (!runtimePromise) {
    runtimePromise = (async () => {
      await prepareModelResources(device, (loaded, total) => downloadProgress?.(loaded, total), model);
      const library = await import('@imgly/background-removal');
      const config: Config = {
        model, device, publicPath: MODEL_PUBLIC_PATH,
        // 已在专用Worker内运行，禁止再次嵌套代理Worker。
        proxyToWorker: false, output: {format: 'image/png'},
      };
      await library.preload(config);
      return {library, config};
    })().catch((error: unknown) => {
      runtimePromises.delete(key);
      throw error;
    });
    runtimePromises.set(key, runtimePromise);
  }
  return runtimePromise;
}

/** 输出可复核的阶段计时。
 * @param id 任务编号。
 * @param phase 阶段名称。
 * @param start 阶段开始时间。
 * @param details 档位、设备或命中信息。
 * @returns 无返回值。
 * 副作用：输出控制台JSON记录。
 */
function reportTiming(id: number, phase: string, start: number, details: Record<string, unknown> = {}): void {
  if (!import.meta.env.DEV) return;
  console.info('[cutout-timing] ' + JSON.stringify({
    id, phase, durationMs: Number((performance.now() - start).toFixed(2)), ...details,
  }));
}

/** 将已降采样图片转成模型需要的尺寸与PNG输入。
 * @param bitmap 上传图片。
 * @param edge 快抠512或精抠1024输入边长。
 * @returns 模型PNG输入。
 * 副作用：在Worker离屏画布读写图像像素。
 */
async function prepareSource(bitmap: ImageBitmap, edge: number): Promise<Blob> {
  const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const modelCanvas = new OffscreenCanvas(width, height);
  const modelContext = modelCanvas.getContext('2d', {willReadFrequently: true});
  if (!modelContext) throw new Error('无法准备模型输入');
  modelContext.drawImage(bitmap, 0, 0, width, height);
  return modelCanvas.convertToBlob({type: 'image/png'});
}

/** 先拒绝无可信种子的噪声，再修复自动蒙版内部孔洞，保留软边与裁切边界。
 * @param blob 模型输出PNG。
 * @returns 已修整的白色蒙版PNG。
 * 副作用：通过OffscreenCanvas读写alpha数据。
 */
async function refineMask(blob: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(blob);
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const context = canvas.getContext('2d', {willReadFrequently: true});
  if (!context) {
    bitmap.close();
    throw new Error('无法创建抠图蒙版');
  }

  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  refineAutomaticMask(image.data, canvas.width, canvas.height);
  for (let offset = 0; offset < image.data.length; offset += 4) {
    image.data[offset] = 255;
    image.data[offset + 1] = 255;
    image.data[offset + 2] = 255;
  }

  context.putImageData(image, 0, 0);
  return canvas.convertToBlob({type: 'image/png'});
}

/** 以主模型前景为锚点，使用备用模型确定内部恢复漏区。
 * @param precise 已修整的精抠蒙版。
 * @param quick 已修整的快抠蒙版。
 * @returns 排除独立误检、保留窄软边的主模型尺寸PNG。
 * 副作用：创建离屏画布、读取alpha并释放临时位图。
 */
async function mergeMaskCoverage(precise: Blob, quick: Blob): Promise<Blob> {
  const preciseBitmap = await createImageBitmap(precise);
  let quickBitmap: ImageBitmap | undefined;
  try {
    quickBitmap = await createImageBitmap(quick);
    const canvas = new OffscreenCanvas(preciseBitmap.width, preciseBitmap.height);
    const context = canvas.getContext('2d', {willReadFrequently: true});
    if (!context) throw new Error('无法融合两档人物蒙版');
    context.drawImage(preciseBitmap, 0, 0);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(quickBitmap, 0, 0, canvas.width, canvas.height);
    const quickPixels = context.getImageData(0, 0, canvas.width, canvas.height);
    mergeConfidentCoverage(pixels.data, quickPixels.data, canvas.width, canvas.height);
    context.putImageData(pixels, 0, 0);
    return await canvas.convertToBlob({type: 'image/png'});
  } finally {
    preciseBitmap.close();
    quickBitmap?.close();
  }
}


/** 处理预加载或图片任务，失败回传主线程以保留当前图片并允许重试。
 * @param request 档位、设备、任务编号和可选位图。
 * @returns 本次任务结束。
 * 副作用：本地推理、缓存写入、关闭输入位图并回传结果。
 */
async function processImage(request: CutoutRequest): Promise<void> {
  const started = performance.now();
  let activePhase = '加载模型';
  let phaseStart = started;
  const label = request.tier === 'quick' ? '快抠' : '精抠';
  const sendProgress = (stage: 'loading' | 'inference', percent: number, detail: string): void => {
    self.postMessage({type: 'progress', id: request.id, stage, percent, detail});
  };
  downloadProgress = (loaded, total) => {
    const percent = Math.min(100, Math.floor(loaded / Math.max(1, total) * 100));
    sendProgress('loading', percent, '加载模型 ' + percent + '%');
  };
  try {
    installModelCacheFetch();
    if (request.type === 'preload') {
      await loadRuntime(request.device, CUTOUT_MODELS.quick);
      reportTiming(request.id, '加载模型', started, {preload: true, device: request.device});
      sendProgress('loading', 100, '模型预加载完成');
      self.postMessage({type: 'ready', id: request.id});
      return;
    }
    const bitmap = request.bitmap;
    if (!bitmap) throw new Error('缺少输入图片');
    activePhase = '模型输入准备';
    phaseStart = performance.now();
    sendProgress('loading', 0, '读取图片');
    const edge = request.tier === 'quick' ? 512 : 1024;
    const model = CUTOUT_MODELS[request.tier];
    const imageHash = request.imageHash;
    if (!imageHash) throw new Error('缺少图片内容哈希');
    const modelInput = await prepareSource(bitmap, edge);
    reportTiming(request.id, activePhase, phaseStart, {tier: request.tier, edge});
    const cacheKey = imageHash + ':' + bitmap.width + 'x' + bitmap.height + ':' +
      request.tier + ':' + model + ':' + AUTOMATIC_MASK_VERSION;
    const cached = request.bypassCache ? undefined : await readCachedBlob('masks', cacheKey);
    if (cached) {
      for (const phase of ['加载模型', '推理', '后处理']) {
        reportTiming(request.id, phase, performance.now(), {skipped: true, cacheHit: true, tier: request.tier});
      }
      self.postMessage({type: 'result', id: request.id, blob: cached, cacheHit: true, tier: request.tier});
      return;
    }
    activePhase = '加载模型';
    phaseStart = performance.now();
    sendProgress('loading', 0, '加载模型 0%');
    const {library, config} = await loadRuntime(request.device, model);
    reportTiming(request.id, activePhase, phaseStart, {tier: request.tier, device: request.device});
    activePhase = '推理';
    phaseStart = performance.now();
    sendProgress('inference', 0, label + '识别人物');
    const modelMask = await library.segmentForeground(modelInput, config);
    let quickMask: Blob | undefined;
    let quickFallbackComputed = false;
    {
      const quickKey = imageHash + ':' + bitmap.width + 'x' + bitmap.height +
        ':recovery:' + RECOVERY_MODEL + ':' + AUTOMATIC_MASK_VERSION;
      quickMask = request.bypassCache ? undefined : await readCachedBlob('masks', quickKey);
      if (!quickMask) {
        // 快抠和直接精抠均需建立同一设备的低分辨率补全结果，缓存独立于最终蒙版。
        const quickInput = await prepareSource(bitmap, 512);
        const fallbackRuntime = await loadRuntime(request.device, RECOVERY_MODEL);
        const quickModelMask = await fallbackRuntime.library.segmentForeground(quickInput, fallbackRuntime.config);
        quickMask = await refineMask(quickModelMask);
        await saveCachedBlob('masks', quickKey, quickMask);
        quickFallbackComputed = true;
      }
    }
    reportTiming(request.id, activePhase, phaseStart, {
      tier: request.tier, device: request.device, quickFallbackComputed,
    });
    activePhase = '后处理';
    phaseStart = performance.now();
    sendProgress('inference', 0, '优化边缘');
    const preciseMask = await refineMask(modelMask);
    const mask = quickMask ? await mergeMaskCoverage(preciseMask, quickMask) : preciseMask;
    await saveCachedBlob('masks', cacheKey, mask);
    reportTiming(request.id, activePhase, phaseStart, {tier: request.tier, model, seededRecovery: true});
    self.postMessage({type: 'result', id: request.id, blob: mask, cacheHit: false, tier: request.tier});
  } catch (error: unknown) {
    reportTiming(request.id, activePhase, phaseStart, {
      failed: true, tier: request.tier, device: request.device,
      error: error instanceof Error ? error.message : String(error),
    });
    self.postMessage({
      id: request.id, type: 'error', message: error instanceof Error ? error.message : '本地抠图失败',
    });
  } finally {
    request.bitmap?.close();
    downloadProgress = undefined;
  }
}

self.addEventListener('message', (event: MessageEvent<CutoutRequest>) => {
  queue = queue.then(() => processImage(event.data));
});
