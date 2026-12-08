/** 提供卡框渐变、金字和人物轮廓染色工具。 */
import {DETAIL, GOLD_STOPS} from '../geo'

/** 生成沿卡片对角线方向的八段金属渐变。
 * @param context 目标 Canvas 上下文。
 * @param x 渐变起点横坐标。
 * @param y 渐变起点纵坐标。
 * @param width 渐变区域宽度。
 * @param height 渐变区域高度。
 * @param colors 当前主题的八段金属色。
 * @returns 金属渐变对象。
 * 副作用：无。
 */
export function createGoldGradient(context: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, colors: readonly string[] = GOLD_STOPS): CanvasGradient {
  const gradient = context.createLinearGradient(x, y, x + width, y + height)
  colors.forEach((color, index) => gradient.addColorStop(index / (colors.length - 1), color))
  return gradient
}

/** 绘制金色渐变文字。
 * @param context 目标 Canvas 上下文。
 * @param text 要绘制的文字。
 * @param x 中心横坐标。
 * @param y 基线纵坐标。
 * @param fontSize 字号。
 * @param maxWidth 最大文字宽度。
 * @param colors 当前主题金属色。
 * @returns 无返回值。
 * 副作用：绘制描边金色文字。
 */
export function drawGoldText(context: CanvasRenderingContext2D, text: string, x: number, y: number, fontSize: number, maxWidth: number, colors: readonly string[] = GOLD_STOPS): void {
  context.save()
  context.font = `700 ${fontSize}px KaiTi, STKaiti, serif`
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.lineJoin = 'round'
  context.lineWidth = fontSize * DETAIL.nameStroke
  context.strokeStyle = '#21160a'
  context.strokeText(text, x, y, maxWidth)
  // 先绘制偏移高光，再以金色本体覆盖，只留下顶部窄亮边而非漂白整行文字。
  context.fillStyle = 'rgba(255,248,216,.48)';
  context.fillText(text, x, y - DETAIL.nameHighlightOffset, maxWidth);
  context.fillStyle = createGoldGradient(context, x - maxWidth / 2, y - DETAIL.goldTextHalfHeight, maxWidth, DETAIL.goldTextHeight, colors);
  context.fillText(text, x, y, maxWidth);
  context.restore()
}

/** 用源图透明度生成纯色剪影缓存。
 * @param source 带 alpha 的人物画布。
 * @param color 剪影颜色。
 * @returns 染色后的离屏人物画布。
 * 副作用：创建离屏画布并写入人物像素。
 */
export function tintSilhouette(source: HTMLCanvasElement, color: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = source.width
  canvas.height = source.height
  const context = canvas.getContext('2d')
  if (!context) return canvas
  context.drawImage(source, 0, 0)
  context.globalCompositeOperation = 'source-in'
  context.fillStyle = color
  context.fillRect(0, 0, canvas.width, canvas.height)
  return canvas
}
