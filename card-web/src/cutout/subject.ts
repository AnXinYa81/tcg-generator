/** 解码并缩放上传图片、检测原生透明通道及合成人物透明画布。 */
import {createSolidMask} from './mask-brush';

export const MAX_IMAGE_BYTES = 20 * 1024 * 1024;

export interface InitialMask {
  mask: HTMLCanvasElement;
  hasTransparency: boolean;
}

/** 验证上传文件类型和大小。
 * @param file 上传文件。
 * @returns 无效原因；文件有效时返回空值。
 * 副作用：无。
 */
export function validateImageFile(file: File): string | undefined {
  const acceptedTypes = ['image/jpeg', 'image/png', 'image/webp'];
  const acceptedExtensions = ['jpg', 'jpeg', 'png', 'webp'];
  const extension = file.name.toLowerCase().split('.').pop() ?? '';
  const hasAcceptedType = acceptedTypes.includes(file.type.toLowerCase());
  const hasAcceptedExtension = acceptedExtensions.includes(extension);
  if (!hasAcceptedType && !(file.type === '' && hasAcceptedExtension)) {
    return '请选择 JPG、PNG 或 WebP 图片';
  }
  if (file.size > MAX_IMAGE_BYTES) return '图片不能超过 20 MB';
  if (file.size === 0) return '图片文件为空';
  return undefined;
}

/** 取四角 alpha；若存在透明角，则直接用原图 alpha 建立人物蒙版。
 * @param bitmap 按 EXIF 校正后的上传位图。
 * @returns 四角透明状态与可直接使用的 alpha 蒙版。
 * 副作用：读取源图片像素并创建透明画布。
 */
export function createInitialMask(bitmap: ImageBitmap): InitialMask {
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const context = canvas.getContext('2d', {willReadFrequently: true});
  if (!context) throw new Error('无法读取图片透明通道');
  context.drawImage(bitmap, 0, 0);

  const corners = [
    context.getImageData(0, 0, 1, 1).data[3],
    context.getImageData(bitmap.width - 1, 0, 1, 1).data[3],
    context.getImageData(0, bitmap.height - 1, 1, 1).data[3],
    context.getImageData(bitmap.width - 1, bitmap.height - 1, 1, 1).data[3],
  ];
  const hasTransparency = Math.min(...corners) < 24;
  if (!hasTransparency) return {mask: createSolidMask(bitmap.width, bitmap.height), hasTransparency};
  const mask = document.createElement('canvas');
  mask.width = bitmap.width;
  mask.height = bitmap.height;
  const maskContext = mask.getContext('2d');
  if (!maskContext) throw new Error('无法创建人物蒙版');
  // 蒙版后续只消费 alpha；直接保留源通道，避免全图像素循环。
  maskContext.drawImage(bitmap, 0, 0);
  return {mask, hasTransparency};
}

/** 从推理返回的 PNG alpha 通道生成可编辑蒙版。
 * @param blob 模型输出的白色前景 PNG。
 * @param width 目标图像宽度。
 * @param height 目标图像高度。
 * @returns 保留模型 alpha 的蒙版画布。
 * 副作用：解码 PNG 并写入一个离屏画布。
 */
export async function createMaskFromBlob(blob: Blob, width: number, height: number): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', {willReadFrequently: true});
  if (!context) {
    bitmap.close();
    throw new Error('无法创建推理蒙版');
  }

  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const image = context.getImageData(0, 0, width, height);
  for (let offset = 0; offset < image.data.length; offset += 4) {
    image.data[offset] = 255;
    image.data[offset + 1] = 255;
    image.data[offset + 2] = 255;
  }
  context.putImageData(image, 0, 0);
  return canvas;
}

/** 应用人物 alpha 蒙版，保留源图颜色并输出透明人物画布。
 * @param bitmap 原始定向人物位图。
 * @param mask 已完成的 alpha 蒙版。
 * @param sourceHasTransparency 源图是否已有透明通道。
 * @returns 可直接传入L2渲染的人物画布。
 * 副作用：分配并写入一张透明画布。
 */
export function composeSubject(
  bitmap: ImageBitmap,
  mask: HTMLCanvasElement,
  sourceHasTransparency = false,
): HTMLCanvasElement {
  const subject = document.createElement('canvas');
  subject.width = bitmap.width;
  subject.height = bitmap.height;
  const context = subject.getContext('2d');
  if (!context) throw new Error('无法创建透明人物图层');
  context.drawImage(bitmap, 0, 0);
  if (!sourceHasTransparency) {
    context.globalCompositeOperation = 'destination-in';
    context.drawImage(mask, 0, 0, subject.width, subject.height);
    context.globalCompositeOperation = 'source-over';
    return subject;
  }
  const image = context.getImageData(0, 0, subject.width, subject.height);
  const maskContext = mask.getContext('2d', {willReadFrequently: true});
  if (!maskContext) throw new Error('无法读取人物蒙版');
  const maskPixels = maskContext.getImageData(0, 0, mask.width, mask.height);
  for (let offset = 3; offset < image.data.length; offset += 4) {
    image.data[offset] = Math.min(image.data[offset], maskPixels.data[offset]);
  }
  context.putImageData(image, 0, 0);
  return subject;
}
