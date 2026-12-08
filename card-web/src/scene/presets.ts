/** 定义背景预设并用Canvas原语生成固定、可缓存的场景，不依赖固定图片。 */
import type {ScenePresetId} from '../types';

export const SCENE_PRESETS: { id: ScenePresetId; name: string; colors: [string, string, string] }[] = [
  {id: 'starry', name: '星夜', colors: ['#080e31', '#34477a', '#111824']},
  {id: 'sunset', name: '暮色', colors: ['#33365d', '#d38b76', '#292039']},
  {id: 'dark-gold', name: '暗金', colors: ['#181511', '#826339', '#16151b']},
];
const cache = new Map<ScenePresetId, HTMLCanvasElement>();

/** 获取固定预设素材，仅在首次使用时绘制。
 * @param id 预设标识。
 * @returns 缓存的背景画布。
 * 副作用：首次分配离屏画布，无图片生成API或网络请求。
 */
export function scenePresetImage(id: ScenePresetId = 'starry'): HTMLCanvasElement {
  const previous = cache.get(id);
  if (previous) return previous;
  const preset = SCENE_PRESETS.find(item => item.id === id) ?? SCENE_PRESETS[0];
  const canvas = document.createElement('canvas');
  canvas.width = 800;
  canvas.height = 800;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法创建背景预设');
  const gradient = ctx.createLinearGradient(0, 0, 240, 800);
  gradient.addColorStop(0, preset.colors[0]);
  gradient.addColorStop(.58, preset.colors[1]);
  gradient.addColorStop(1, preset.colors[2]);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 800, 800);
  const glow = ctx.createRadialGradient(580, 350, 5, 580, 350, 370);
  glow.addColorStop(0, id === 'sunset' ? '#ffe4a077' : '#cfb98133');
  glow.addColorStop(1, '#00000000');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 800, 800);
  // 大尺度明暗与稀疏星点经可调虚化后成为柔和层次。
  ctx.fillStyle = id === 'dark-gold' ? '#cead6866' : '#e4e8ff88';
  for (let i = 0; i < 35; i++) {
    const x = (i * 173 + 51) % 800;
    const y = (i * 127 + 83) % 620;
    ctx.beginPath();
    ctx.arc(x, y, i % 7 === 0 ? 6 : 2, 0, Math.PI * 2);
    ctx.fill();
  }
  cache.set(id, canvas);
  return canvas;
}
