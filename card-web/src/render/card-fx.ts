/** 复用预渲染材质，每帧只绘制全息、扫光、星芒和暗角。 */
import {CARD, CARD_BASE, DETAIL, FX, ORIGIN, TEXTURE} from '../geo'
import {THEME_PRESETS} from '../theme/presets';
import type {CardState, ThemeKey} from '../types'
import {createFxTextures} from './textures'

export interface FxCache {
  theme: ThemeKey;
  hue: number;
  textures: ReturnType<typeof createFxTextures>
  etch: CanvasPattern | null
  clip: Path2D
  starX: Float32Array
  starY: Float32Array
  starSize: Float32Array
}

/** 使用固定种子生成星芒位置和半径并缓存图案与路径。
 * @param context 特效层上下文。
 * @param etch 程序化蚀刻纹理。
 * @returns 动画所需的只读缓存。
 * 副作用：创建离屏材质、路径与数组，必须在循环外调用。
 */
export function createFxCache(context: CanvasRenderingContext2D, etch: HTMLCanvasElement): FxCache {
  const starX = new Float32Array(FX.stars)
  const starY = new Float32Array(FX.stars)
  const starSize = new Float32Array(FX.stars)
  let seed = FX.starSeed
  for (let index = 0; index < FX.stars; index += 1) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    starX[index] = seed / 4294967296 * CARD.w
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    starY[index] = seed / 4294967296 * CARD.h
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    starSize[index] = DETAIL.starMinRadius + seed / 4294967296 * DETAIL.starRadiusRange
  }
  const clip = new Path2D()
  clip.roundRect(0, 0, CARD.w, CARD.h, CARD_BASE.radius)
  return {
    theme: 'SSR',
    hue: 0,
    textures: createFxTextures(),
    etch: context.createPattern(etch, 'repeat'),
    clip,
    starX,
    starY,
    starSize
  }
}

/** 仅在主题或色相变化时重建特效材质，动画帧不分配材质。
 * @param cache 可复用特效缓存。
 * @param style 当前风格参数。
 * @returns 无返回值。
 * 副作用：替换离屏纹理并记录主题与偏移。
 */
export function updateFxTheme(cache: FxCache, style: CardState['style']): void {
  if (cache.theme === style.theme && cache.hue === style.hue) return;
  cache.textures = createFxTextures(THEME_PRESETS[style.theme], style.hue);
  cache.theme = style.theme;
  cache.hue = style.hue;
}

/** 重绘特效层，循环中不创建图片、画布、渐变、正则或对象。
 * @param context 已还原静态底图的卡面上下文。
 * @param state 当前卡片状态。
 * @param cache 预制特效材质。
 * @param pointerX 指针横向归一化坐标，范围负一至一。
 * @param pointerY 指针纵向归一化坐标，范围零至一。
 * @param time 动画时钟毫秒。
 * @returns 无返回值。
 * 副作用：在卡面圆角范围内叠加特效，不接触人物画布。
 */
export function drawCardFx(context: CanvasRenderingContext2D, state: CardState, cache: FxCache, pointerX: number, pointerY: number, time: number): void {
  const theme = THEME_PRESETS[cache.theme];
  const holo = Math.min(1, Math.max(0, state.style.holo));
  context.save()
  context.translate(ORIGIN.x, ORIGIN.y)
  context.clip(cache.clip)
  context.save()
  context.globalCompositeOperation = 'color-dodge'
  context.globalAlpha = FX.holoAlpha * holo
  context.translate(CARD.w / 2, CARD.h / 2)
  context.rotate((FX.holoAngle + pointerX * FX.holoPointer) * Math.PI / 180)
  context.drawImage(cache.textures.holo, -CARD.w, -CARD.h, CARD.w * 2, CARD.h * 2)
  context.restore()

  context.globalCompositeOperation = 'overlay'
  context.globalAlpha = TEXTURE.etchAlpha * holo
  if (cache.etch) {
    context.fillStyle = cache.etch
    context.fillRect(0, 0, CARD.w, CARD.h)
  }
  context.globalCompositeOperation = 'screen'
  context.globalAlpha = FX.sweepAlpha * holo
  const sweepX = (pointerX + 1) / 2 * CARD.w
  context.drawImage(cache.textures.sweep, sweepX - FX.sweepWidth / 2, 0, FX.sweepWidth, CARD.h)
  context.globalAlpha = holo
  context.drawImage(cache.textures.pointer, sweepX - FX.pointerRadius, pointerY * CARD.h - FX.pointerRadius)
  for (let index = 0; index < FX.stars; index += 1) {
    const x = cache.starX[index]
    const y = cache.starY[index]
    const radius = cache.starSize[index]
    context.globalAlpha = FX.starAlpha * Math.min(1, Math.max(0, state.style.sparkle)) * (.5 + .5 * Math.sin(time / DETAIL.breathePeriod + index))
    context.shadowColor = theme.light
    context.shadowBlur = radius * DETAIL.starGlow
    context.fillStyle = theme.light
    context.beginPath()
    context.moveTo(x, y - radius)
    context.lineTo(x + radius * DETAIL.starArm, y - radius * DETAIL.starArm)
    context.lineTo(x + radius, y)
    context.lineTo(x + radius * DETAIL.starArm, y + radius * DETAIL.starArm)
    context.lineTo(x, y + radius)
    context.lineTo(x - radius * DETAIL.starArm, y + radius * DETAIL.starArm)
    context.lineTo(x - radius, y)
    context.lineTo(x - radius * DETAIL.starArm, y - radius * DETAIL.starArm)
    context.closePath()
    context.fill()
  }
  context.shadowBlur = 0
  context.globalAlpha = 1
  context.globalCompositeOperation = 'source-over'
  context.drawImage(cache.textures.vignette, 0, 0, CARD.w, CARD.h)
  context.restore()
}
