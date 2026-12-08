/** 按scene选择L0来源，应用可调虚化、统一亮度和底部遮罩。 */
import {CANVAS, CARD, CARD_BASE, DETAIL, EDITOR, ORIGIN, SCENE, TILT, WIN} from '../geo';
import type {SceneState} from '../types';
import {scenePresetImage} from '../scene/presets';

/** 根据背景状态重建窗口场景，不读取人物或固定文件。
 * @param context L0上下文。
 * @param scene 已选择的背景来源、预设或准备好的图像。
 * @param blur 虚化半径，限制0～40px，缺省18px。
 * @returns 无返回值。
 * 副作用：清空L0并在窗口内重绘；挖空处/透明上传由深色底承接。
 */
export function drawCardBackground(
  context: CanvasRenderingContext2D, scene: SceneState, blur: number = SCENE.blur,
): void {
  const radius = Number.isFinite(blur) ? Math.min(EDITOR.blurMax, Math.max(0, blur)) : SCENE.blur;
  context.clearRect(0, 0, CANVAS.w, CANVAS.h);
  context.save();
  context.translate(ORIGIN.x, ORIGIN.y);
  context.beginPath();
  context.roundRect(WIN.x, WIN.y, WIN.w, WIN.h, WIN.radius);
  context.clip();
  context.fillStyle = SCENE.base;
  context.fillRect(WIN.x, WIN.y, WIN.w, WIN.h);
  const image = scene.kind === 'preset' ? scenePresetImage(scene.presetId)
    : scene.kind === 'none' ? undefined : scene.image;
  if (image) {
    const bleed = radius * DETAIL.bleed;
    // 按外扩后的窗口等比cover，避免直接给宽高分别加bleed导致图片变形。
    const scale = Math.max((WIN.w + bleed * 2) / image.width, (WIN.h + bleed * 2) / image.height);
    const width = image.width * scale;
    const height = image.height * scale;
    context.filter = `blur(${radius}px) brightness(${SCENE.brightness})`;
    context.drawImage(image, WIN.x - (width - WIN.w) / 2, WIN.y - (height - WIN.h) / 2, width, height);
    context.filter = 'none';
  }
  const bottom = context.createLinearGradient(0, WIN.y + WIN.h * .45, 0, WIN.y + WIN.h);
  bottom.addColorStop(0, 'rgba(0,0,0,0)');
  bottom.addColorStop(1, 'rgba(0,0,0,.88)');
  context.fillStyle = bottom;
  context.fillRect(WIN.x, WIN.y, WIN.w, WIN.h);
  context.restore();
}

/** 按中立位置合成放大场景，不读取浏览器CSS或当前倾角。
 * @param context 导出合成上下文，使用逻辑像素坐标。
 * @param scene 背景画布。
 * @returns 无返回值。
 * 副作用：在卡体范围内绘制围绕窗口中心放大1.06的场景。
 */
export function drawNeutralBackground(context: CanvasRenderingContext2D, scene: HTMLCanvasElement): void {
  context.save();
  context.beginPath();
  context.roundRect(ORIGIN.x, ORIGIN.y, CARD.w, CARD.h, CARD_BASE.radius);
  context.clip();
  const centerX = ORIGIN.x + WIN.x + WIN.w / 2;
  const centerY = ORIGIN.y + WIN.y + WIN.h / 2;
  context.translate(centerX, centerY);
  context.scale(TILT.backgroundScale, TILT.backgroundScale);
  context.drawImage(scene, -centerX, -centerY, CANVAS.w, CANVAS.h);
  context.restore();
}
