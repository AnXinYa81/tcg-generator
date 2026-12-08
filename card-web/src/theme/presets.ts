/** 定义独立于稀有度的五套卡体、金属和特效预设，供界面及纯TS渲染共用。 */
import {GOLD_STOPS, SCENE, STAGE, SUBJECT} from '../geo';
import type {CardParameters, ThemeKey} from '../types';

export interface ThemePreset {
  name: string;
  description: string;
  body: readonly [string, string, string];
  metal: readonly string[];
  hue: number;
  glowAlpha: number;
  light: string;
  lightRgb: string;
  holoHues: readonly number[];
  holo: number;
}

// 保留原有五个ThemeKey以兼容状态契约；键名不再意味着对应稀有度。
export const THEME_PRESETS: Record<ThemeKey, ThemePreset> = {
  SSR: {
    name: '星辉金', description: '深海蓝 · 暖金 · 全息中',
    body: ['#10283e', '#081525', '#111e30'], metal: GOLD_STOPS,
    hue: 212, glowAlpha: .3, light: '#ffe1a1', lightRgb: '255,225,161',
    holoHues: [32, 52, 190, 230, 275, 320, 42, 65], holo: .55,
  },
  UR: {
    name: '镭射银', description: '亮银 · 铬银 · 全息强',
    body: ['#343e4e', '#121c2d', '#394455'],
    metal: ['#202936', '#5b6c81', '#aebdce', '#e1eaf5', '#ffffff', '#d6e1f1', '#8499af', '#364356'],
    hue: 225, glowAlpha: .25, light: '#e4eeff', lightRgb: '228,238,255',
    holoHues: [300, 260, 210, 170, 90, 35, 0, 300], holo: 1,
  },
  SR: {
    name: '黑金', description: '哑光黑 · 暗金 · 全息弱',
    body: ['#11100f', '#060607', '#17130f'],
    metal: ['#171006', '#493315', '#7d5d28', '#b39550', '#e1ce8f', '#9e7d39', '#60451b', '#261a09'],
    hue: 38, glowAlpha: .1, light: '#c8a35b', lightRgb: '200,163,91',
    holoHues: [22, 30, 38, 46, 54, 42, 30, 22], holo: .15,
  },
  R: {
    name: '冰蓝', description: '深蓝 · 银白 · 冷光',
    body: ['#092d49', '#041426', '#0b3452'],
    metal: ['#123448', '#3e738b', '#83bed5', '#c7eef9', '#f3ffff', '#b1e0ee', '#619aaf', '#244c61'],
    hue: 196, glowAlpha: .3, light: '#8fe7ff', lightRgb: '143,231,255',
    holoHues: [175, 185, 195, 205, 225, 210, 190, 175], holo: .6,
  },
  SECRET: {
    name: '血月', description: '暗红 · 赤金 · 全息强 · 红光',
    body: ['#3c101c', '#1b070f', '#360a18'],
    metal: ['#310b08', '#782919', '#b95b31', '#efb173', '#ffe1b2', '#d5854e', '#9d3e23', '#4f160f'],
    hue: 350, glowAlpha: .3, light: '#ff6d77', lightRgb: '255,109,119',
    holoHues: [320, 335, 350, 5, 20, 40, 15, 340], holo: .95,
  },
};

export const THEME_ORDER: ThemeKey[] = ['SSR', 'UR', 'SR', 'R', 'SECRET'];

/** 创建互不共享引用的初始参数。
 * @returns 默认星辉金参数，不含任何图片。
 * 副作用：无。
 */
export function createDefaultParameters(): CardParameters {
  return {
    text: {name: '星辉旅人', title: '永夜中的守望者', rarity: 'SSR', no: '017', series: '星辉典藏系列'},
    style: {
      theme: 'SSR', hue: 0, holo: THEME_PRESETS.SSR.holo, goldThick: STAGE.defaultGold,
      emboss: 1, sceneBlur: SCENE.blur, sparkle: 1
    },
    fit: {scale: SUBJECT.defaultScale, dx: 0, dy: 0, breakout: 0},
  };
}

/** 将主题基础色相与用户偏移合成实际色相。
 * @param style 当前风格参数。
 * @returns 零至360度内的色相。
 * 副作用：无。
 */
export function resolveThemeHue(style: CardParameters['style']): number {
  return (THEME_PRESETS[style.theme].hue + style.hue) % 360;
}
