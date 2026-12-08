/** 检查原图场景可用性，并严格使用反向人物alpha生成无人物背景素材。 */
import {SCENE} from '../geo';

export interface OriginalSceneResult {
  image?: HTMLCanvasElement;
  reason?: string;
}

/** 使用小图样本识别透明原图、纯白背景及没有场景的蒙版。
 * @param source 已降采样的原始人物图。
 * @param mask 已完成的人物alpha蒙版，未完成时省略。
 * @returns 场景不可用的原因；可用则为空。
 * 副作用：分配小画布并读取采样像素，不修改原图或蒙版。
 */
function unavailableReason(source: ImageBitmap, mask?: HTMLCanvasElement): string | undefined {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d', {willReadFrequently: true});
  if (!ctx) throw new Error('无法检查原图背景');
  ctx.drawImage(source, 0, 0, 64, 64);
  const pixels = ctx.getImageData(0, 0, 64, 64).data;
  let transparent = 0;
  let borderWhite = 0;
  let borderCount = 0;
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    const offset = (y * 64 + x) * 4;
    if (pixels[offset + 3] < 250) transparent++;
    if (x < 2 || x > 61 || y < 2 || y > 61) {
      borderCount++;
      if (pixels[offset] >= SCENE.whiteThreshold && pixels[offset + 1] >= SCENE.whiteThreshold
        && pixels[offset + 2] >= SCENE.whiteThreshold) borderWhite++;
    }
  }
  if (transparent / 4096 > .01) return '人物原图带透明区域，没有完整场景，已改用星夜预设。';
  if (borderWhite / borderCount >= SCENE.whiteBorderRatio) return '人物原图为白底，已改用星夜预设。';
  if (!mask) return undefined;
  ctx.clearRect(0, 0, 64, 64);
  ctx.drawImage(mask, 0, 0, 64, 64);
  const maskPixels = ctx.getImageData(0, 0, 64, 64).data;
  let remaining = 0;
  let whiteRemaining = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const alpha = 1 - maskPixels[i + 3] / 255;
    remaining += alpha;
    if (pixels[i] >= SCENE.whiteThreshold && pixels[i + 1] >= SCENE.whiteThreshold
      && pixels[i + 2] >= SCENE.whiteThreshold) whiteRemaining += alpha;
  }
  if (remaining / 4096 < SCENE.maskMinimumBackground) return '去除人物后没有足够场景，已改用星夜预设。';
  if (whiteRemaining / remaining >= SCENE.whiteBackgroundRatio) return '去除人物后主要是白底，已改用星夜预设。';
  return undefined;
}

/** 原图乘以一减人物蒙版，去掉人物像素，未完成蒙版时临时返回整张图。
 * @param source 原图位图。
 * @param mask 已完成的alpha蒙版；不传代表仍在等待。
 * @returns 透明场景素材或自动回退原因。
 * 副作用：创建离屏画布，不补画遮挡区域，不改变人物/fit。
 */
export function prepareOriginalScene(source: ImageBitmap, mask?: HTMLCanvasElement): OriginalSceneResult {
  const reason = unavailableReason(source, mask);
  if (reason) return {reason};
  const image = document.createElement('canvas');
  image.width = source.width;
  image.height = source.height;
  const ctx = image.getContext('2d');
  if (!ctx) throw new Error('无法创建去人物背景');
  ctx.drawImage(source, 0, 0);
  if (mask) {
    // destination-out逐像素得到原图alpha × (1-maskAlpha)，不保留整幅人物重影。
    ctx.globalCompositeOperation = 'destination-out';
    ctx.drawImage(mask, 0, 0, image.width, image.height);
  }
  return {image};
}
