/** 管理L0场景、L1卡面、独立结构框与L2人物显示画布及静态缓存。 */
import {CANVAS, SS} from '../geo'
import type {CardState} from '../types'
import {drawCardBase, type BaseAssets} from './card-base'
import {drawCardBackground} from './card-background';
import {drawCardStructure, drawStructureLight} from './card-structure';
import {createFxCache, drawCardFx, updateFxTheme, type FxCache} from './card-fx'
import {createSubjectContour, drawCardSubject, drawSubjectShadow, type Silhouettes} from './card-subject'
import {tintSilhouette} from './gold'
import {createTextures} from './textures'

export interface RenderCanvases {
  backgroundCanvas: HTMLCanvasElement;
  cardCanvas: HTMLCanvasElement;
  subjectCanvas: HTMLCanvasElement
  structureCanvas?: HTMLCanvasElement;
}

export interface RenderEngine {
  backgroundContext: CanvasRenderingContext2D;
  shadowContext: CanvasRenderingContext2D;
  baseContext: CanvasRenderingContext2D
  cardContext: CanvasRenderingContext2D
  subjectContext: CanvasRenderingContext2D
  structureContext: CanvasRenderingContext2D;
  structureBaseContext: CanvasRenderingContext2D;
  relief: CanvasRenderingContext2D
  edge: CanvasRenderingContext2D
  assets: BaseAssets
  fx: FxCache
  source?: HTMLCanvasElement
  silhouettes?: Silhouettes
  baseBuilds: number
  subjectBuilds: number
  backgroundBuilds: number;
  shadowBuilds: number;
  structureBuilds: number;
}

/** 配置双倍像素尺寸和逻辑坐标。
 * @param canvas 目标画布。
 * @returns 配置后的绘图上下文。
 * 副作用：重新分配画布缓冲区。
 */
export function configureCanvas(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  canvas.width = CANVAS.w * SS
  canvas.height = CANVAS.h * SS
  const context = canvas.getContext('2d')
  if (!context) throw new Error('浏览器无法创建二维画布')
  context.setTransform(SS, 0, 0, SS, 0, 0)
  return context
}

/** 创建纯 TypeScript 渲染上下文与离屏缓存。
 * @param canvases 场景、卡面、结构框与置顶人物画布；旧调用未传结构框时使用离屏画布。
 * @returns 渲染上下文及缓存。
 * 副作用：分配画布和程序化纹理。
 */
export function createRenderEngine(canvases: RenderCanvases): RenderEngine {
  const textures = createTextures()
  const baseContext = configureCanvas(document.createElement('canvas'))
  const backgroundContext = configureCanvas(canvases.backgroundCanvas);
  const shadowContext = configureCanvas(document.createElement('canvas'));
  const cardContext = configureCanvas(canvases.cardCanvas)
  const subjectContext = configureCanvas(canvases.subjectCanvas)
  const structureContext = configureCanvas(canvases.structureCanvas ?? document.createElement('canvas'));
  const structureBaseContext = configureCanvas(document.createElement('canvas'));
  const relief = configureCanvas(document.createElement('canvas'))
  const edge = configureCanvas(document.createElement('canvas'))
  return {
    backgroundContext,
    shadowContext,
    baseContext,
    cardContext,
    subjectContext,
    structureContext,
    structureBaseContext,
    relief,
    edge,
    assets: {noise: textures.noise, wideEtch: textures.wideEtch},
    fx: createFxCache(cardContext, textures.etch),
    baseBuilds: 0,
    subjectBuilds: 0,
    backgroundBuilds: 0,
    shadowBuilds: 0,
    structureBuilds: 0,
  }
}

/** 把本地透明图片转为可重复绘制的人物画布。
 * @param image 已加载的人物图片。
 * @returns 保留 alpha 的人物画布。
 * 副作用：创建离屏人物画布。
 */
export function imageToCanvas(image: HTMLImageElement): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = image.naturalWidth
  canvas.height = image.naturalHeight
  const context = canvas.getContext('2d')
  if (!context) throw new Error('无法读取本地人物图片')
  context.drawImage(image, 0, 0)
  return canvas
}

/** 在文字、主题或背景参数发生变化时重建静态卡面。
 * @param engine 渲染上下文。
 * @param state 卡片状态。
 * @returns 无返回值。
 * 副作用：重建 base 层，更新构建计数。
 */
export function rebuildBase(engine: RenderEngine, state: CardState): void {
  updateFxTheme(engine.fx, state.style);
  drawCardBase(engine.baseContext, state, engine.assets)
  drawCardStructure(engine.structureBaseContext, state);
  engine.structureBuilds += 1;
  engine.baseBuilds += 1
}

/** 在scene或虚化参数变化时更新L0，不参与每帧倾斜绘制。
 * @param engine 渲染上下文。
 * @param state 当前卡片参数。
 * @returns 无返回值。
 * 副作用：重建背景并更新诊断计数。
 */
export function rebuildBackground(engine: RenderEngine, state: CardState): void {
  drawCardBackground(engine.backgroundContext, state.scene, state.style.sceneBlur);
  engine.backgroundBuilds += 1;
}

/** 在人物或拟合参数变化时重建人物缓存层。
 * @param engine 渲染上下文。
 * @param state 卡片状态。
 * @returns 无返回值。
 * 副作用：必要时重建剪影并绘制 subject 层。
 */
export function rebuildSubject(engine: RenderEngine, state: CardState): void {
  drawSubjectShadow(engine.shadowContext, state);
  engine.shadowBuilds += 1;
  const source = state.source.subject
  if (!source) {
    engine.subjectContext.clearRect(0, 0, CANVAS.w, CANVAS.h)
    return
  }
  if (source !== engine.source || !engine.silhouettes) {
    engine.source = source
    const contour = createSubjectContour(source);
    engine.silhouettes = {
      black: tintSilhouette(contour, '#000'),
      gold: tintSilhouette(contour, '#e0b562'),
      white: contour
    }
  }
  drawCardSubject(engine.subjectContext, state, engine.silhouettes, engine.relief, engine.edge)
  engine.subjectBuilds += 1
}

/** 在隔离的L1上下文中合成卡框、特效及固定投影，供预览与PNG共用。
 * @param context 透明L1目标上下文。
 * @param engine 静态卡框、特效及投影缓存。
 * @param state 当前参数。
 * @param x 特效横坐标，范围负一至一。
 * @param y 特效纵坐标，范围零至一。
 * @param time 特效时钟。
 * @returns 无返回值。
 * 副作用：清空并更新L1；不把混合模式直接作用于L0场景。
 */
export function drawCardLayer(
  context: CanvasRenderingContext2D, engine: RenderEngine, state: CardState,
  x: number, y: number, time: number,
): void {
  context.clearRect(0, 0, CANVAS.w, CANVAS.h);
  context.drawImage(engine.baseContext.canvas, 0, 0, CANVAS.w, CANVAS.h);
  drawCardFx(context, state, engine.fx, x, y, time);
  // 投影最后贴在L1承影面；倾斜只复用缓存，位置和像素都不追随L2。
  context.drawImage(engine.shadowContext.canvas, 0, 0, CANVAS.w, CANVAS.h);
}

/** 每帧复用静态底图并合成卡面特效和结构高光，场景与人物完全独立。
 * @param engine 渲染上下文。
 * @param state 卡片状态。
 * @param x 指针横向归一化位置。
 * @param y 指针纵向归一化位置。
 * @param time 动画时间毫秒。
 * @returns 无返回值。
 * 副作用：重绘卡面与结构显示画布，不重建静态底图或人物。
 */
export function renderFxFrame(engine: RenderEngine, state: CardState, x: number, y: number, time: number): void {
  drawCardLayer(engine.cardContext, engine, state, x, y, time);
  drawStructureLayer(engine.structureContext, engine, state, x, y);
}

/** 复用结构框缓存，只更新金属边缘的方向高光；与PNG中立姿态共用。
 * @param context 结构框目标上下文。
 * @param engine 静态结构缓存。
 * @param state 当前主题参数。
 * @param x 横向指针，范围负一至一。
 * @param y 纵向指针，范围零至一。
 * @returns 无返回值。
 * 副作用：只更新结构层，不修改人物或固定投影缓存。
 */
export function drawStructureLayer(
  context: CanvasRenderingContext2D, engine: RenderEngine, state: CardState, x: number, y: number,
): void {
  context.clearRect(0, 0, CANVAS.w, CANVAS.h);
  context.drawImage(engine.structureBaseContext.canvas, 0, 0, CANVAS.w, CANVAS.h);
  drawStructureLight(context, state, x, y);
}

/** 从项目内读取既有示例人物。
 * @returns 保留alpha的人物画布；不提供或绑定任何背景。
 * 副作用：仅请求同源静态素材，不上传图片。
 */
export async function loadSampleAssets(): Promise<{ subject: HTMLCanvasElement }> {
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('本地示例素材读取失败'));
    image.src = new URL('../assets/samples/sample-character.webp', import.meta.url).href;
  });
  return {subject: imageToCanvas(image)};
}
