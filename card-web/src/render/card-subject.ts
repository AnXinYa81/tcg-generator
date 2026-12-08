/** 绘制独立L2人物与固定在L1的人物落地软影缓存。 */
import {CANVAS, CARD, CARD_BASE, ORIGIN, SUBJECT, WIN} from '../geo'
import type {CardState} from '../types'
import {getSubjectBounds} from './subject-bounds';

export interface SubjectRect {
  x: number;
  y: number;
  width: number;
  height: number
}

export interface Silhouettes {
  black: HTMLCanvasElement;
  gold: HTMLCanvasElement;
  white: HTMLCanvasElement
}

/** 提取仅供金边和浮雕使用的实心轮廓，排除人物内部alpha起伏。
 * @param source 保留原图颜色和软蒙版的人物画布。
 * @returns 白色实心轮廓；不修改人物本体及其真实透明度。
 * 副作用：读取一次源像素并创建轮廓缓存，仅在人物素材变化时调用。
 */
export function createSubjectContour(source: HTMLCanvasElement): HTMLCanvasElement {
  const contour = document.createElement('canvas');
  contour.width = source.width;
  contour.height = source.height;
  const context = contour.getContext('2d', {willReadFrequently: true});
  if (!context) throw new Error('无法创建人物装饰轮廓');
  context.drawImage(source, 0, 0);
  const pixels = context.getImageData(0, 0, contour.width, contour.height);
  for (let offset = 0; offset < pixels.data.length; offset += 4) {
    // 低alpha模型残留不生成金色噪点；有效人物区域统一覆盖，避免内部半透明成为假边缘。
    const alpha = pixels.data[offset + 3] > SUBJECT.contourAlphaThreshold ? 255 : 0;
    pixels.data[offset] = 255;
    pixels.data[offset + 1] = 255;
    pixels.data[offset + 2] = 255;
    pixels.data[offset + 3] = alpha;
  }
  context.putImageData(pixels, 0, 0);
  return contour;
}

/** 按实际可见人物拟合，返回完整源图和可见区域的同一坐标映射。 */
function calculateSubjectPlacement(source: HTMLCanvasElement, state: CardState): {
  image: SubjectRect; visible: SubjectRect;
} {
  const bounds = getSubjectBounds(source);
  const breakout = Math.min(40, Math.max(0, state.fit.breakout));
  if (!bounds) {
    const empty = {
      x: WIN.x + WIN.w / 2 + state.fit.dx,
      y: WIN.y + WIN.h + state.fit.dy - breakout, width: 0, height: 0
    };
    return {image: empty, visible: empty};
  }
  let height = WIN.h * state.fit.scale;
  let width = height * bounds.width / bounds.height;
  if (width > WIN.w * SUBJECT.widthRatio) {
    width = WIN.w * SUBJECT.widthRatio;
    height = width * bounds.height / bounds.width;
  }
  const visible = {
    x: WIN.x + (WIN.w - width) / 2 + state.fit.dx,
    y: WIN.y + WIN.h - height + state.fit.dy - breakout,
    width, height,
  };
  if (bounds.x === 0 && bounds.y === 0 && bounds.width === source.width && bounds.height === source.height) {
    return {image: visible, visible};
  }
  const scale = width / bounds.width;
  return {
    visible, image: {
      x: visible.x - bounds.x * scale,
      y: visible.y - bounds.y * scale,
      width: source.width * scale,
      height: source.height * scale,
    }
  };
}

/** 计算完整源图的绘制矩形，以可见人物底对齐并允许越过卡框。
 * @param source 人物透明画布。
 * @param state 卡片拟合参数。
 * @returns 卡片局部坐标矩形。
 * 副作用：无。
 */
export function calculateSubjectRect(source: HTMLCanvasElement, state: CardState): SubjectRect {
  return calculateSubjectPlacement(source, state).image;
}

/** 绘制具有位移、缩放、模糊和透明度的剪影。
 * @param context 绘图上下文。
 * @param silhouette 已染色的人物缓存。
 * @param rect 目标矩形。
 * @param scale 以矩形中心缩放的比例。
 * @param dx 横向偏移。
 * @param dy 纵向偏移。
 * @param blur 模糊半径。
 * @param alpha 透明度。
 * @param pivot 实际可见人物的缩放中心范围。
 * @returns 无返回值。
 * 副作用：写入人物层像素。
 */
function drawSilhouette(context: CanvasRenderingContext2D, silhouette: HTMLCanvasElement, rect: SubjectRect, scale: number, dx: number, dy: number, blur: number, alpha: number, pivot = rect): void {
  const width = rect.width * scale
  const height = rect.height * scale
  context.save()
  context.globalAlpha = alpha
  context.filter = blur > 0 ? `blur(${blur}px)` : 'none'
  const centerX = pivot.x + pivot.width / 2;
  const centerY = pivot.y + pivot.height / 2;
  context.drawImage(silhouette, centerX + (rect.x - centerX) * scale + dx,
    centerY + (rect.y - centerY) * scale + dy, width, height);
  context.restore()
}

/** 只在轮廓内侧生成方向性浮雕，避免整块剪影覆盖原图颜色。
 * @param relief 独立人物本体缓存。
 * @param edge 可复用的边缘蒙版画布。
 * @param silhouette 对应光色的剪影。
 * @param rect 人物矩形。
 * @param dx 受光横向偏移。
 * @param dy 受光纵向偏移。
 * @param blur 轮廓柔化半径。
 * @param alpha 光照强度。
 * @param insetScale 金属浸润的内部扣除比例。
 * @param pivot 实际可见人物的缩放中心范围。
 * @returns 无返回值。
 * 副作用：更新边缘蒙版并叠加到本体，保持本体 alpha。
 */
function drawEdgeRelief(relief: CanvasRenderingContext2D, edge: CanvasRenderingContext2D, silhouette: HTMLCanvasElement, rect: SubjectRect, dx: number, dy: number, blur: number, alpha: number, insetScale = 1, pivot = rect): void {
  if (alpha <= 0) return;
  edge.clearRect(0, 0, CANVAS.w, CANVAS.h)
  edge.save()
  edge.translate(ORIGIN.x, ORIGIN.y)
  drawSilhouette(edge, silhouette, rect, 1, 0, 0, 0, 1, pivot)
  // 扣除移位后的内部区域，只留下受光轮廓；肤色与衣服内部不叠加白、黑、金色整片染色。
  edge.globalCompositeOperation = 'destination-out'
  drawSilhouette(edge, silhouette, rect, insetScale, -dx, -dy, blur, 1, pivot)
  edge.restore()
  relief.save()
  relief.globalCompositeOperation = 'source-atop'
  relief.globalAlpha = alpha
  relief.drawImage(edge.canvas, 0, 0, CANVAS.w, CANVAS.h)
  relief.restore()
}

/** 按人物底边中心生成固定落地影，与倾斜坐标无关。
 * @param context 供L1复用的投影缓存。
 * @param state 当前人物及拟合参数。
 * @returns 无返回值。
 * 副作用：清空并重建投影，仅裁剪到卡体，不修改人物。
 */
export function drawSubjectShadow(context: CanvasRenderingContext2D, state: CardState): void {
  context.clearRect(0, 0, CANVAS.w, CANVAS.h);
  const source = state.source.subject;
  if (!source) return;
  const rect = calculateSubjectPlacement(source, state).visible;
  if (rect.width === 0 || rect.height === 0) return;
  context.save();
  context.translate(ORIGIN.x, ORIGIN.y);
  context.beginPath();
  context.roundRect(0, 0, CARD.w, CARD.h, CARD_BASE.radius);
  context.clip();
  context.filter = `blur(${SUBJECT.shadow.blur}px)`;
  context.globalAlpha = SUBJECT.shadow.alpha;
  context.fillStyle = '#000';
  context.beginPath();
  context.ellipse(rect.x + rect.width / 2 + SUBJECT.shadow.dx, rect.y + rect.height,
    rect.width * SUBJECT.shadow.widthRatio / 2, SUBJECT.shadow.height / 2, 0, 0, Math.PI * 2);
  context.fill();
  context.restore();
}

/** 按外光、金边、原图及局部浮雕顺序重建人物，不绘制落地影。
 * @param context subject 层上下文。
 * @param state 卡片状态。
 * @param silhouettes 预制剪影缓存。
 * @param relief 独立人物本体缓存，避免浮雕影响外圈投影。
 * @param edge 仅在状态变化时使用的边缘蒙版缓存。
 * @returns 无返回值。
 * 副作用：重建人物层与独立浮雕缓存。
 */
export function drawCardSubject(context: CanvasRenderingContext2D, state: CardState, silhouettes: Silhouettes, relief: CanvasRenderingContext2D, edge: CanvasRenderingContext2D): void {
  context.clearRect(0, 0, CANVAS.w, CANVAS.h)
  const source = state.source.subject
  if (!source) return
  const placement = calculateSubjectPlacement(source, state);
  const rect = placement.image, pivot = placement.visible;
  if (rect.width === 0 || rect.height === 0) return;
  const outline = SUBJECT.minOutlineScale + (SUBJECT.maxOutlineScale - SUBJECT.minOutlineScale) * Math.min(Math.max(state.style.goldThick, 0), 1)
  context.save()
  context.translate(ORIGIN.x, ORIGIN.y)
  // 人物层不裁剪到卡框，让头发与外描边真正越过顶部边框。
  drawSilhouette(context, silhouettes.gold, rect, SUBJECT.glowScale, 0, 0, SUBJECT.glowBlur, SUBJECT.glowAlpha, pivot)
  drawSilhouette(context, silhouettes.gold, rect, outline, 0, 0, 0, SUBJECT.outlineAlpha, pivot)
  // 金色只保留轮廓外环；不能把整块金色垫在半透明人物下方。
  context.globalCompositeOperation = 'destination-out';
  drawSilhouette(context, silhouettes.white, rect, 1, 0, 0, 0, 1, pivot);
  context.restore();

  relief.clearRect(0, 0, CANVAS.w, CANVAS.h)
  relief.save()
  relief.translate(ORIGIN.x, ORIGIN.y)
  relief.drawImage(source, rect.x, rect.y, rect.width, rect.height)
  relief.restore()
  const emboss = Math.min(1, Math.max(0, state.style.emboss))
  drawEdgeRelief(relief, edge, silhouettes.white, rect, SUBJECT.embossLight.dx, SUBJECT.embossLight.dy, SUBJECT.embossLight.blur, SUBJECT.embossLight.alpha * emboss, 1, pivot)
  drawEdgeRelief(relief, edge, silhouettes.black, rect, SUBJECT.embossDark.dx, SUBJECT.embossDark.dy, SUBJECT.embossDark.blur, SUBJECT.embossDark.alpha * emboss, 1, pivot)
  drawEdgeRelief(relief, edge, silhouettes.gold, rect, 0, 0, 0, SUBJECT.metalAlpha * emboss, SUBJECT.metalInsetScale, pivot)
  drawEdgeRelief(relief, edge, silhouettes.white, rect, SUBJECT.coolEdge.dx, SUBJECT.coolEdge.dy, SUBJECT.coolEdge.blur, SUBJECT.coolEdge.alpha * emboss, 1, pivot)
  context.drawImage(relief.canvas, 0, 0, CANVAS.w, CANVAS.h)
}
