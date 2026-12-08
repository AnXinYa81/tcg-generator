/** 声明卡片编辑状态及可选主题类型。 */
import type {RARITY_THEME} from './geo'

export type Rarity = keyof typeof RARITY_THEME
export type ThemeKey = Rarity

export type ScenePresetId = 'starry' | 'sunset' | 'dark-gold';

export interface SceneState {
  kind: 'original' | 'upload' | 'preset' | 'none';
  presetId?: ScenePresetId;
  image?: ImageBitmap | HTMLCanvasElement;
}

/** 参数快照只包含可序列化字段，图片与画笔蒙版不进入参数历史或持久化。 */
export type CardParameters = Pick<CardState, 'text' | 'style' | 'fit'>;

export interface CardState {
  scene: SceneState;
  text: { name: string; title: string; rarity: Rarity; no: string; series: string }
  style: {
    theme: ThemeKey;
    hue: number;
    holo: number;
    goldThick: number;
    emboss: number;
    sceneBlur: number;
    sparkle: number
  }
  fit: { scale: number; dx: number; dy: number; breakout: number }
  source: {
    kind: 'none' | 'upload' | 'sample' | 'ai';
    image?: ImageBitmap;
    mask?: HTMLCanvasElement;
    maskReady?: boolean;
    subject?: HTMLCanvasElement
  }
}
