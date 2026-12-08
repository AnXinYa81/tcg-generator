/** 保存卡片、20步纯参数历史与编辑事务；人物和背景图片分别留在source/scene中。 */
import {defineStore} from 'pinia';
import {EDITOR} from '../geo';
import {createDefaultParameters, THEME_PRESETS} from '../theme/presets';
import {captureParameters, normalizeParameters} from './persist';
import type {CardParameters, CardState, ThemeKey} from '../types';

function equalParameters(left: CardParameters, right: CardParameters): boolean {
  return JSON.stringify(captureParameters(left)) === JSON.stringify(captureParameters(right));
}

export const useCardStore = defineStore('card', {
  state: () => ({
    card: {
      ...createDefaultParameters(),
      scene: {kind: 'preset', presetId: 'starry'},
      source: {kind: 'none'}
    } as CardState,
    past: [] as CardParameters[],
    future: [] as CardParameters[],
    editOrigin: null as CardParameters | null,
  }),
  getters: {
    canUndo: state => state.past.length > 0 || (state.editOrigin !== null && !equalParameters(state.editOrigin, state.card)),
    canRedo: state => state.future.length > 0,
  },
  actions: {
    /** 初始化恢复参数，不产生撤销记录。
     * @param parameters 已验证参数。
     * @returns 无返回值。
     * 副作用：替换参数并清空参数历史，保留source。
     */
    initialize(parameters: CardParameters): void {
      this.card = {...normalizeParameters(parameters), scene: this.card.scene, source: this.card.source};
      this.past = [];
      this.future = [];
      this.editOrigin = null;
    },
    /** 开始一次文本输入或滑块拖动事务。
     * @returns 无返回值。
     * 副作用：记录编辑前的纯参数，不捕获图片。
     */
    beginEdit(): void {
      if (!this.editOrigin) this.editOrigin = captureParameters(this.card);
    },
    /** 提交编辑事务，整次拖动或文本输入只占一步。
     * @returns 无返回值。
     * 副作用：有实际变更时追加历史，最多保留20步。
     */
    endEdit(): void {
      if (this.editOrigin && !equalParameters(this.editOrigin, this.card)) this.pushHistory(this.editOrigin);
      this.editOrigin = null;
    },
    /** 记录一个已经结束的参数版本。
     * @param parameters 编辑前快照。
     * @returns 无返回值。
     * 副作用：丢弃最旧历史并清空重做。
     */
    pushHistory(parameters: CardParameters): void {
      this.past.push(captureParameters(parameters));
      if (this.past.length > EDITOR.historyLimit) this.past.shift();
      this.future = [];
    },
    /** 原子替换文本、材质、姿态参数。
     * @param parameters 新参数。
     * @returns 无返回值。
     * 副作用：更新参数与撤销历史，source对象不变。
     */
    updateParameters(parameters: CardParameters): void {
      const next = normalizeParameters(parameters);
      if (equalParameters(next, this.card)) return;
      if (!this.editOrigin) this.pushHistory(this.card);
      else this.future = [];
      this.card = {...next, scene: this.card.scene, source: this.card.source};
    },
    /** 兼容上传及画笔的完整状态更新，图片不进入历史。
     * @param next 新卡片状态。
     * @returns 无返回值。
     * 副作用：替换source，只有参数变化才记录历史。
     */
    setCard(next: CardState): void {
      this.updateParameters(captureParameters(next));
      this.card = {...this.card, scene: next.scene, source: next.source};
    },
    /** 一次性应用主题及对应全息默认值。
     * @param theme 主题键，与稀有度独立。
     * @returns 无返回值。
     * 副作用：重置色相偏移，更新卡体、边框和特效所用参数。
     */
    applyTheme(theme: ThemeKey): void {
      this.endEdit();
      this.updateParameters({
        ...captureParameters(this.card),
        style: {...this.card.style, theme, hue: 0, holo: THEME_PRESETS[theme].holo}
      });
    },
    /** 撤销最近一次参数修改。
     * @returns 无返回值。
     * 副作用：移动历史快照，保留当前图片。
     */
    undo(): void {
      this.endEdit();
      const previous = this.past.pop();
      if (!previous) return;
      this.future.push(captureParameters(this.card));
      this.card = {...captureParameters(previous), scene: this.card.scene, source: this.card.source};
    },
    /** 重做刚撤销的参数修改。
     * @returns 无返回值。
     * 副作用：移动历史快照，保留当前图片。
     */
    redo(): void {
      this.endEdit();
      const next = this.future.pop();
      if (!next) return;
      this.past.push(captureParameters(this.card));
      this.card = {...captureParameters(next), scene: this.card.scene, source: this.card.source};
    },
    /** 在界面二次确认后恢复默认参数。
     * @returns 无返回值。
     * 副作用：产生一步可撤销重置，不清除图片。
     */
    resetParameters(): void {
      this.endEdit();
      this.updateParameters(createDefaultParameters());
    },
  },
});
