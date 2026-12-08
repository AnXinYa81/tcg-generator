/** 修整自动分割蒙版内部置信度孔洞，保留外部背景和轮廓过渡。 */
export const AUTOMATIC_MASK_VERSION = 'v8-consensus-matte';

const REFINEMENT = {
  supportAlpha: 16,
  seedAlpha: 128,
  minimumHoleMean: 1.5,
  maximumHoleZeroRatio: .7,
  edgeFeather: 3,
} as const;

/** 将自动分割的前景置信度转为稳定的人物覆盖率。
 * @param pixels 自动模型输出的RGBA像素，仅修改其alpha。
 * @param width 蒙版宽度。
 * @param height 蒙版高度。
 * @returns 已补洞及已实化的像素数量。
 * 副作用：原位更新模型蒙版；不得用于原生透明图片或画笔草稿。
 */
export function refineAutomaticMask(
  pixels: Uint8ClampedArray, width: number, height: number,
): { filledPixels: number; solidPixels: number; removedPixels: number } {
  const count = width * height;
  if (width < 1 || height < 1 || pixels.length !== count * 4) {
    throw new Error('自动蒙版尺寸不匹配');
  }
  const alpha = new Uint8Array(count);
  const support = new Uint8Array(count);
  const queue = new Int32Array(count);
  for (let i = 0; i < count; i += 1) {
    alpha[i] = pixels[i * 4 + 3];
    if (alpha[i] >= REFINEMENT.supportAlpha) support[i] = 1;
  }

  // 仅有低响应、没有可信前景种子的独立区域不得被内部实化放大。
  // 不按面积删除：细发丝、分离配饰只要有可信种子就保留。
  const visited = new Uint8Array(count);
  let removedPixels = 0;
  for (let start = 0; start < count; start += 1) {
    if (!support[start] || visited[start]) continue;
    let head = 0, tail = 1, peak = 0;
    queue[0] = start;
    visited[start] = 1;
    while (head < tail) {
      const pixel = queue[head++], x = pixel % width, y = Math.floor(pixel / width);
      peak = Math.max(peak, alpha[pixel]);
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = x + dx, ny = y + dy, next = ny * width + nx;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height || visited[next] || !support[next]) continue;
          visited[next] = 1;
          queue[tail++] = next;
        }
      }
    }
    if (peak < REFINEMENT.seedAlpha) {
      for (let i = 0; i < tail; i += 1) {
        support[queue[i]] = 0;
        alpha[queue[i]] = 0;
      }
      removedPixels += tail;
    }
  }

  let filledPixels = 0;
  // 先区分与外部连通的背景和人物内部孔洞；禁止把外部背景一并填满。
  for (let start = 0; start < count; start += 1) {
    if (support[start] !== 0) continue;
    let head = 0;
    let tail = 1;
    let totalAlpha = 0;
    let zeroPixels = 0;
    let touchesBorder = false;
    queue[0] = start;
    support[start] = 2;
    while (head < tail) {
      const pixel = queue[head++];
      const x = pixel % width;
      const y = Math.floor(pixel / width);
      totalAlpha += alpha[pixel];
      if (alpha[pixel] === 0) zeroPixels += 1;
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) touchesBorder = true;
      if (x > 0 && support[pixel - 1] === 0) {
        support[pixel - 1] = 2;
        queue[tail++] = pixel - 1;
      }
      if (x < width - 1 && support[pixel + 1] === 0) {
        support[pixel + 1] = 2;
        queue[tail++] = pixel + 1;
      }
      if (y > 0 && support[pixel - width] === 0) {
        support[pixel - width] = 2;
        queue[tail++] = pixel - width;
      }
      if (y < height - 1 && support[pixel + width] === 0) {
        support[pixel + width] = 2;
        queue[tail++] = pixel + width;
      }
    }
    // 接近全零的封闭空隙仍按背景保留，避免填实发间或手臂间的真实空隙。
    if (!touchesBorder && totalAlpha / tail >= REFINEMENT.minimumHoleMean &&
      zeroPixels / tail <= REFINEMENT.maximumHoleZeroRatio) {
      for (let i = 0; i < tail; i += 1) support[queue[i]] = 1;
      filledPixels += tail;
    }
  }

  const distance = new Uint16Array(count);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const pixel = y * width + x;
      if (support[pixel] !== 1) continue;
      distance[pixel] = Math.min(REFINEMENT.edgeFeather,
        x > 0 ? distance[pixel - 1] + 1 : REFINEMENT.edgeFeather,
        y > 0 ? distance[pixel - width] + 1 : REFINEMENT.edgeFeather);
    }
  }
  for (let y = height - 1; y >= 0; y -= 1) {
    for (let x = width - 1; x >= 0; x -= 1) {
      const pixel = y * width + x;
      if (support[pixel] !== 1) continue;
      distance[pixel] = Math.min(distance[pixel],
        x < width - 1 ? distance[pixel + 1] + 1 : REFINEMENT.edgeFeather,
        y < height - 1 ? distance[pixel + width] + 1 : REFINEMENT.edgeFeather);
    }
  }
  let solidPixels = 0;
  for (let i = 0; i < count; i += 1) {
    if (support[i] !== 1) {
      pixels[i * 4 + 3] = 0;
      continue;
    }
    const coverage = Math.round(255 * Math.min(1, distance[i] / REFINEMENT.edgeFeather));
    pixels[i * 4 + 3] = Math.max(alpha[i], coverage);
    if (coverage === 255 && alpha[i] < 255) solidPixels += 1;
  }
  return {filledPixels, solidPixels, removedPixels};
}

/** 仅从备用蒙版确定的内部及其三像素软边恢复精抠漏区。
 * @param primary 主模型RGBA像素，原位更新alpha。
 * @param fallback 已完成种子筛选的备用RGBA像素。
 * @param width 两份蒙版宽度。
 * @param height 两份蒙版高度。
 * @returns 实际恢复覆盖率的像素数。
 * 副作用：不传播备用模型孤立低响应或不确定的外轮廓，不修改RGB。
 */
export function mergeConfidentCoverage(
  primary: Uint8ClampedArray, fallback: Uint8ClampedArray, width: number, height: number,
): number {
  const count = width * height;
  if (width < 1 || height < 1 || primary.length !== count * 4 || fallback.length !== count * 4) {
    throw new Error('融合蒙版尺寸不匹配');
  }
  const distance = new Uint8Array(count);
  distance.fill(255);
  const queue = new Int32Array(count);
  const agreed = new Uint8Array(count);
  const visited = new Uint8Array(count);
  // 备用区域必须与主模型的可信前景相互印证；禁止把孤立背景残片带入结果。
  for (let start = 0; start < count; start += 1) {
    if (visited[start] || fallback[start * 4 + 3] < 16) continue;
    let head = 0, tail = 1, anchors = 0;
    queue[0] = start;
    visited[start] = 1;
    while (head < tail) {
      const pixel = queue[head++], x = pixel % width, y = Math.floor(pixel / width);
      if (primary[pixel * 4 + 3] >= 128) anchors += 1;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = x + dx, ny = y + dy, next = ny * width + nx;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height || visited[next] ||
            fallback[next * 4 + 3] < 16) continue;
          visited[next] = 1;
          queue[tail++] = next;
        }
      }
    }
    if (anchors >= Math.min(8, Math.ceil(tail * .02))) {
      for (let i = 0; i < tail; i += 1) agreed[queue[i]] = 1;
    }
  }
  let head = 0, tail = 0;
  for (let i = 0; i < count; i += 1) {
    if (!agreed[i] || fallback[i * 4 + 3] < 224) continue;
    distance[i] = 0;
    queue[tail++] = i;
  }
  while (head < tail) {
    const pixel = queue[head++], x = pixel % width, y = Math.floor(pixel / width);
    if (distance[pixel] >= 3) continue;
    for (const next of [x > 0 ? pixel - 1 : -1, x < width - 1 ? pixel + 1 : -1,
      y > 0 ? pixel - width : -1, y < height - 1 ? pixel + width : -1]) {
      if (next < 0 || distance[next] !== 255 || !agreed[next]) continue;
      distance[next] = distance[pixel] + 1;
      queue[tail++] = next;
    }
  }
  let recovered = 0;
  for (let i = 0; i < count; i += 1) {
    if (distance[i] > 3) continue;
    const offset = i * 4 + 3;
    const alpha = Math.min(fallback[offset], Math.round(255 * (4 - distance[i]) / 4));
    if (alpha > primary[offset]) {
      primary[offset] = alpha;
      recovered += 1;
    }
  }
  return recovered;
}
