/** 提供蒙版擦除、恢复、局部 ImageData 历史快照和画笔插值。 */

export type BrushMode = 'erase' | 'restore';

export type EdgeMode = 'shrink' | 'expand';

export interface MaskPatch {
  x: number;
  y: number;
  before: ImageData;
  after: ImageData;
}

/** 复制蒙版画布，作为弹窗内尚未应用的草稿。
 * @param source 原人物蒙版。
 * @returns 独立副本。
 * 副作用：分配一张离屏画布。
 */
export function cloneMask(source: HTMLCanvasElement): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = source.width;
  canvas.height = source.height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('无法创建蒙版草稿');
  context.drawImage(source, 0, 0);
  return canvas;
}

/** 生成指定可见度的全白人物蒙版。
 * @param width 蒙版像素宽度。
 * @param height 蒙版像素高度。
 * @returns alpha 全部为指定值的蒙版画布。
 * 副作用：分配并绘制一张画布。
 */
export function createSolidMask(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('无法创建人物蒙版');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, width, height);
  return canvas;
}

/** 截取单个线段影响范围内的前后像素快照。
 * @param context 蒙版上下文。
 * @param x0 线段起点横坐标。
 * @param y0 线段起点纵坐标。
 * @param x1 线段终点横坐标。
 * @param y1 线段终点纵坐标。
 * @param radius 画笔半径。
 * @param feather 羽化范围。
 * @returns 可供撤销和重做使用的局部像素补丁。
 * 副作用：同步读取画笔影响区域的像素。
 */
export function captureMaskPatch(
  context: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  radius: number,
  feather: number,
): MaskPatch {
  const padding = Math.ceil(radius + feather + 1);
  const x = Math.max(0, Math.floor(Math.min(x0, x1) - padding));
  const y = Math.max(0, Math.floor(Math.min(y0, y1) - padding));
  const right = Math.min(context.canvas.width, Math.ceil(Math.max(x0, x1) + padding));
  const bottom = Math.min(context.canvas.height, Math.ceil(Math.max(y0, y1) + padding));
  const before = context.getImageData(x, y, Math.max(1, right - x), Math.max(1, bottom - y));
  return {x, y, before, after: before};
}

/** 用圆形柔边印章按规定间距插值，避免快速拖动留下断点。
 * @param context 蒙版上下文。
 * @param x0 线段起点横坐标。
 * @param y0 线段起点纵坐标。
 * @param x1 线段终点横坐标。
 * @param y1 线段终点纵坐标。
 * @param radius 画笔半径。
 * @param feather 羽化范围。
 * @param mode 擦除或恢复。
 * @returns 无返回值。
 * 副作用：直接绘制到蒙版画布。
 */
export function paintMaskSegment(
  context: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  radius: number,
  feather: number,
  mode: BrushMode,
): void {
  const distance = Math.hypot(x1 - x0, y1 - y0);
  const spacing = Math.max(1, radius * .22);
  const steps = Math.ceil(distance / spacing);
  const innerRadius = Math.max(0, radius - feather);
  context.save();
  context.globalCompositeOperation = mode === 'erase' ? 'destination-out' : 'source-over';
  for (let step = 0; step <= steps; step += 1) {
    const ratio = steps === 0 ? 0 : step / steps;
    const x = x0 + (x1 - x0) * ratio;
    const y = y0 + (y1 - y0) * ratio;
    if (innerRadius >= radius) {
      context.fillStyle = '#fff';
    } else {
      const gradient = context.createRadialGradient(x, y, innerRadius, x, y, radius);
      gradient.addColorStop(0, 'rgba(255, 255, 255, 1)');
      gradient.addColorStop(1, 'rgba(255, 255, 255, 0)');
      context.fillStyle = gradient;
    }
    context.beginPath();
    context.arc(x, y, radius, 0, Math.PI * 2);
    context.fill();
  }
  context.restore();
}

/** 按快照方向恢复一个蒙版局部区域。
 * @param context 蒙版上下文。
 * @param patch 已保存的局部像素快照。
 * @param direction 恢复绘制前状态或绘制后状态。
 * @returns 无返回值。
 * 副作用：用 ImageData 替换蒙版局部像素。
 */
export function restoreMaskPatch(context: CanvasRenderingContext2D, patch: MaskPatch, direction: 'before' | 'after'): void {
  context.putImageData(patch[direction], patch.x, patch.y);
}

/** 以手势起始快照为基准，在笔画覆盖范围内收缩或扩张一像素边缘。
 * @param context 目标蒙版。
 * @param baseline 手势开始时的完整像素，保证移动事件数量不改变修整强度。
 * @param from 线段起点。
 * @param to 线段终点。
 * @param radius 笔刷半径。
 * @param feather 笔刷边缘过渡。
 * @param mode 收边或补边。
 * @returns 无返回值。
 * 副作用：仅修改笔画附近alpha，不改变其他区域。
 */
export function refineMaskEdge(
  context: CanvasRenderingContext2D, baseline: ImageData,
  from: { x: number; y: number }, to: { x: number; y: number },
  radius: number, feather: number, mode: EdgeMode,
): void {
  const {width, height, data} = baseline;
  const x = Math.max(0, Math.floor(Math.min(from.x, to.x) - radius));
  const y = Math.max(0, Math.floor(Math.min(from.y, to.y) - radius));
  const right = Math.min(width, Math.ceil(Math.max(from.x, to.x) + radius));
  const bottom = Math.min(height, Math.ceil(Math.max(from.y, to.y) + radius));
  if (right <= x || bottom <= y) return;
  const patch = context.getImageData(x, y, right - x, bottom - y);
  const dx = to.x - from.x, dy = to.y - from.y;
  const lengthSquared = dx * dx + dy * dy;
  for (let py = y; py < bottom; py += 1) {
    for (let px = x; px < right; px += 1) {
      const t = lengthSquared ? Math.max(0, Math.min(1,
        ((px + .5 - from.x) * dx + (py + .5 - from.y) * dy) / lengthSquared)) : 0;
      const distance = Math.hypot(px + .5 - from.x - t * dx, py + .5 - from.y - t * dy);
      if (distance >= radius) continue;
      let alpha = mode === 'shrink' ? 255 : 0;
      for (let oy = -1; oy <= 1; oy += 1) {
        for (let ox = -1; ox <= 1; ox += 1) {
          const sx = px + ox, sy = py + oy;
          // 图像边界以边缘像素延拓，保留裁切到边界的衣服。
          const sample = data[(Math.max(0, Math.min(height - 1, sy)) * width +
            Math.max(0, Math.min(width - 1, sx))) * 4 + 3];
          alpha = mode === 'shrink' ? Math.min(alpha, sample) : Math.max(alpha, sample);
        }
      }
      const original = data[(py * width + px) * 4 + 3];
      const strength = feather > 0 ? Math.min(1, (radius - distance) / feather) : 1;
      const offset = ((py - y) * patch.width + px - x) * 4;
      patch.data[offset] = 255;
      patch.data[offset + 1] = 255;
      patch.data[offset + 2] = 255;
      patch.data[offset + 3] = Math.round(original + (alpha - original) * strength);
    }
  }
  context.putImageData(patch, x, y);
}

/** 点选删除一个独立前景区域；大区域拒绝删除，避免整个人物被误清空。
 * @param context 草稿蒙版。
 * @param x 点选横坐标。
 * @param y 点选纵坐标。
 * @returns 可撤销补丁；背景或占图超过5%的连通区返回空值。
 * 副作用：仅删除被点选的小区域及其相邻低alpha边缘。
 */
export function removeMaskRegion(context: CanvasRenderingContext2D, x: number, y: number): MaskPatch | undefined {
  const {width, height} = context.canvas;
  x = Math.floor(x);
  y = Math.floor(y);
  if (x < 0 || y < 0 || x >= width || y >= height) return undefined;
  const image = context.getImageData(0, 0, width, height);
  const start = y * width + x;
  if (image.data[start * 4 + 3] < 16) return undefined;
  const seen = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  let head = 0, tail = 1, left = x, top = y, right = x, bottom = y;
  queue[0] = start;
  seen[start] = 1;
  while (head < tail) {
    if (tail > Math.max(1, width * height * .05)) return undefined;
    const pixel = queue[head++], px = pixel % width, py = Math.floor(pixel / width);
    left = Math.min(left, px);
    top = Math.min(top, py);
    right = Math.max(right, px);
    bottom = Math.max(bottom, py);
    for (let oy = -1; oy <= 1; oy += 1) {
      for (let ox = -1; ox <= 1; ox += 1) {
        const nx = px + ox, ny = py + oy, next = ny * width + nx;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height || seen[next] ||
          image.data[next * 4 + 3] < 16) continue;
        seen[next] = 1;
        queue[tail++] = next;
      }
    }
  }
  left = Math.max(0, left - 1);
  top = Math.max(0, top - 1);
  right = Math.min(width - 1, right + 1);
  bottom = Math.min(height - 1, bottom + 1);
  const before = context.getImageData(left, top, right - left + 1, bottom - top + 1);
  const after = new ImageData(new Uint8ClampedArray(before.data), before.width, before.height);
  for (let py = top; py <= bottom; py += 1) {
    for (let px = left; px <= right; px += 1) {
      let remove = seen[py * width + px] === 1;
      if (!remove && image.data[(py * width + px) * 4 + 3] < 16) {
        for (let oy = -1; oy <= 1 && !remove; oy += 1) {
          for (let ox = -1; ox <= 1; ox += 1) {
            const nx = px + ox, ny = py + oy;
            if (nx >= 0 && ny >= 0 && nx < width && ny < height && seen[ny * width + nx]) remove = true;
          }
        }
      }
      if (remove) after.data[((py - top) * after.width + px - left) * 4 + 3] = 0;
    }
  }
  const patch = {x: left, y: top, before, after};
  context.putImageData(after, left, top);
  return patch;
}
