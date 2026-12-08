/** 固定特效姿态合成四种PNG，保留人物置顶并为打印写入300dpi元数据。 */
import {CANVAS, CARD, EXPORT, ORIGIN, SS, STAGE} from '../geo';
import {THEME_PRESETS} from '../theme/presets';
import type {CardState} from '../types';
import {configureCanvas, drawCardLayer, drawStructureLayer, type RenderEngine} from '../render/compose';
import {drawNeutralBackground} from '../render/card-background';

export type ExportMode = 'preview' | 'hd' | 'print' | 'crop';

export interface ExportOptions {
  mode?: ExportMode;
  watermark?: boolean
}

export const EXPORT_MODES: { value: ExportMode; label: string }[] = [
  {value: 'preview', label: '预览 PNG · 888×1172'},
  {value: 'hd', label: '高清 PNG · 1776×2344'},
  {value: 'print', label: '打印 PNG · 300dpi · 含3mm出血'},
  {value: 'crop', label: '透明裁切 PNG · 720×1008'},
];

/** 获取输出像素尺寸。
 * @param mode 导出模式。
 * @returns PNG宽高，打印含出血且按300dpi四舍五入。
 * 副作用：无。
 */
export function exportDimensions(mode: ExportMode): { width: number; height: number } {
  if (mode === 'crop') return {width: CARD.w, height: CARD.h};
  if (mode === 'print') return {
    width: Math.round((EXPORT.trimWidthMm + 2 * EXPORT.bleedMm) / EXPORT.mmPerInch * EXPORT.dpi),
    height: Math.round((EXPORT.trimHeightMm + 2 * EXPORT.bleedMm) / EXPORT.mmPerInch * EXPORT.dpi),
  };
  const scale = mode === 'hd' ? SS : 1;
  return {width: CANVAS.w * scale, height: CANVAS.h * scale};
}

function canvasContext(width: number, height: number): CanvasRenderingContext2D {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('浏览器无法创建导出画布');
  return context;
}

function pngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob(blob => {
    if (blob) resolve(blob);
    else reject(new Error('PNG编码失败，请重试'));
  }, 'image/png'));
}

// pHYs使用整数像素/米：round(300/0.0254)=11811；CRC覆盖块类型与9字节数据。
async function withPrintResolution(blob: Blob): Promise<Blob> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const view = new DataView(bytes.buffer);
  const chunk = new Uint8Array(21);
  const chunkView = new DataView(chunk.buffer);
  chunkView.setUint32(0, 9);
  chunk.set([112, 72, 89, 115], 4);
  const pixelsPerMeter = Math.round(EXPORT.dpi / (EXPORT.mmPerInch / 1000));
  chunkView.setUint32(8, pixelsPerMeter);
  chunkView.setUint32(12, pixelsPerMeter);
  chunk[16] = 1;
  let crc = 0xffffffff;
  for (let index = 4; index < 17; index++) {
    crc ^= chunk[index];
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  chunkView.setUint32(17, (crc ^ 0xffffffff) >>> 0);
  // 去除浏览器可能写入的96dpi pHYs，避免两个密度块相互矛盾。
  const parts: BlobPart[] = [bytes.slice(0, 8)];
  let inserted = false;
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const length = view.getUint32(offset);
    const end = offset + length + 12;
    if (end > bytes.length) throw new Error('PNG结构无效');
    const type = String.fromCharCode(...bytes.slice(offset + 4, offset + 8));
    if (type !== 'pHYs') parts.push(bytes.slice(offset, end));
    if (type === 'IHDR') {
      parts.push(chunk);
      inserted = true;
    }
    offset = end;
  }
  if (!inserted) throw new Error('PNG缺少尺寸信息');
  return new Blob(parts, {type: 'image/png'});
}

/** 按L0→中立L1（卡面、特效、固定投影）→结构框→L2→可选水印导出。
 * @param engine 已按当前参数更新的静态卡面与人物缓存。
 * @param state 当前卡片状态，调用前应等候Vue本轮参数更新。
 * @param options 四种尺寸及水印开关，默认高清且不加水印。
 * @returns 仅由toBlob编码的PNG；打印另写pHYs元数据。
 * 副作用：创建离屏画布，不改显示画布或动画状态。
 */
export async function exportCard(engine: RenderEngine, state: CardState, options: ExportOptions = {}): Promise<Blob> {
  // 2026-12-05三层增强Chrome158桌面：2x实际按钮导出观测362.02ms。
  // 包含按钮调度、L0/L1/L2合成与编码，截止下载事件；不含系统保存，不代表真机保证。
  const mode = options.mode ?? 'hd';
  const composed = canvasContext(CANVAS.w * SS, CANVAS.h * SS);
  composed.setTransform(SS, 0, 0, SS, 0, 0);
  drawNeutralBackground(composed, engine.backgroundContext.canvas);
  const cardLayer = configureCanvas(document.createElement('canvas'));
  // 渲染器横坐标是[-1,1]，归一化居中(.5,.5)对应(0,.5)。星芒时钟也必须固定。
  // L1必须先隔离合成：直接在L0上执行color-dodge会与预览的透明L1混合结果不同。
  drawCardLayer(cardLayer, engine, state, EXPORT.pointerX * 2 - 1, EXPORT.pointerY, STAGE.frozenTime);
  composed.drawImage(cardLayer.canvas, 0, 0, CANVAS.w, CANVAS.h);
  const structureLayer = configureCanvas(document.createElement('canvas'));
  drawStructureLayer(structureLayer, engine, state, EXPORT.pointerX * 2 - 1, EXPORT.pointerY);
  composed.drawImage(structureLayer.canvas, 0, 0, CANVAS.w, CANVAS.h);
  composed.drawImage(engine.subjectContext.canvas, 0, 0, CANVAS.w, CANVAS.h);
  if (options.watermark) {
    composed.save();
    composed.globalAlpha = EXPORT.watermarkAlpha;
    composed.font = EXPORT.watermarkFont + 'px sans-serif';
    composed.textAlign = 'right';
    composed.fillStyle = '#ffffff';
    composed.fillText('星藏 · 收藏卡工坊', ORIGIN.x + CARD.w - EXPORT.watermarkInset,
      ORIGIN.y + CARD.h - EXPORT.watermarkBottom);
    composed.restore();
  }
  if (mode === 'hd') return pngBlob(composed.canvas);
  const {width, height} = exportDimensions(mode);
  const output = canvasContext(width, height);
  output.imageSmoothingQuality = 'high';
  if (mode === 'preview') output.drawImage(composed.canvas, 0, 0, width, height);
  if (mode === 'crop') output.drawImage(composed.canvas,
    ORIGIN.x * SS, ORIGIN.y * SS, CARD.w * SS, CARD.h * SS, 0, 0, width, height);
  if (mode === 'print') {
    const theme = THEME_PRESETS[state.style.theme];
    const background = output.createLinearGradient(0, 0, width, height);
    background.addColorStop(0, theme.body[0]);
    background.addColorStop(.52, theme.body[1]);
    background.addColorStop(1, theme.body[2]);
    output.fillStyle = background;
    output.fillRect(0, 0, width, height);
    const trimWidth = EXPORT.trimWidthMm / EXPORT.mmPerInch * EXPORT.dpi;
    const trimHeight = EXPORT.trimHeightMm / EXPORT.mmPerInch * EXPORT.dpi;
    // 主题底色铺满出血，卡面精确置于成品区；人物破框部分按印刷成品边界裁掉。
    output.drawImage(composed.canvas, ORIGIN.x * SS, ORIGIN.y * SS, CARD.w * SS, CARD.h * SS,
      (width - trimWidth) / 2, (height - trimHeight) / 2, trimWidth, trimHeight);
    return withPrintResolution(await pngBlob(output.canvas));
  }
  return pngBlob(output.canvas);
}

/** 生成本地时间文件名并替换Windows非法字符。
 * @param text 卡面文案。
 * @param date 文件名时间，默认用户系统本地时间。
 * @returns 角色名_稀有度_yyyyMMdd-HHmm.png；规格中的星号分隔符也按Windows规则替换。
 * 副作用：无。
 */
export function exportFilename(text: CardState['text'], date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  const stamp = date.getFullYear() + pad(date.getMonth() + 1) + pad(date.getDate()) + '-'
    + pad(date.getHours()) + pad(date.getMinutes());
  return ((text.name || '未命名') + '*' + text.rarity + '*' + stamp).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_') + '.png';
}
