/** 在 Worker 中读取图片容器尺寸和 JPEG EXIF 方向，不解码完整像素。 */
export interface ImageDimensions {
  width: number;
  height: number;
  orientation: number;
}

export const MAX_DECODE_IMAGE_EDGE = 1024;

/** 从支持格式的容器头部读取像素尺寸和 JPEG EXIF 方向。
 * @param blob 已验证的图片数据。
 * @returns 原始像素尺寸与 EXIF Orientation。
 * 副作用：最多读取图片前 2 MB 元数据，不完整解码像素。
 */
export async function readImageDimensions(blob: Blob): Promise<ImageDimensions> {
  const header = await blob.slice(0, Math.min(blob.size, 2 * 1024 * 1024)).arrayBuffer();
  const bytes = new Uint8Array(header);
  const view = new DataView(header);

  const isPng = blob.type.toLowerCase() === 'image/png' ||
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  const isJpeg = blob.type.toLowerCase() === 'image/jpeg' || bytes[0] === 0xff && bytes[1] === 0xd8;
  const isWebp = blob.type.toLowerCase() === 'image/webp' ||
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;

  if (isPng) {
    if (bytes.length < 24) throw new Error('PNG 图片头无效');
    return {width: view.getUint32(16, false), height: view.getUint32(20, false), orientation: 1};
  }

  if (isJpeg) {
    let width = 0;
    let height = 0;
    let orientation = 1;
    let offset = 2;
    while (offset + 4 < bytes.length) {
      if (bytes[offset] !== 0xff) {
        offset += 1;
        continue;
      }
      while (bytes[offset] === 0xff) offset += 1;
      const marker = bytes[offset];
      offset += 1;
      if (marker === 0xd9 || marker === 0xda) break;
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      const segmentLength = view.getUint16(offset, false);
      const segmentStart = offset + 2;
      const segmentEnd = offset + segmentLength;
      if (segmentLength < 2 || segmentEnd > bytes.length) break;

      if (marker === 0xe1 && segmentLength >= 16 &&
        bytes[segmentStart] === 0x45 && bytes[segmentStart + 1] === 0x78 &&
        bytes[segmentStart + 2] === 0x69 && bytes[segmentStart + 3] === 0x66) {
        const tiffStart = segmentStart + 6;
        const littleEndian = bytes[tiffStart] === 0x49 && bytes[tiffStart + 1] === 0x49;
        const validByteOrder = littleEndian || (bytes[tiffStart] === 0x4d && bytes[tiffStart + 1] === 0x4d);
        if (validByteOrder && view.getUint16(tiffStart + 2, littleEndian) === 42) {
          const directory = tiffStart + view.getUint32(tiffStart + 4, littleEndian);
          if (directory + 2 <= segmentEnd) {
            const entryCount = view.getUint16(directory, littleEndian);
            for (let entry = 0; entry < entryCount; entry += 1) {
              const entryOffset = directory + 2 + entry * 12;
              if (entryOffset + 12 > segmentEnd) break;
              if (view.getUint16(entryOffset, littleEndian) === 0x0112) {
                orientation = view.getUint16(entryOffset + 8, littleEndian);
                break;
              }
            }
          }
        }
      }

      const isStartOfFrame = [
        0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7,
        0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
      ].includes(marker);
      if (isStartOfFrame && segmentLength >= 7) {
        height = view.getUint16(segmentStart + 1, false);
        width = view.getUint16(segmentStart + 3, false);
      }
      offset = segmentEnd;
    }

    if (!width || !height) throw new Error('无法安全读取 JPEG 尺寸信息');
    return {width, height, orientation};
  }

  if (isWebp && bytes.length >= 30) {
    let offset = 12;
    while (offset + 8 <= bytes.length) {
      const chunkSize = view.getUint32(offset + 4, true);
      const payload = offset + 8;
      if (payload + chunkSize > bytes.length) break;
      const chunkType = String.fromCharCode(...bytes.subarray(offset, offset + 4));
      if (chunkType === 'VP8X' && chunkSize >= 10) {
        const width = 1 + bytes[payload + 4] + (bytes[payload + 5] << 8) + (bytes[payload + 6] << 16);
        const height = 1 + bytes[payload + 7] + (bytes[payload + 8] << 8) + (bytes[payload + 9] << 16);
        return {width, height, orientation: 1};
      }
      if (chunkType === 'VP8L' && chunkSize >= 5 && bytes[payload] === 0x2f) {
        const width = 1 + bytes[payload + 1] + ((bytes[payload + 2] & 0x3f) << 8);
        const height = 1 + (bytes[payload + 2] >> 6) + (bytes[payload + 3] << 2) + ((bytes[payload + 4] & 0x0f) << 10);
        return {width, height, orientation: 1};
      }
      if (chunkType === 'VP8 ' && chunkSize >= 10 && bytes[payload + 3] === 0x9d && bytes[payload + 4] === 0x01 && bytes[payload + 5] === 0x2a) {
        const width = (bytes[payload + 6] | (bytes[payload + 7] << 8)) & 0x3fff;
        const height = (bytes[payload + 8] | (bytes[payload + 9] << 8)) & 0x3fff;
        return {width, height, orientation: 1};
      }
      offset = payload + chunkSize + (chunkSize % 2);
    }
    throw new Error('无法安全读取 WebP 尺寸信息');
  }

  throw new Error('无法安全读取图片尺寸信息');
}
