/** 生成一次并缓存程序化噪声和蚀刻纹理。 */
import {CARD, DETAIL, FX, TEXTURE} from '../geo';
import {THEME_PRESETS, type ThemePreset} from '../theme/presets';

/** 创建可重复的灰度噪声纹理。
 * @returns 128×128 噪声画布。
 * 副作用：创建并填充离屏画布。
 */
export function createNoiseTexture(): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = TEXTURE.size
  canvas.height = TEXTURE.size
  const context = canvas.getContext('2d')
  if (!context) return canvas
  const data = context.createImageData(TEXTURE.size, TEXTURE.size)
  let seed = 51821
  for (let index = 0; index < data.data.length; index += 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    const value = seed >>> 24
    data.data[index] = value
    data.data[index + 1] = value
    data.data[index + 2] = value
    data.data[index + 3] = 255
  }
  context.putImageData(data, 0, 0)
  return canvas
}

/** 创建斜向重复蚀刻纹。
 * @param spacing 纹理间距。
 * @param line 线宽。
 * @returns 平铺纹理画布。
 * 副作用：创建并绘制离屏画布。
 */
export function createEtchTexture(spacing: number, line: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = spacing;
  canvas.height = spacing;
  const context = canvas.getContext('2d');
  if (!context) return canvas;
  context.strokeStyle = 'rgba(255,226,157,.68)';
  context.lineWidth = line;
  context.beginPath();
  for (let offset = -spacing; offset <= spacing; offset += spacing) {
    context.moveTo(offset, 0);
    context.lineTo(offset + spacing, spacing);
  }
  context.stroke();
  return canvas
}

/** 创建阶段2完整纹理集合。
 * @returns 噪声、细蚀刻与宽蚀刻画布。
 * 副作用：一次性创建三张离屏画布。
 */
export function createTextures(): { noise: HTMLCanvasElement; etch: HTMLCanvasElement; wideEtch: HTMLCanvasElement } {
  return {
    noise: createNoiseTexture(),
    etch: createEtchTexture(TEXTURE.etch.spacing, TEXTURE.etch.line),
    wideEtch: createEtchTexture(TEXTURE.wide.spacing, TEXTURE.wide.line)
  }
}

/** 创建供动画帧复用的色带、扫光、指针辉光和暗角画布。
 * @param theme 当前主题光色及色带。
 * @param hueOffset 用户指定的色相偏移。
 * @returns 全息动画会反复绘制的缓存图像。
 * 副作用：创建四张离屏 Canvas 和预先计算的渐变。
 */
export function createFxTextures(theme: ThemePreset = THEME_PRESETS.SSR, hueOffset = 0): {
  holo: HTMLCanvasElement;
  sweep: HTMLCanvasElement;
  pointer: HTMLCanvasElement;
  vignette: HTMLCanvasElement
} {
  const holo = document.createElement('canvas')
  holo.width = DETAIL.hologramWidth
  holo.height = DETAIL.textureRowHeight
  const hc = holo.getContext('2d')
  if (hc) {
    const gradient = hc.createLinearGradient(0, 0, holo.width, 0)
    theme.holoHues.forEach((hue, index) => gradient.addColorStop(index / (theme.holoHues.length - 1), `hsl(${(hue + hueOffset) % 360},100%,60%)`))
    hc.fillStyle = gradient
    hc.fillRect(0, 0, holo.width, DETAIL.textureRowHeight)
  }
  const sweep = document.createElement('canvas')
  sweep.width = FX.sweepWidth
  sweep.height = DETAIL.textureRowHeight
  const sc = sweep.getContext('2d')
  if (sc) {
    const gradient = sc.createLinearGradient(0, 0, FX.sweepWidth, 0)
    gradient.addColorStop(0, 'rgba(255,255,255,0)')
    gradient.addColorStop(.5, theme.light)
    gradient.addColorStop(1, 'rgba(255,255,255,0)')
    sc.fillStyle = gradient
    sc.fillRect(0, 0, FX.sweepWidth, DETAIL.textureRowHeight)
  }
  const pointer = document.createElement('canvas')
  pointer.width = FX.pointerRadius * 2
  pointer.height = FX.pointerRadius * 2
  const pc = pointer.getContext('2d')
  if (pc) {
    const gradient = pc.createRadialGradient(FX.pointerRadius, FX.pointerRadius, 0, FX.pointerRadius, FX.pointerRadius, FX.pointerRadius)
    gradient.addColorStop(0, `rgba(${theme.lightRgb},${FX.pointerAlpha})`)
    gradient.addColorStop(1, 'rgba(255,255,255,0)')
    pc.fillStyle = gradient
    pc.fillRect(0, 0, pointer.width, pointer.height)
  }
  const vignette = document.createElement('canvas')
  vignette.width = CARD.w
  vignette.height = CARD.h
  const vc = vignette.getContext('2d')
  if (vc) {
    const gradient = vc.createRadialGradient(CARD.w / 2, CARD.h / 2, DETAIL.vignetteInner, CARD.w / 2, CARD.h / 2, DETAIL.vignetteOuter)
    gradient.addColorStop(0, 'rgba(0,0,0,0)')
    gradient.addColorStop(1, `rgba(0,0,0,${FX.vignette})`)
    vc.fillStyle = gradient
    vc.fillRect(0, 0, vignette.width, vignette.height)
  }
  return {holo, sweep, pointer, vignette}
}
