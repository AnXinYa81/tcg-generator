/** 绘制人物与卡面之间的金属结构框；内窗保持透明，光线仅作用于边缘。 */
import {CANVAS, CARD, CARD_BASE, ORIGIN, STRUCTURE as G, WIN} from '../geo';
import {THEME_PRESETS} from '../theme/presets';
import type {CardState} from '../types';

/** 设置单个圆角矩形路径。
 * @param context 目标绘图上下文。
 * @param inset 相对卡体的内缩距离。
 * @param radius 圆角半径。
 * @returns 无返回值。
 * 副作用：替换当前路径。
 */
function outerPath(context: CanvasRenderingContext2D, inset: number, radius: number): void {
  context.beginPath();
  context.roundRect(inset, inset, CARD.w - inset * 2, CARD.h - inset * 2, radius);
}

/** 设置仅包含外框带的偶奇裁切路径。
 * @param context 目标绘图上下文。
 * @returns 无返回值。
 * 副作用：替换当前路径；不会填充卡体中央。
 */
function outerRing(context: CanvasRenderingContext2D): void {
  context.beginPath();
  context.roundRect(G.outerInset, G.outerInset, CARD.w - G.outerInset * 2,
    CARD.h - G.outerInset * 2, G.outerRadius);
  context.roundRect(G.frameInnerInset, G.frameInnerInset, CARD.w - G.frameInnerInset * 2,
    CARD.h - G.frameInnerInset * 2, G.frameInnerRadius);
}

/** 设置向窗口内部收进的暗壁环形路径。
 * @param context 目标绘图上下文。
 * @returns 无返回值。
 * 副作用：替换当前路径，窗口中央不进入路径填充范围。
 */
function windowRing(context: CanvasRenderingContext2D): void {
  context.beginPath();
  context.roundRect(WIN.x - G.windowOuter, WIN.y - G.windowOuter,
    WIN.w + G.windowOuter * 2, WIN.h + G.windowOuter * 2, WIN.radius + G.windowOuter);
  context.roundRect(WIN.x + G.windowDepth, WIN.y + G.windowDepth,
    WIN.w - G.windowDepth * 2, WIN.h - G.windowDepth * 2, WIN.radius - G.windowLip);
}

/** 在四角绘制短切角接缝；不会使用重复花纹覆盖边框。
 * @param context 目标绘图上下文。
 * @param state 当前主题参数。
 * @returns 无返回值。
 * 副作用：在卡体四角绘制少量短线。
 */
function drawCornerSeams(context: CanvasRenderingContext2D, state: CardState): void {
  const metal = THEME_PRESETS[state.style.theme].metal;
  context.save();
  context.lineWidth = 1;
  context.lineCap = 'square';
  for (const [x, y, directionX, directionY] of [
    [G.cornerInset, G.cornerInset, 1, 1],
    [CARD.w - G.cornerInset, G.cornerInset, -1, 1],
    [CARD.w - G.cornerInset, CARD.h - G.cornerInset, -1, -1],
    [G.cornerInset, CARD.h - G.cornerInset, 1, -1],
  ]) {
    context.strokeStyle = metal[2];
    context.globalAlpha = .75;
    context.beginPath();
    context.moveTo(x, y + G.cornerLength * directionY);
    context.lineTo(x, y + G.cornerCut * directionY);
    context.lineTo(x + G.cornerCut * directionX, y);
    context.lineTo(x + G.cornerLength * directionX, y);
    context.stroke();
    context.strokeStyle = metal[4];
    context.globalAlpha = .4;
    context.beginPath();
    context.moveTo(x, y + G.cornerCut * directionY);
    context.lineTo(x + G.cornerCut * directionX, y);
    context.stroke();
  }
  context.restore();
}

/** 重建有厚度的深色外沿、细金属倒角和内凹窗口暗壁。
 * @param context 已按逻辑舞台坐标配置的透明结构画布。
 * @param state 当前卡片主题参数。
 * @returns 无返回值。
 * 副作用：清空并重绘结构层，不接触人物、投影或卡面文字。
 */
export function drawCardStructure(context: CanvasRenderingContext2D, state: CardState): void {
  const theme = THEME_PRESETS[state.style.theme];
  context.clearRect(0, 0, CANVAS.w, CANVAS.h);
  context.save();
  context.translate(ORIGIN.x, ORIGIN.y);
  outerPath(context, 0, CARD_BASE.radius);
  context.clip();

  const body = context.createLinearGradient(0, 0, CARD.w, CARD.h);
  body.addColorStop(0, '#343c46');
  body.addColorStop(.18, '#161e29');
  body.addColorStop(.52, theme.body[1]);
  body.addColorStop(.84, '#080c13');
  body.addColorStop(1, '#1f2630');
  outerRing(context);
  context.fillStyle = body;
  context.fill('evenodd');

  // 连续深色框体承接厚度，金属只落在窄倒角上。
  const bevel = context.createLinearGradient(0, 0, CARD.w, CARD.h);
  bevel.addColorStop(0, theme.metal[4]);
  bevel.addColorStop(.28, theme.metal[3]);
  bevel.addColorStop(.46, theme.metal[1]);
  bevel.addColorStop(.72, theme.metal[2]);
  bevel.addColorStop(1, theme.metal[7]);
  outerPath(context, G.bevelInset, G.outerRadius - G.bevelInset + G.outerInset);
  context.strokeStyle = bevel;
  context.lineWidth = G.bevelWidth;
  context.stroke();
  outerPath(context, G.outerInset, G.outerRadius);
  context.strokeStyle = 'rgba(0,0,0,.76)';
  context.lineWidth = 1;
  context.stroke();
  outerPath(context, G.innerSeamInset, G.frameInnerRadius);
  context.strokeStyle = 'rgba(255,255,255,.13)';
  context.lineWidth = G.innerSeamWidth;
  context.stroke();

  // 上沿暗、下沿反光的内壁使场景像嵌入窗口，中心仍完全透明。
  const wall = context.createLinearGradient(WIN.x, WIN.y, WIN.x + WIN.w * .3, WIN.y + WIN.h);
  wall.addColorStop(0, '#010309');
  wall.addColorStop(.12, '#0b1018');
  wall.addColorStop(.5, '#141d28');
  wall.addColorStop(.86, '#212c37');
  wall.addColorStop(1, '#414650');
  windowRing(context);
  context.fillStyle = wall;
  context.fill('evenodd');
  context.beginPath();
  context.roundRect(WIN.x - G.windowOuter, WIN.y - G.windowOuter,
    WIN.w + G.windowOuter * 2, WIN.h + G.windowOuter * 2, WIN.radius + G.windowOuter);
  context.strokeStyle = theme.metal[2];
  context.lineWidth = 1;
  context.globalAlpha = .72;
  context.stroke();
  context.globalAlpha = 1;
  context.beginPath();
  context.roundRect(WIN.x + G.windowDepth, WIN.y + G.windowDepth,
    WIN.w - G.windowDepth * 2, WIN.h - G.windowDepth * 2, WIN.radius - G.windowLip);
  context.strokeStyle = 'rgba(0,0,0,.85)';
  context.lineWidth = G.windowLip;
  context.stroke();
  drawCornerSeams(context, state);
  context.restore();
}

/** 用阻尼后的指针改变金属倒角与窗口上沿的细高光。
 * @param context 已绘制静态结构缓存的目标上下文。
 * @param state 当前主题参数。
 * @param x 指针横向坐标，范围负一至一。
 * @param y 指针纵向坐标，范围零至一。
 * @returns 无返回值。
 * 副作用：仅叠加边缘亮线，不清空、不绘制窗口中央。
 */
export function drawStructureLight(
  context: CanvasRenderingContext2D, state: CardState, x: number, y: number,
): void {
  const theme = THEME_PRESETS[state.style.theme];
  const lightX = Math.min(1, Math.max(-1, x));
  const lightY = Math.min(1, Math.max(0, y));
  context.save();
  context.translate(ORIGIN.x, ORIGIN.y);
  outerPath(context, 0, CARD_BASE.radius);
  context.clip();
  context.globalCompositeOperation = 'screen';
  context.lineWidth = G.lightWidth;
  context.globalAlpha = G.lightAlpha;
  const sweep = context.createLinearGradient(0, CARD.h * lightY, CARD.w, CARD.h * (1 - lightY));
  const center = .5 + lightX * .28;
  sweep.addColorStop(0, 'rgba(255,255,255,0)');
  sweep.addColorStop(Math.max(0, center - .2), 'rgba(255,255,255,0)');
  sweep.addColorStop(center, theme.metal[4]);
  sweep.addColorStop(Math.min(1, center + .2), 'rgba(255,255,255,0)');
  sweep.addColorStop(1, 'rgba(255,255,255,0)');
  context.strokeStyle = sweep;
  outerPath(context, G.bevelInset, G.outerRadius - G.bevelInset + G.outerInset);
  context.stroke();
  context.globalAlpha *= .6;
  context.lineWidth = 1;
  context.beginPath();
  context.roundRect(WIN.x - G.windowOuter, WIN.y - G.windowOuter,
    WIN.w + G.windowOuter * 2, WIN.h + G.windowOuter * 2, WIN.radius + G.windowOuter);
  context.stroke();
  context.restore();
}
