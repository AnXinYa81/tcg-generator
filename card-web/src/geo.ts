/** 定义卡片几何与渲染视觉参数的唯一真源。 */
export const CARD = {w: 720, h: 1008} as const
export const PAD = {t: 118, r: 84, b: 46, l: 84} as const
export const CANVAS = {w: 888, h: 1172} as const
export const SS = 2
/** 背景默认虚化18px并统一压暗，透明挖空由深色底承接。 */
export const SCENE = {
  blur: 18, brightness: .62, base: '#10131d', maskMinimumBackground: .02,
  whiteThreshold: 244, whiteBorderRatio: .9, whiteBackgroundRatio: .9,
} as const;
export const ORIGIN = {x: 84, y: 118} as const
export const WIN = {x: 44, y: 64, w: 632, h: 684, radius: 16} as const
export const PLATE = {x: 44, y: 762, w: 632, h: 88, radius: 12} as const
export const GOLD_STOPS = ['#2e1c04', '#7d5316', '#c79a3c', '#f3dc9a', '#fffdf3', '#e7c277', '#a87728', '#4a2f08'] as const
export const CARD_BASE = {
  radius: 26, colors: ['#161b26', '#0a0d14', '#170f1c'], glowY: .12, noiseAlpha: .05,
  frameWidth: 15, frameInset: 7.5, frameRadius: 20, wideEtchAlpha: .4,
  innerLightWidth: 1.4, innerDarkWidth: 1, innerLightInset: 17, innerDarkInset: 19, etchInset: 15,
  cornerSize: 14, cornerDot: 3.6, cornerInset: 27,
  windowBlackStroke: 9, windowGoldStroke: 4, windowHighlightStroke: 1,
  badge: {x: 600, y: 20, w: 86, h: 34, radius: 8, shadowBlur: 4},
  plateBorder: 1.2, subtitleY: 878, footerY: 974, footerDiamond: 6.4,
  nameFontSize: 58, nameMaxWidth: 576, nameGradient: {x: 72, y: 768, w: 576, h: 76},
  subtitleGradient: {x: 96, y: 860, w: 528, h: 36}, seriesPosition: {x: 55, y: 38},
  footerLeftX: 58, footerRightX: 662, glowRadius: 657,
} as const
export const TEXTURE = {
  size: 128,
  etch: {spacing: 14, line: 5},
  wide: {spacing: 40, line: 13},
  etchAlpha: .055
} as const
export const SUBJECT = {
  contourAlphaThreshold: 32,
  shadow: {dx: 8, blur: 20, alpha: .55, widthRatio: .62, height: 26},
  glowScale: 1.018,
  glowBlur: 8,
  glowAlpha: .18,
  minOutlineScale: 1.002,
  maxOutlineScale: 1.018,
  outlineAlpha: .78,
  embossLight: {dx: -3, dy: -3, blur: 5, alpha: .34},
  embossDark: {dx: 3, dy: 3, blur: 5, alpha: .42},
  metalAlpha: .13,
  metalInsetScale: .992,
  coolEdge: {dx: 1, dy: 1, blur: 3, alpha: .16},
  defaultScale: 1.14,
  widthRatio: 1.04,
} as const
/** 独立金属结构框；窗口内部透明，原人物和固定投影不参与此层。 */
export const STRUCTURE = {
  outerInset: 2, outerRadius: 24, frameInnerInset: 14, frameInnerRadius: 14,
  bevelInset: 4, bevelWidth: 1.5, innerSeamInset: 15.5, innerSeamWidth: .8,
  windowOuter: 5, windowDepth: 11, windowLip: 2,
  cornerInset: 21, cornerLength: 22, cornerCut: 7,
  lightWidth: 2, lightAlpha: .38,
} as const;
export const FX = {
  holoAngle: -58, holoPointer: 26, holoAlpha: .06, sweepWidth: 240, sweepAlpha: .035,
  pointerRadius: 430, pointerAlpha: .06, stars: 14, starSeed: 90210, starAlpha: .32, vignette: .55,
  hues: [0, 45, 90, 135, 180, 225, 270, 315],
} as const
export const RARITY_THEME = {
  UR: {hue: 42, name: '星耀', primary: '#f3dc9a', secondary: '#e0b562', glow: '#fffdf3'},
  SSR: {hue: 267, name: '虹彩', primary: '#d9b8ff', secondary: '#62d9e8', glow: '#fffdf3'},
  SR: {hue: 22, name: '绯金', primary: '#f2a36f', secondary: '#e5534b', glow: '#fff0d8'},
  R: {hue: 210, name: '苍蓝', primary: '#91c9ff', secondary: '#4779c6', glow: '#e6f5ff'},
  SECRET: {hue: 315, name: '秘藏', primary: '#ff78d2', secondary: '#a77aff', glow: '#fffdf3'},
} as const

/** 舞台与所有细节尺寸供组件和纯 TS 绘制函数共同读取。 */
export const STAGE = {
  cardWidth: CARD.w,
  cardHeight: CARD.h,
  frozenTime: 1000,
  reservedHeight: 164,
  mobileMaxWidth: 480,
  urlLifetime: 1000,
  defaultGold: (1.008 - SUBJECT.minOutlineScale) / (SUBJECT.maxOutlineScale - SUBJECT.minOutlineScale)
} as const;
/** 阶段4交互参数，屏幕输入与画布几何保持独立。 */
export const TILT = {
  perspective: 1400,
  rotateY: 18,
  rotateX: 14,
  lerp: .12,
  returnDuration: 320,
  backgroundZ: -20,
  backgroundScale: 1.06,
  backgroundParallax: 4,
  subjectZ: 40,
  structureZ: 18,
  structureParallax: 3,
  parallax: 12,
  maxParallax: 18,
  idleDelay: 2000,
  epsilon: .00001,
  orientationRange: 60,
  sensorTimeout: 1200,
} as const;
export const DETAIL = {
  windowTopShade: 56,
  windowBottomShade: 90,
  bleed: 2.2,
  windowGoldInset: 5,
  windowGoldRadius: 13,
  windowLightInset: 9,
  windowLightRadius: 11,
  innerLightRadius: 14,
  innerDarkRadius: 13,
  frameInnerRadius: 5,
  nameMinSize: 12,
  nameStep: 1,
  nameStroke: .17,
  nameHighlightOffset: 1,
  seriesFont: 12,
  seriesSpacing: 3,
  seriesMaxWidth: 510,
  footerRegionWidth: 248,
  badgeFont: 19,
  subtitleFont: 21,
  subtitleSpacing: 4,
  footerFont: 15,
  footerSpacing: 1.5,
  goldTextHeight: 76,
  goldTextHalfHeight: 38,
  hologramWidth: 1024,
  textureRowHeight: 1,
  vignetteInner: 230,
  vignetteOuter: 650,
  starMinRadius: 3,
  starRadiusRange: 5,
  starArm: .24,
  starGlow: 2,
  breathePeriod: 680,
  shadowNone: 0,
  plateBandAngle: Math.PI / 4,
} as const;

/** 编辑器范围、历史与持久化节流参数。 */
export const EDITOR = {
  nameLimit: 14, titleLimit: 18, historyLimit: 20, persistDelay: 500,
  unitMin: 0, unitMax: 1, unitStep: .01, blurMax: 40, hueMax: 360,
  pose: {scaleMin: 1, scaleMax: 1.6, offsetMin: -120, offsetMax: 120, breakoutMax: 40},
} as const;

/** 导出物理规格和水印位置；预览既有几何保持不变。 */
export const EXPORT = {
  dpi: 300, mmPerInch: 25.4, trimWidthMm: 63, trimHeightMm: 88, bleedMm: 3,
  pointerX: .5, pointerY: .5, watermarkInset: 32, watermarkBottom: 64,
  watermarkFont: 16, watermarkAlpha: .48,
} as const;
