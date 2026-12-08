/** 白名单序列化卡面参数，并以500ms节流写入localStorage，绝不保存图片。 */
import {EDITOR, RARITY_THEME} from '../geo';
import {createDefaultParameters, THEME_PRESETS} from '../theme/presets';
import type {CardParameters, Rarity, ThemeKey} from '../types';

export const PARAMETER_STORAGE_KEY = 'xingcang:card-parameters:v1';

/** 复制明确允许持久化的字段。
 * @param value 当前卡片或参数。
 * @returns 独立的纯参数对象。
 * 副作用：无，不访问图片。
 */
export function captureParameters(value: CardParameters): CardParameters {
  return {text: {...value.text}, style: {...value.style}, fit: {...value.fit}};
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function finiteNumber(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

function textValue(value: unknown, fallback: string, limit?: number): string {
  if (typeof value !== 'string') return fallback;
  return limit === undefined ? value : Array.from(value).slice(0, limit).join('');
}

/** 对不可信存储参数逐字段检查并限幅。
 * @param value JSON解析后的未知值。
 * @returns 只含白名单字段的有效参数，坏字段回退默认值。
 * 副作用：无。
 */
export function normalizeParameters(value: unknown): CardParameters {
  const defaults = createDefaultParameters();
  if (!isRecord(value)) return defaults;
  const text = isRecord(value.text) ? value.text : {};
  const style = isRecord(value.style) ? value.style : {};
  const fit = isRecord(value.fit) ? value.fit : {};
  const rarity = typeof text.rarity === 'string' && Object.hasOwn(RARITY_THEME, text.rarity)
    ? text.rarity as Rarity : defaults.text.rarity;
  const theme = typeof style.theme === 'string' && Object.hasOwn(THEME_PRESETS, style.theme)
    ? style.theme as ThemeKey : defaults.style.theme;
  return {
    text: {
      name: textValue(text.name, defaults.text.name, EDITOR.nameLimit),
      title: textValue(text.title, defaults.text.title, EDITOR.titleLimit), rarity,
      no: textValue(text.no, defaults.text.no), series: textValue(text.series, defaults.text.series)
    },
    style: {
      theme, hue: finiteNumber(style.hue, defaults.style.hue, 0, EDITOR.hueMax),
      holo: finiteNumber(style.holo, THEME_PRESETS[theme].holo, 0, 1),
      goldThick: finiteNumber(style.goldThick, defaults.style.goldThick, 0, 1),
      emboss: finiteNumber(style.emboss, defaults.style.emboss, 0, 1),
      sceneBlur: finiteNumber(style.sceneBlur, defaults.style.sceneBlur, 0, EDITOR.blurMax),
      sparkle: finiteNumber(style.sparkle, defaults.style.sparkle, 0, 1)
    },
    fit: {
      scale: finiteNumber(fit.scale, defaults.fit.scale, EDITOR.pose.scaleMin, EDITOR.pose.scaleMax),
      dx: finiteNumber(fit.dx, defaults.fit.dx, EDITOR.pose.offsetMin, EDITOR.pose.offsetMax),
      dy: finiteNumber(fit.dy, defaults.fit.dy, EDITOR.pose.offsetMin, EDITOR.pose.offsetMax),
      breakout: finiteNumber(fit.breakout, defaults.fit.breakout, 0, EDITOR.pose.breakoutMax)
    },
  };
}

/** 读取当前版本的参数，损坏或禁用存储时安全回退。
 * @param notify 向界面报告恢复失败的回调。
 * @returns 校验后的参数，不恢复上传图片。
 * 副作用：只读localStorage，失败时调用提示。
 */
export function restoreParameters(notify: (message: string) => void): CardParameters {
  try {
    const raw = localStorage.getItem(PARAMETER_STORAGE_KEY);
    if (!raw) return createDefaultParameters();
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || parsed.version !== 1 || !isRecord(parsed.parameters)) {
      throw new Error('参数版本或结构无效');
    }
    return normalizeParameters(parsed.parameters);
  } catch {
    notify('无法恢复本地设置，已使用默认参数');
    return createDefaultParameters();
  }
}

/** 创建带末次提交的参数节流器。
 * @param notify 存储不可用时的中文提示回调。
 * @returns 安排写入与清理方法。
 * 副作用：变更后每500ms最多写一次；页面离开及卸载时提交待写参数。
 */
export function createParameterPersistence(notify: (message: string) => void) {
  let pending: CardParameters | undefined;
  let timer = 0;
  let warned = false;

  function flush(): void {
    window.clearTimeout(timer);
    timer = 0;
    if (!pending) return;
    const snapshot = pending;
    pending = undefined;
    try {
      localStorage.setItem(PARAMETER_STORAGE_KEY, JSON.stringify({version: 1, parameters: snapshot}));
      warned = false;
    } catch {
      if (!warned) notify('本地存储不可用，当前设置仍可编辑，但刷新后可能丢失');
      warned = true;
    }
  }

  window.addEventListener('pagehide', flush);
  return {
    schedule(parameters: CardParameters): void {
      pending = captureParameters(parameters);
      // 首次变更启动固定500ms窗口，连续输入不会无限推迟写入，区别于防抖。
      if (!timer) timer = window.setTimeout(flush, EDITOR.persistDelay);
    },
    dispose(): void {
      flush();
      window.removeEventListener('pagehide', flush);
    },
  };
}
