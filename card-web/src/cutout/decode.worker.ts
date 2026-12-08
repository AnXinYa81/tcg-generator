/** 在独立线程解码、校正方向、降采样并计算上传图像内容哈希。 */
import {MAX_DECODE_IMAGE_EDGE, readImageDimensions} from './image-metadata';

const workerScope = self as unknown as {
  postMessage: (message: unknown, transfer: Transferable[]) => void;
};

interface DecodeRequest {
  id: number;
  blob: Blob;
}

/** 对本地图片降采样，主线程只接收1024px内的位图。 */
self.addEventListener('message', event => {
  const request = event.data as DecodeRequest;
  void decode(request);
});

/** 在Worker内生成1024px内位图和像素哈希。
 * @param request 原始本地图片Blob和请求编号。
 * @returns 无返回值。
 * 副作用：解码图片并向主线程转移降采样ImageBitmap。
 */
async function decode(request: DecodeRequest): Promise<void> {
  const started = performance.now();
  let bitmap: ImageBitmap | undefined;
  try {
    const dimensions = await readImageDimensions(request.blob);
    const swapsAxes = dimensions.orientation >= 5 && dimensions.orientation <= 8;
    const orientedWidth = swapsAxes ? dimensions.height : dimensions.width;
    const orientedHeight = swapsAxes ? dimensions.width : dimensions.height;
    const longestEdge = Math.max(orientedWidth, orientedHeight);
    if (!longestEdge) throw new Error('图片尺寸无效');
    const scale = Math.min(1, MAX_DECODE_IMAGE_EDGE / longestEdge);
    const resizeWidth = Math.max(1, Math.round(orientedWidth * scale));
    const resizeHeight = Math.max(1, Math.round(orientedHeight * scale));
    bitmap = await createImageBitmap(request.blob, {
      imageOrientation: 'from-image',
      resizeWidth,
      resizeHeight,
      resizeQuality: 'high',
    });
    const decodeMs = performance.now() - started;

    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d', {willReadFrequently: true});
    if (!context) throw new Error('无法计算图片哈希');
    context.drawImage(bitmap, 0, 0);
    const pixels = context.getImageData(0, 0, bitmap.width, bitmap.height).data;
    const header = new TextEncoder().encode(bitmap.width + 'x' + bitmap.height + ':');
    const digestInput = new Uint8Array(header.length + pixels.length);
    digestInput.set(header);
    digestInput.set(pixels, header.length);
    const hashStarted = performance.now();
    const digest = await crypto.subtle.digest('SHA-256', digestInput);
    const hash = Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, '0')).join('');
    if (import.meta.env.DEV) console.info('[upload-decode-timing] ' + JSON.stringify({
      id: request.id,
      decodeMs: Number(decodeMs.toFixed(2)),
      hashMs: Number((performance.now() - hashStarted).toFixed(2)),
      sourceBytes: request.blob.size,
      width: bitmap.width,
      height: bitmap.height,
      hashedBytes: pixels.byteLength,
    }));
    workerScope.postMessage({id: request.id, type: 'result', bitmap, hash}, [bitmap]);
    bitmap = undefined;
  } catch (error: unknown) {
    bitmap?.close();
    self.postMessage({
      id: request.id,
      type: 'error',
      message: error instanceof Error ? error.message : '图片解码失败',
    });
  }
}
