/** 绘制L1底板、透明窗口和文字；金属边框由独立结构层负责。 */
import {CANVAS, ORIGIN, DETAIL, CARD, CARD_BASE as G, PLATE, WIN} from '../geo'
import {resolveThemeHue, THEME_PRESETS} from '../theme/presets';
import type {CardState} from '../types'
import {createGoldGradient, drawGoldText} from './gold'

export interface BaseAssets {
  noise: HTMLCanvasElement;
  wideEtch: HTMLCanvasElement
}

/** 绘制圆角矩形路径。
 * @param context 绘图上下文。
 * @param x 左坐标。
 * @param y 上坐标。
 * @param width 宽度。
 * @param height 高度。
 * @param radius 圆角半径。
 * @returns 无返回值。
 * 副作用：设置当前路径。
 */
function roundedRect(context: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number): void {
  context.beginPath()
  context.roundRect(x, y, width, height, radius)
}

/** 绘制系列名、稀有度、凹槽铭牌、副标题和页脚。
 * @param context 绘图上下文。
 * @param state 卡片状态。
 * @returns 无返回值。
 * 副作用：写入卡面静态文字和装饰。
 */
function drawDetails(context: CanvasRenderingContext2D, state: CardState): void {
  const theme = THEME_PRESETS[state.style.theme];
  context.save()
  context.fillStyle = theme.metal[3];
  context.globalAlpha = .72;
  context.font = DETAIL.seriesFont + 'px serif'
  context.textAlign = 'left'
  context.textBaseline = 'middle'
  context.letterSpacing = DETAIL.seriesSpacing + 'px'
  context.fillText(state.text.series, G.seriesPosition.x, G.seriesPosition.y, DETAIL.seriesMaxWidth)
  context.restore()

  const badge = G.badge
  context.save()
  context.shadowColor = theme.light;
  context.shadowBlur = badge.shadowBlur
  const badgeGradient = context.createLinearGradient(badge.x, badge.y, badge.x + badge.w, badge.y + badge.h)
  if (state.text.rarity === 'UR') {
    badgeGradient.addColorStop(0, '#f55aa7')
    badgeGradient.addColorStop(.34, '#ad83ff')
    badgeGradient.addColorStop(.67, '#5ee1f0')
    badgeGradient.addColorStop(1, '#ffe58c')
  } else {
    badgeGradient.addColorStop(0, theme.metal[1])
    badgeGradient.addColorStop(.45, theme.metal[4])
    badgeGradient.addColorStop(1, theme.metal[6])
  }
  context.fillStyle = badgeGradient
  roundedRect(context, badge.x, badge.y, badge.w, badge.h, badge.radius)
  context.fill()
  context.shadowBlur = 0
  context.fillStyle = '#1b130b'
  context.font = '700 ' + DETAIL.badgeFont + 'px sans-serif'
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.fillText(state.text.rarity, badge.x + badge.w / 2, badge.y + badge.h / 2)
  context.restore()

  context.save()
  const plate = context.createLinearGradient(0, PLATE.y, 0, PLATE.y + PLATE.h)
  plate.addColorStop(0, '#03060b')
  plate.addColorStop(.18, theme.body[1])
  plate.addColorStop(.78, theme.body[1])
  plate.addColorStop(1, theme.body[2])
  roundedRect(context, PLATE.x, PLATE.y, PLATE.w, PLATE.h, PLATE.radius)
  context.fillStyle = plate
  context.fill()
  context.save()
  roundedRect(context, PLATE.x, PLATE.y, PLATE.w, PLATE.h, PLATE.radius)
  context.clip()
  // 凹槽上沿压暗、底沿微亮，保留静止时也能读出的深度。
  const recess = context.createLinearGradient(0, PLATE.y, 0, PLATE.y + PLATE.h)
  recess.addColorStop(0, 'rgba(0,0,0,.7)')
  recess.addColorStop(.14, 'rgba(0,0,0,.2)')
  recess.addColorStop(.78, 'rgba(0,0,0,0)')
  recess.addColorStop(1, 'rgba(255,255,255,.055)')
  context.fillStyle = recess
  context.fillRect(PLATE.x, PLATE.y, PLATE.w, PLATE.h)
  context.restore()
  context.save()
  context.globalAlpha = .55
  context.strokeStyle = createGoldGradient(context, PLATE.x, PLATE.y, PLATE.w, PLATE.h, theme.metal)
  context.lineWidth = G.plateBorder
  roundedRect(context, PLATE.x, PLATE.y, PLATE.w, PLATE.h, PLATE.radius)
  context.stroke()
  context.restore()
  const label = state.text.name
  let nameSize: number = G.nameFontSize;
  context.font = `700 ${nameSize}px KaiTi, STKaiti, serif`;
  while (context.measureText(label).width > G.nameMaxWidth && nameSize > DETAIL.nameMinSize) {
    nameSize -= DETAIL.nameStep;
    context.font = `700 ${nameSize}px KaiTi, STKaiti, serif`;
  }
  drawGoldText(context, label, CARD.w / 2, PLATE.y + PLATE.h / 2, nameSize, G.nameMaxWidth, theme.metal);
  context.restore()

  context.save()
  context.font = DETAIL.subtitleFont + 'px serif'
  context.letterSpacing = DETAIL.subtitleSpacing + 'px'
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.fillStyle = createGoldGradient(context, G.subtitleGradient.x, G.subtitleGradient.y, G.subtitleGradient.w, G.subtitleGradient.h, theme.metal)
  context.fillText(`「${state.text.title}」`, CARD.w / 2, G.subtitleY, G.subtitleGradient.w)
  context.restore()

  context.save()
  context.font = DETAIL.footerFont + 'px serif'
  context.letterSpacing = DETAIL.footerSpacing + 'px'
  context.fillStyle = theme.metal[3];
  context.globalAlpha = .62;
  context.textBaseline = 'middle'
  context.textAlign = 'left'
  context.fillText(`No.${state.text.no}`, G.footerLeftX, G.footerY, DETAIL.footerRegionWidth)
  context.textAlign = 'right'
  context.fillText(`${state.text.series} · 星辉`, G.footerRightX, G.footerY, DETAIL.footerRegionWidth)
  context.translate(CARD.w / 2, G.footerY)
  context.rotate(Math.PI / 4)
  context.fillStyle = createGoldGradient(context, -G.footerDiamond / 2, -G.footerDiamond / 2, G.footerDiamond, G.footerDiamond, theme.metal)
  context.fillRect(-G.footerDiamond / 2, -G.footerDiamond / 2, G.footerDiamond, G.footerDiamond)
  context.restore()

}

/** 重绘卡体与窗口等静态图形。
 * @param context base 层绘图上下文。
 * @param state 当前卡片状态。
 * @param assets 预先生成的纹理和背景。
 * @returns 无返回值。
 * 副作用：清空并重绘 base 层。
 */
export function drawCardBase(context: CanvasRenderingContext2D, state: CardState, assets: BaseAssets): void {
  context.clearRect(0, 0, CANVAS.w, CANVAS.h)
  context.save()
  context.translate(ORIGIN.x, ORIGIN.y)
  const theme = THEME_PRESETS[state.style.theme];
  const body = context.createLinearGradient(0, 0, CARD.w, CARD.h)
  body.addColorStop(0, theme.body[0])
  body.addColorStop(.52, theme.body[1])
  body.addColorStop(1, theme.body[2])
  roundedRect(context, 0, 0, CARD.w, CARD.h, G.radius)
  context.fillStyle = body
  context.fill()
  const glow = context.createRadialGradient(CARD.w / 2, CARD.h * G.glowY, 0, CARD.w / 2, CARD.h * G.glowY, G.glowRadius)
  glow.addColorStop(0, `hsla(${resolveThemeHue(state.style)},95%,58%,${theme.glowAlpha})`)
  glow.addColorStop(1, 'rgba(0,0,0,0)')
  context.fillStyle = glow
  context.fill()
  context.save()
  roundedRect(context, 0, 0, CARD.w, CARD.h, G.radius)
  context.clip()
  context.globalAlpha = G.noiseAlpha
  context.globalCompositeOperation = 'overlay'
  context.fillStyle = context.createPattern(assets.noise, 'repeat') ?? '#fff'
  context.fillRect(0, 0, CARD.w, CARD.h)
  context.restore()

  // 卡体的底色、光晕和噪声均已画过；必须真正挖空窗口才能透出L0。
  context.save();
  context.globalCompositeOperation = 'destination-out';
  roundedRect(context, WIN.x, WIN.y, WIN.w, WIN.h, WIN.radius);
  context.fillStyle = '#000';
  context.fill();
  context.restore();
  drawDetails(context, state)
  context.restore()
}
