/** 白名单文案与参数的UTF-8 base64url分享，不接受图片或执行链接中的代码。 */
import {normalizeParameters} from '../stores/persist';
import type {CardParameters} from '../types';

export const SHARE_HASH_PREFIX = '#card=';
export const SHARE_MAX_LENGTH = 1800;

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function encodePayload(value: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** 生成无图片的分享URL，超长时只保留必要文案、稀有度与主题。
 * @param parameters 当前文案、风格及姿态；只读取白名单字段。
 * @param locationUrl 当前页面URL，输出放在hash，不请求服务器。
 * @returns 链接及是否精简；必要文本过长时继续截短并标记。
 * 副作用：无，不修改地址栏或上传图片。
 */
export function createShareLink(parameters: CardParameters, locationUrl = location.href): {
  url: string;
  reduced: boolean
} {
  const base = new URL(locationUrl);
  base.hash = '';
  const clean = normalizeParameters(parameters);
  const build = (value: unknown) => base.href + SHARE_HASH_PREFIX + encodePayload(value);
  const full = build({version: 1, parameters: clean});
  if (full.length <= SHARE_MAX_LENGTH) return {url: full, reduced: false};
  const minimal = {
    text: {
      name: clean.text.name,
      title: clean.text.title,
      rarity: clean.text.rarity,
      no: Array.from(clean.text.no).slice(0, 64).join('')
    },
    style: {theme: clean.style.theme}
  };
  let url = build({version: 1, reduced: true, parameters: minimal});
  // 编号/必要文字也可能很长；按Unicode字符逐步截断，不能切坏代理对。
  for (const key of ['no', 'title', 'name'] as const) {
    while (url.length > SHARE_MAX_LENGTH && minimal.text[key].length) {
      minimal.text[key] = Array.from(minimal.text[key]).slice(0, -1).join('');
      url = build({version: 1, reduced: true, parameters: minimal});
    }
  }
  if (url.length > SHARE_MAX_LENGTH) throw new Error('当前页面地址过长，无法生成1800字符以内的分享链接');
  return {url, reduced: true};
}

/** 解码分享hash并验证数据结构和参数范围。
 * @param hash location.hash；非分享hash返回null。
 * @returns 校验后的参数及精简标记；坏链接抛出中文错误由界面提示。
 * 副作用：无；图片/未知字段全部丢弃。
 */
export function decodeShareHash(hash: string): { parameters: CardParameters; reduced: boolean } | null {
  if (!hash.startsWith(SHARE_HASH_PREFIX)) return null;
  const token = hash.slice(SHARE_HASH_PREFIX.length);
  if (!token || token.length > SHARE_MAX_LENGTH || !/^[A-Za-z0-9_-]+$/.test(token)) {
    throw new Error('分享链接无效或过长');
  }
  try {
    const binary = atob(token.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - token.length % 4) % 4));
    const bytes = Uint8Array.from(binary, character => character.charCodeAt(0));
    const parsed: unknown = JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(bytes));
    if (!record(parsed) || parsed.version !== 1 || !record(parsed.parameters)
      || !record(parsed.parameters.text) || !record(parsed.parameters.style)) throw new Error('分享结构无效');
    return {parameters: normalizeParameters(parsed.parameters), reduced: parsed.reduced === true};
  } catch {
    throw new Error('分享链接无法读取，请重新生成');
  }
}
