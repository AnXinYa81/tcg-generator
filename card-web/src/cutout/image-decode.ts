/** 调度图片解码Worker，并向页面只返回缩小位图及Worker生成的内容哈希。 */

export interface DecodedImage {
  bitmap: ImageBitmap;
  hash: string;
}

interface DecodeResponse {
  id: number;
  type: 'result' | 'error';
  bitmap?: ImageBitmap;
  hash?: string;
  message?: string;
}

interface PendingDecode {
  resolve: (image: DecodedImage) => void;
  reject: (error: Error) => void;
  timeoutId: number;
}

const pending = new Map<number, PendingDecode>();
const DECODE_TIMEOUT_MS = 60_000;
let worker: Worker | undefined;
let nextRequestId = 1;

/** 拒绝所有等待请求并释放失效Worker。
 * @param error 当前线程故障。
 * @returns 无返回值。
 * 副作用：终止Worker并清理等待计时器。
 */
function failWorker(error: Error): void {
  worker?.terminate();
  worker = undefined;
  for (const [id, request] of pending) {
    window.clearTimeout(request.timeoutId);
    pending.delete(id);
    request.reject(error);
  }
}

/** 按需启动解码Worker并注册响应处理。
 * @returns 图片解码Worker。
 * 副作用：首次调用时创建模块Worker。
 */
function getWorker(): Worker {
  if (worker) return worker;
  const decoder = new Worker(new URL('./decode.worker.ts', import.meta.url), {type: 'module'});
  decoder.addEventListener('message', (event: MessageEvent<DecodeResponse>) => {
    const response = event.data;
    const request = pending.get(response.id);
    if (!request) {
      response.bitmap?.close();
      return;
    }
    pending.delete(response.id);
    window.clearTimeout(request.timeoutId);
    if (response.type === 'result' && response.bitmap && response.hash) {
      request.resolve({bitmap: response.bitmap, hash: response.hash});
    } else {
      request.reject(new Error(response.message ?? '图片解码失败'));
    }
  });
  decoder.addEventListener('error', event => failWorker(new Error(event.message || '图片解码线程启动失败')));
  worker = decoder;
  return decoder;
}

/** 在Worker内解码图片并返回最长边不超过1024px的EXIF校正位图。
 * @param file 已通过格式和20MiB大小校验的图片。
 * @returns 降采样位图及基于其像素数据生成的SHA-256。
 * 副作用：向Worker发送Blob引用，不复制或哈希完整上传文件。
 */
export function decodeImageFile(file: File): Promise<DecodedImage> {
  const id = nextRequestId++;
  return new Promise((resolve, reject) => {
    const timeoutId = window.setTimeout(() => {
      failWorker(new Error('图片解码超过60秒，请尝试更小的图片'));
    }, DECODE_TIMEOUT_MS);
    pending.set(id, {resolve, reject, timeoutId});
    try {
      getWorker().postMessage({id, blob: file});
    } catch (error: unknown) {
      const request = pending.get(id);
      if (request) {
        pending.delete(id);
        window.clearTimeout(request.timeoutId);
      }
      reject(error instanceof Error ? error : new Error('无法启动图片解码'));
    }
  });
}
