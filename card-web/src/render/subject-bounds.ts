/** 缓存人物可见alpha边界，供拟合、装饰中心与固定投影共用。 */
import {SUBJECT} from '../geo';

export interface SubjectBounds {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

const boundsCache = new WeakMap<HTMLCanvasElement, SubjectBounds | undefined>();

/** 在像素中寻找超过指定alpha的最小包围矩形。 */
function scanBounds(pixels: Uint8ClampedArray, width: number, height: number, threshold: number): SubjectBounds | undefined {
  let left = width, top = height, right = -1, bottom = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (pixels[(y * width + x) * 4 + 3] <= threshold) continue;
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x);
      bottom = Math.max(bottom, y);
    }
  }
  return right >= left && bottom >= top
    ? {x: left, y: top, width: right - left + 1, height: bottom - top + 1} : undefined;
}

/** 读取人物实际可见边界，忽略透明画布留白，不裁切或修改原像素。
 * @param source 已合成人物的画布；应用蒙版后由调用方替换为新画布。
 * @returns 可见区域；全透明或零尺寸时为空。
 * 副作用：每张不可变源画布只读回一次像素，弱引用缓存随源释放。
 */
export function getSubjectBounds(source: HTMLCanvasElement): SubjectBounds | undefined {
  if (boundsCache.has(source)) return boundsCache.get(source);
  if (source.width < 1 || source.height < 1) {
    boundsCache.set(source, undefined);
    return undefined;
  }
  const context = source.getContext('2d', {willReadFrequently: true});
  if (!context) throw new Error('无法读取人物可见区域');
  const pixels = context.getImageData(0, 0, source.width, source.height).data;
  // 与装饰轮廓使用同一可见阈值；整个人物都较淡时回退到非零alpha。
  const bounds = scanBounds(pixels, source.width, source.height, SUBJECT.contourAlphaThreshold)
    ?? scanBounds(pixels, source.width, source.height, 0);
  boundsCache.set(source, bounds);
  return bounds;
}
