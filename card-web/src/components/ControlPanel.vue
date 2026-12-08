<script setup
        lang="ts">
/** 提供卡面文本、独立主题、材质及姿态编辑，按编辑手势合并参数历史。 */
import {onBeforeUnmount, ref} from 'vue';
import {EXPORT_MODES, type ExportMode, type ExportOptions} from '../export/export-card';
import {EDITOR} from '../geo';
import {THEME_ORDER, THEME_PRESETS} from '../theme/presets';
import {useCardStore} from '../stores/card';
import {captureParameters} from '../stores/persist';
import type {CardParameters, Rarity, ThemeKey} from '../types';

defineProps<{ message: string; shareUrl: string; exporting: boolean }>();
const emit = defineEmits<{ toast: [message: string]; download: [options: ExportOptions]; share: [] }>();
const store = useCardStore();
const exportMode = ref<ExportMode>('hd');
const watermark = ref(false);
const rarities: Rarity[] = ['SSR', 'UR', 'SR', 'R', 'SECRET'];
let frame = 0;
let pendingStyle: Partial<CardParameters['style']> = {};
let pendingFit: Partial<CardParameters['fit']> = {};

// 全息：v∈[0,1]，虹彩alpha=.06×v、蚀刻alpha=.055×v，扫光/高光也乘v。
// 金边：v∈[0,1]，轮廓缩放范围由geo.SUBJECT定义，不改变固定卡框几何。
// 浮雕：v∈[0,1]，轮廓亮/暗/金属/冷光alpha分别为.34/.42/.13/.16×v。
// 背景虚化在背景区块调节：0～40px，按同一编辑事务合并拖动与键盘历史。
// 色相：v∈[0,360]，卡体色相=(预设基础色相+v)%360，全息色带每个色相加v。
const styleSliders = [
  {key: 'holo', label: '全息强度', max: EDITOR.unitMax, step: EDITOR.unitStep, unit: ''},
  {key: 'goldThick', label: '金边厚度', max: EDITOR.unitMax, step: EDITOR.unitStep, unit: ''},
  {key: 'emboss', label: '浮雕强度', max: EDITOR.unitMax, step: EDITOR.unitStep, unit: ''},
  {key: 'hue', label: '色相偏移', max: EDITOR.hueMax, step: 1, unit: '°'},
] as const;

// 姿态映射保留阶段3契约：缩放1～1.6，平移±120px，破框上移0～40px。
const fitSliders = [
  {key: 'scale', label: '人物缩放', min: EDITOR.pose.scaleMin, max: EDITOR.pose.scaleMax, step: .01},
  {key: 'dx', label: '水平位移', min: EDITOR.pose.offsetMin, max: EDITOR.pose.offsetMax, step: 1},
  {key: 'dy', label: '垂直位移', min: EDITOR.pose.offsetMin, max: EDITOR.pose.offsetMax, step: 1},
  {key: 'breakout', label: '破框幅度', min: 0, max: EDITOR.pose.breakoutMax, step: 1},
] as const;

function flushPending(): void {
  cancelAnimationFrame(frame);
  frame = 0;
  if (!Object.keys(pendingStyle).length && !Object.keys(pendingFit).length) return;
  store.updateParameters({
    ...captureParameters(store.card),
    style: {...store.card.style, ...pendingStyle}, fit: {...store.card.fit, ...pendingFit}
  });
  pendingStyle = {};
  pendingFit = {};
}

function queueSlider(group: 'style' | 'fit', key: string, event: Event): void {
  const value = Number((event.target as HTMLInputElement).value);
  if (group === 'style') pendingStyle = {...pendingStyle, [key]: value};
  else pendingFit = {...pendingFit, [key]: value};
  if (!frame) frame = requestAnimationFrame(flushPending);
}

function finishEdit(): void {
  flushPending();
  store.endEdit();
}

function changeText(key: keyof CardParameters['text'], event: Event): void {
  if (event instanceof InputEvent && event.isComposing) return;
  const input = event.target as HTMLInputElement | HTMLSelectElement;
  const limit = key === 'name' ? EDITOR.nameLimit : key === 'title' ? EDITOR.titleLimit : undefined;
  const characters = Array.from(input.value);
  const value = limit === undefined ? input.value : characters.slice(0, limit).join('');
  if (value !== input.value) {
    input.value = value;
    emit('toast', `${key === 'name' ? '角色名' : '副标题'}最多${limit}字，已自动截断`);
  }
  store.updateParameters({...captureParameters(store.card), text: {...store.card.text, [key]: value}});
}

function chooseTheme(theme: ThemeKey): void {
  finishEdit();
  store.applyTheme(theme);
}

function undo(): void {
  finishEdit();
  store.undo();
}

function redo(): void {
  finishEdit();
  store.redo();
}

function reset(): void {
  finishEdit();
  if (window.confirm('确定恢复默认文本、主题和姿态参数吗？当前图片会保留，此操作可撤销。')) {
    store.resetParameters();
    emit('toast', '已恢复默认参数，可撤销；当前图片已保留');
  }
}

onBeforeUnmount(finishEdit);
</script>

<template>
  <aside class="control-panel"
         tabindex="0"
         aria-label="卡片控制面板">
    <div class="editor-brand">
      <div><p class="eyebrow">卡片设置</p>
        <h2>编辑卡片</h2></div>
    </div>
    <p class="panel-copy">文字、配色和光泽都能在这里调整。<span class="panel-scroll-cue"
                                                              aria-hidden="true">更多设置 <span>↓</span></span></p>
    <div class="history-actions">
      <button type="button"
              :disabled="!store.canUndo"
              @click="undo">撤销
      </button>
      <button type="button"
              :disabled="!store.canRedo"
              @click="redo">重做
      </button>
      <button type="button"
              @click="reset">重置参数
      </button>
    </div>
    <section class="editor-section"
             aria-labelledby="text-heading">
      <h2 id="text-heading"><span>01</span> 卡面文字</h2>
      <div class="editor-fields">
        <label class="field-wide">角色名 <span>{{ Array.from(store.card.text.name).length }}/14</span>
          <input aria-label="角色名"
                 :value="store.card.text.name"
                 @focus="store.beginEdit"
                 @input="changeText('name', $event)"
                 @compositionend="changeText('name', $event)"
                 @blur="finishEdit">
        </label>
        <label class="field-wide">副标题 <span>{{ Array.from(store.card.text.title).length }}/18</span>
          <input aria-label="副标题"
                 :value="store.card.text.title"
                 @focus="store.beginEdit"
                 @input="changeText('title', $event)"
                 @compositionend="changeText('title', $event)"
                 @blur="finishEdit">
        </label>
        <label>稀有度
          <select aria-label="稀有度"
                  :value="store.card.text.rarity"
                  @change="changeText('rarity', $event)">
            <option v-for="rarity in rarities"
                    :key="rarity"
                    :value="rarity">{{ rarity }}
            </option>
          </select>
        </label>
        <label>编号
          <input aria-label="编号"
                 :value="store.card.text.no"
                 @focus="store.beginEdit"
                 @input="changeText('no', $event)"
                 @blur="finishEdit">
        </label>
        <label class="field-wide">系列名
          <input aria-label="系列名"
                 :value="store.card.text.series"
                 @focus="store.beginEdit"
                 @input="changeText('series', $event)"
                 @blur="finishEdit">
        </label>
      </div>
    </section>
    <section class="editor-section"
             aria-labelledby="theme-heading">
      <h2 id="theme-heading"><span>02</span> 卡面样式</h2>
      <div class="theme-options">
        <button v-for="key in THEME_ORDER"
                :key="key"
                type="button"
                :data-theme="key"
                :aria-pressed="store.card.style.theme === key"
                :aria-label="THEME_PRESETS[key].name"
                :title="THEME_PRESETS[key].description"
                @click="chooseTheme(key)">
          <span class="theme-swatch"
                aria-hidden="true"
                :style="{background: 'linear-gradient(135deg,' + THEME_PRESETS[key].body[0] + ', ' + THEME_PRESETS[key].metal[3] + ')'}"></span>
          <span>{{ THEME_PRESETS[key].name }}</span>
          <span v-if="store.card.style.theme === key"
                class="theme-check"
                aria-hidden="true">✓</span>
        </button>
      </div>
      <p class="theme-description">{{ THEME_PRESETS[store.card.style.theme].description }}</p>
    </section>
    <section class="editor-section"
             aria-labelledby="material-heading">
      <h2 id="material-heading"><span>03</span> 光泽与质感</h2>
      <label v-for="slider in styleSliders"
             :key="slider.key"
             class="editor-slider">
        <span>{{ slider.label }}<output>{{
            store.card.style[slider.key].toFixed(slider.step === 1 ? 0 : 2)
          }}{{ slider.unit }}</output></span>
        <input type="range"
               :aria-label="slider.label"
               :min="EDITOR.unitMin"
               :max="slider.max"
               :step="slider.step"
               :value="store.card.style[slider.key]"
               @focus="store.beginEdit"
               @pointerdown="store.beginEdit"
               @input="queueSlider('style', slider.key, $event)"
               @change="finishEdit"
               @blur="finishEdit">
      </label>
    </section>
    <section class="editor-section"
             aria-label="上传与抠图">
      <h2><span>04</span> 人物素材</h2>
      <slot name="upload"></slot>
      <template v-if="store.card.source.kind === 'upload'">
        <slot name="cutout"></slot>
        <label v-for="slider in fitSliders"
               :key="slider.key"
               class="editor-slider">
          <span>{{ slider.label }}<output>{{
              store.card.fit[slider.key].toFixed(slider.step === 1 ? 0 : 2)
            }}</output></span>
          <input type="range"
                 :aria-label="slider.label"
                 :min="slider.min"
                 :max="slider.max"
                 :step="slider.step"
                 :value="store.card.fit[slider.key]"
                 @focus="store.beginEdit"
                 @pointerdown="store.beginEdit"
                 @input="queueSlider('fit', slider.key, $event)"
                 @change="finishEdit"
                 @blur="finishEdit">
        </label>
      </template>
    </section>
    <section class="editor-section"
             aria-labelledby="scene-heading">
      <h2 id="scene-heading"><span>05</span> 背景</h2>
      <slot name="scene"></slot>
      <label class="editor-slider">
        <span>背景虚化<output>{{ store.card.style.sceneBlur.toFixed(0) }} px</output></span>
        <input type="range"
               aria-label="背景虚化"
               :min="EDITOR.unitMin"
               :max="EDITOR.blurMax"
               :step="1"
               :value="store.card.style.sceneBlur"
               @focus="store.beginEdit"
               @pointerdown="store.beginEdit"
               @input="queueSlider('style', 'sceneBlur', $event)"
               @change="finishEdit"
               @blur="finishEdit">
      </label>
    </section>
    <section class="editor-section export-controls"
             aria-labelledby="export-heading">
      <h2 id="export-heading"><span>06</span> 导出与分享</h2>
      <label>导出规格
        <select v-model="exportMode"
                aria-label="导出规格">
          <option v-for="item in EXPORT_MODES"
                  :key="item.value"
                  :value="item.value">{{ item.label }}
          </option>
        </select>
      </label>
      <label class="watermark-control"><input v-model="watermark"
                                              type="checkbox">添加右下角水印</label>
      <p v-if="exportMode === 'print'"
         class="export-hint">成品63×88mm，含出血69×94mm。交印刷厂转CMYK并对金色做去饱和补偿。</p>
      <button class="export-button"
              type="button"
              :disabled="store.card.source.kind === 'none' || exporting"
              @click="finishEdit(); emit('download', {mode: exportMode, watermark})">
        {{ exporting ? '正在导出…' : '导出 PNG' }}
      </button>
      <button class="share-button"
              type="button"
              @click="finishEdit(); emit('share')">复制分享链接
      </button>
      <p class="export-hint">链接只保存文字和设置，不含图片。打开后需要重新选择人物图和背景。</p>
      <label v-if="shareUrl">分享链接
        <textarea :value="shareUrl"
                  readonly
                  rows="3"
                  aria-label="分享链接"
                  @focus="($event.target as HTMLTextAreaElement).select()"></textarea>
      </label>
    </section>
    <p v-if="message"
       class="toast-message"
       role="status"
       aria-live="polite">{{ message }}</p>
    <p class="privacy-note"><span aria-hidden="true">◆</span> 图片仅在本地处理，不上传服务器</p>
  </aside>
</template>

<style scoped>
.editor-brand {
  display: flex;
  align-items: center;
  gap: 11px;
}

.editor-brand .eyebrow {
  margin: 0 0 5px;
  color: var(--ui-muted);
  font-size: 11px;
  letter-spacing: .12em;
}

.editor-brand h2 {
  margin: 0;
  font-size: 19px;
  font-weight: 400;
  letter-spacing: -.02em;
  line-height: 1.4;
}

.panel-copy {
  margin: 18px 0 20px;
  color: var(--ui-muted);
  font-size: 13px;
  line-height: 1.7;
}

.panel-scroll-cue {
  display: flex;
  justify-content: space-between;
  margin-top: 13px;
  color: var(--ui-accent);
  font-size: 11px;
  letter-spacing: .08em;
}

.panel-scroll-cue > span {
  display: inline-block;
  transition: transform 350ms cubic-bezier(.22, 1, .36, 1);
}

.control-panel:hover .panel-scroll-cue > span {
  transform: translateY(3px);
}

.editor-brand, .history-actions {
  animation: editor-enter 700ms 140ms cubic-bezier(.22, 1, .36, 1) both;
}

.history-actions {
  display: grid;
  grid-template-columns: 1fr 1fr 1.35fr;
  gap: 6px;
}

button {
  cursor: pointer;
  transition: color 220ms ease, background-color 220ms ease, border-color 220ms ease, transform 300ms cubic-bezier(.22, 1, .36, 1);
}

button:active:not(:disabled) {
  transform: scale(.97);
}

.history-actions button, .theme-options button {
  min-height: 36px;
  border: 1px solid var(--ui-line);
  border-radius: 8px;
  background: transparent;
  color: var(--ui-text);
  font-size: 13px;
}

.history-actions button {
  border-radius: 999px;
}

.history-actions button:not(:disabled):hover {
  border-color: var(--ui-accent);
  background: var(--ui-paper);
  color: var(--ui-accent);
}

button:disabled {
  cursor: default;
  opacity: .38;
}

.editor-section {
  margin-top: 28px;
  padding-top: 24px;
  border-top: 1px solid var(--ui-line);
}

.editor-section h2 {
  transition: color 240ms ease;
}

.editor-section:focus-within h2 {
  color: var(--ui-accent);
}

.editor-section h2 {
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 0 0 20px;
  color: var(--ui-text);
  font-size: 14px;
  font-weight: 500;
  letter-spacing: .02em;
}

.editor-section h2 span {
  color: var(--ui-accent);
  font-family: Consolas, monospace;
  font-size: 12px;
  font-weight: 400;
}

.editor-section h2 span::before {
  content: '(';
}

.editor-section h2 span::after {
  content: ')';
}

.editor-fields {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px 12px;
}

.editor-fields label {
  position: relative;
  display: grid;
  min-width: 0;
  gap: 8px;
  color: var(--ui-muted);
  font-size: 13px;
}

.editor-fields label > span {
  position: absolute;
  right: 0;
  color: var(--ui-muted);
  font-family: Consolas, monospace;
  font-size: 11px;
}

.field-wide {
  grid-column: 1 / -1;
}

.editor-fields input, .editor-fields select, .export-controls select, .export-controls textarea {
  width: 100%;
  min-width: 0;
  min-height: 40px;
  padding: 9px 11px;
  border: 1px solid var(--ui-line);
  border-radius: 6px;
  background: var(--ui-paper);
  color: var(--ui-text);
  font: inherit;
  font-size: 14px;
  line-height: 1.5;
  transition: border-color 180ms ease, background-color 180ms ease;
}

.editor-fields input:hover, .editor-fields select:hover, .export-controls select:hover {
  border-color: var(--ui-muted);
}

.theme-options {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px 10px;
}

.theme-options button {
  position: relative;
  display: flex;
  align-items: center;
  min-width: 0;
  min-height: 43px;
  gap: 9px;
  padding: 8px 9px;
  text-align: left;
}

.theme-options button:hover {
  border-color: var(--ui-accent);
}

.theme-options button[aria-pressed='true'] {
  border-color: var(--ui-accent);
  background: var(--ui-paper);
  color: var(--ui-accent);
}

.theme-swatch {
  flex: 0 0 21px;
  width: 21px;
  height: 21px;
  border: 1px solid rgb(17 42 51 / 12%);
  border-radius: 50%;
  transition: transform 400ms cubic-bezier(.22, 1, .36, 1);
}

.theme-options button:hover .theme-swatch, .theme-options button[aria-pressed='true'] .theme-swatch {
  transform: scale(1.12);
}

.theme-check {
  margin-left: auto;
  font-size: 12px;
}

.theme-description {
  margin: 12px 0 0;
  color: var(--ui-muted);
  font-size: 12px;
  line-height: 1.7;
}

.editor-slider {
  display: grid;
  gap: 4px;
  margin-top: 15px;
  color: var(--ui-muted);
  font-size: 13px;
}

.editor-slider > span {
  display: flex;
  justify-content: space-between;
  gap: 12px;
}

output {
  color: var(--ui-accent);
  font-family: Consolas, monospace;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

input[type='range'] {
  width: 100%;
  height: 24px;
  margin: 0;
  appearance: none;
  background: transparent;
  accent-color: var(--ui-accent);
  cursor: ew-resize;
}

input[type='range']::-webkit-slider-runnable-track {
  height: 3px;
  border-radius: 999px;
  background: var(--ui-line);
}

input[type='range']::-moz-range-track {
  height: 3px;
  border-radius: 999px;
  background: var(--ui-line);
}

input[type='range']::-webkit-slider-thumb {
  width: 13px;
  height: 13px;
  margin-top: -5px;
  appearance: none;
  border: 2px solid var(--ui-paper);
  border-radius: 50%;
  background: var(--ui-accent);
  box-shadow: 0 0 0 1px var(--ui-accent);
}

input[type='range']::-moz-range-thumb {
  width: 9px;
  height: 9px;
  border: 2px solid var(--ui-paper);
  border-radius: 50%;
  background: var(--ui-accent);
  box-shadow: 0 0 0 1px var(--ui-accent);
}

.export-controls > label {
  display: grid;
  gap: 9px;
  margin-top: 14px;
  color: var(--ui-muted);
  font-size: 13px;
}

.export-controls .watermark-control {
  display: flex;
  align-items: center;
  gap: 9px;
  line-height: 1.6;
}

.watermark-control input {
  width: 15px;
  height: 15px;
  margin: 0;
  accent-color: var(--ui-accent);
}

.export-hint {
  margin: 12px 0;
  color: var(--ui-muted);
  font-size: 12px;
  line-height: 1.8;
}

.export-controls .export-button {
  position: relative;
  width: 100%;
  min-height: 46px;
  margin: 20px 0 10px;
  padding: 12px 18px;
  border: 1px solid var(--ui-accent);
  border-radius: 999px;
  background: linear-gradient(var(--ui-text), var(--ui-text)) no-repeat left / 0% 100%, var(--ui-accent);
  color: var(--ui-paper);
  font-size: 14px;
  font-weight: 400;
  transition: background-size 450ms cubic-bezier(.22, 1, .36, 1), border-color 220ms ease, transform 300ms cubic-bezier(.22, 1, .36, 1);
}

.export-button::after {
  position: absolute;
  right: 18px;
  content: '↗';
  transition: transform 350ms cubic-bezier(.22, 1, .36, 1);
}

.export-controls .export-button:not(:disabled):hover {
  border-color: var(--ui-text);
  background-size: 100% 100%;
}

.export-button:not(:disabled):hover::after {
  transform: translate(2px, -2px);
}

.share-button {
  width: 100%;
  min-height: 43px;
  padding: 11px 16px;
  border: 1px solid var(--ui-line);
  border-radius: 999px;
  background: transparent;
  color: var(--ui-text);
  font-size: 13px;
}

.share-button:hover {
  border-color: var(--ui-accent);
  background: var(--ui-paper);
  color: var(--ui-accent);
}

.export-controls textarea {
  resize: vertical;
  overflow-wrap: anywhere;
}

button:focus-visible, input:focus-visible, select:focus-visible, textarea:focus-visible {
  outline: 2px solid var(--ui-accent);
  outline-offset: 3px;
}

.toast-message {
  position: sticky;
  bottom: 16px;
  z-index: 2;
  margin: 20px 0 0;
  padding: 13px 14px;
  border: 1px solid var(--ui-accent);
  border-radius: 12px;
  background: var(--ui-paper);
  color: var(--ui-text);
  font-size: 13px;
  line-height: 1.7;
  box-shadow: 0 6px 20px rgb(17 42 51 / 6%);
}

.privacy-note {
  margin-top: 26px;
  padding-top: 20px;
  border-top: 1px solid var(--ui-line);
  color: var(--ui-muted);
  font-size: 11px;
  line-height: 1.8;
}

.privacy-note span {
  color: var(--ui-accent);
}

@media (max-width: 760px) {
  .editor-section {
    margin-top: 26px;
    padding-top: 22px;
  }

  .editor-brand h2 {
    font-size: 20px;
  }
}

@supports (animation-timeline: view()) {
  .editor-section {
    animation: editor-section-reveal linear both;
    animation-timeline: view(block);
    animation-range-start: 0%;
    animation-range-end: 12%;
  }
}

@keyframes editor-enter {
  from {
    opacity: 0;
    transform: translateY(12px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

@keyframes editor-section-reveal {
  from {
    opacity: .35;
    transform: translateY(12px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

@media (prefers-reduced-motion: reduce) {
  .editor-brand, .history-actions, .editor-section {
    animation: none;
  }

  button:active:not(:disabled), .theme-swatch, .export-button::after, .panel-scroll-cue > span {
    transform: none !important;
  }
}
</style>
