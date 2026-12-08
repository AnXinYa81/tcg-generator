<script setup
        lang="ts">
/** 提供可缩放、多背景对照的人物蒙版精修，保留草稿撤销、重做和应用语义。 */
import {computed, onBeforeUnmount, onMounted, ref, watch} from 'vue';
import {
  cloneMask,
  paintMaskSegment,
  refineMaskEdge,
  removeMaskRegion,
  restoreMaskPatch,
  type BrushMode,
  type EdgeMode,
  type MaskPatch,
} from '../cutout/mask-brush';

const props = defineProps<{ image: ImageBitmap; mask: HTMLCanvasElement; sourceHasTransparency?: boolean }>();
const emit = defineEmits<{ close: []; apply: [mask: HTMLCanvasElement] }>();
const preview = ref<HTMLCanvasElement | null>(null);
const viewport = ref<HTMLDivElement | null>(null);
const modal = ref<HTMLElement | null>(null);
const overlay = document.createElement('canvas');
const mode = ref<BrushMode | EdgeMode | 'pan' | 'remove-region'>('erase');
const view = ref<'result' | 'overlay' | 'mask' | 'original'>('result');
const background = ref('checker');
const zoom = ref(1);
const fitScale = ref(1);
const panX = ref(0);
const panY = ref(0);
const notice = ref('');
const canvasStyle = computed(() => ({
  width: props.image.width * fitScale.value * zoom.value + 'px',
  height: props.image.height * fitScale.value * zoom.value + 'px',
  transform: `translate(-50%, -50%) translate(${panX.value}px, ${panY.value}px)`,
}));
const radius = ref(32);
const feather = ref(3);
const canUndo = ref(false);
const canRedo = ref(false);
const draft = ref<HTMLCanvasElement | null>(null);
const undoStack: MaskPatch[] = [];
const redoStack: MaskPatch[] = [];
let strokeBaseline: HTMLCanvasElement | undefined;
let strokeBounds: { left: number; top: number; right: number; bottom: number } | undefined;
let pointerPosition: { x: number; y: number } | undefined;
let isDrawing = false;
let edgeBaseline: ImageData | undefined;
let panStart: { x: number; y: number; offsetX: number; offsetY: number } | undefined;
let resizeObserver: ResizeObserver | undefined;
let previousFocus: Element | null = null;
let nativePixels: ImageData | undefined;
let nativeAlpha: Uint8Array | undefined;

/** 按可用视口适应图片，窗口变化时保持当前放大倍数。
 * @returns 无返回值。
 * 副作用：更新展示缩放，不修改蒙版。
 */
function fitPreview(): void {
  const element = viewport.value;
  if (!element) return;
  fitScale.value = Math.min((element.clientWidth - 24) / props.image.width,
    (element.clientHeight - 24) / props.image.height);
  if (zoom.value === 1) panX.value = panY.value = 0;
  renderPreview();
}

/** 改变展示倍数并以指定视口坐标为锚点。
 * @param value 相对适应视口的倍数。
 * @param anchor 指针相对视口中心的坐标。
 * @returns 无返回值。
 * 副作用：更新展示位置，不修改蒙版和历史。
 */
function setZoom(value: number, anchor = {x: 0, y: 0}): void {
  endStroke();
  const next = Math.max(1, Math.min(8, value));
  const ratio = next / zoom.value;
  panX.value = anchor.x - (anchor.x - panX.value) * ratio;
  panY.value = anchor.y - (anchor.y - panY.value) * ratio;
  zoom.value = next;
  if (next === 1) panX.value = panY.value = 0;
  pointerPosition = undefined;
  renderPreview();
}

/** 滚轮以指针位置放大或缩小。
 * @param event 滚轮事件。
 * @returns 无返回值。
 * 副作用：更新展示倍数。
 */
function wheelZoom(event: WheelEvent): void {
  if (isDrawing || panStart) return;
  const bounds = viewport.value?.getBoundingClientRect();
  if (!bounds) return;
  setZoom(zoom.value * (event.deltaY < 0 ? 1.2 : 1 / 1.2),
    {x: event.clientX - bounds.left - bounds.width / 2, y: event.clientY - bounds.top - bounds.height / 2});
}

/** 绘制抠图结果、原图、红色叠加或黑白蒙版及笔刷指示圈。
 * @returns 无返回值。
 * 副作用：更新预览画布像素。
 */
function renderPreview(): void {
  const canvas = preview.value;
  const mask = draft.value;
  if (!canvas || !mask) return;
  if (canvas.width !== props.image.width || canvas.height !== props.image.height) {
    canvas.width = props.image.width;
    canvas.height = props.image.height;
  }
  const context = canvas.getContext('2d', {willReadFrequently: Boolean(props.sourceHasTransparency)});
  if (!context) return;

  context.globalCompositeOperation = 'source-over';
  context.clearRect(0, 0, canvas.width, canvas.height);
  if (view.value === 'mask') {
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    // 原生透明素材的蒙版可能仍带原图RGB；黑白查看只读取alpha。
    context.globalCompositeOperation = 'destination-in';
    context.drawImage(mask, 0, 0);
    context.globalCompositeOperation = 'destination-over';
    context.fillStyle = '#000';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.globalCompositeOperation = 'source-over';
  } else {
    context.drawImage(props.image, 0, 0);
    if (view.value === 'result') {
      if (props.sourceHasTransparency) {
        if (!nativePixels || !nativeAlpha) {
          const originalPixels = context.getImageData(0, 0, canvas.width, canvas.height);
          nativePixels = originalPixels;
          nativeAlpha = Uint8Array.from({length: canvas.width * canvas.height},
            (_, pixel) => originalPixels.data[pixel * 4 + 3]);
        }
        const maskPixels = mask.getContext('2d', {willReadFrequently: true})?.getImageData(0, 0, mask.width, mask.height);
        if (!maskPixels) return;
        // 与实际人物合成一致：原生软边取min，不能把原alpha重复相乘。
        for (let pixel = 0; pixel < nativeAlpha.length; pixel += 1) {
          nativePixels.data[pixel * 4 + 3] = Math.min(nativeAlpha[pixel], maskPixels.data[pixel * 4 + 3]);
        }
        context.putImageData(nativePixels, 0, 0);
      } else {
        context.globalCompositeOperation = 'destination-in';
        context.drawImage(mask, 0, 0);
        context.globalCompositeOperation = 'source-over';
      }
    }
  }
  if (overlay.width !== mask.width || overlay.height !== mask.height) {
    overlay.width = mask.width;
    overlay.height = mask.height;
  }
  const overlayContext = overlay.getContext('2d');
  if (!overlayContext) return;
  overlayContext.globalCompositeOperation = 'source-over';
  overlayContext.fillStyle = 'rgba(255, 55, 75, .52)';
  overlayContext.fillRect(0, 0, overlay.width, overlay.height);
  overlayContext.globalCompositeOperation = 'destination-out';
  overlayContext.drawImage(mask, 0, 0);
  if (view.value === 'overlay') context.drawImage(overlay, 0, 0);

  if (pointerPosition && mode.value !== 'pan' && view.value !== 'original') {
    const bounds = canvas.getBoundingClientRect();
    const scale = canvas.width / Math.max(1, bounds.width);
    context.beginPath();
    context.arc(pointerPosition.x, pointerPosition.y, radius.value, 0, Math.PI * 2);
    context.strokeStyle = '#fffdf3';
    context.lineWidth = Math.max(1, scale);
    context.stroke();
  }
}

/** 转换鼠标或触控坐标到蒙版像素坐标。
 * @param event 指针事件。
 * @returns 图片内部坐标。
 * 副作用：无。
 */
function imagePoint(event: PointerEvent): { x: number; y: number } | undefined {
  const canvas = preview.value;
  if (!canvas) return undefined;
  const bounds = canvas.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return undefined;
  return {
    x: (event.clientX - bounds.left) / bounds.width * canvas.width,
    y: (event.clientY - bounds.top) / bounds.height * canvas.height,
  };
}

/** 在两次指针位置间采样连续笔画并保存可回滚像素补丁。
 * @param from 笔画起点。
 * @param to 笔画终点。
 * @returns 无返回值。
 * 副作用：修改草稿蒙版并记录前后 ImageData。
 */
function paintSegment(from: { x: number; y: number }, to: { x: number; y: number }): void {
  const mask = draft.value;
  const context = mask?.getContext('2d', {willReadFrequently: true});
  if (!context) return;
  if (mode.value === 'shrink' || mode.value === 'expand') {
    if (edgeBaseline) refineMaskEdge(context, edgeBaseline, from, to, radius.value, feather.value, mode.value);
  } else if (mode.value === 'erase' || mode.value === 'restore') {
    paintMaskSegment(context, from.x, from.y, to.x, to.y, radius.value, feather.value, mode.value);
  }
  const padding = Math.ceil(radius.value + feather.value + 1);
  const bounds = strokeBounds;
  if (bounds) {
    bounds.left = Math.min(bounds.left, from.x - padding, to.x - padding);
    bounds.top = Math.min(bounds.top, from.y - padding, to.y - padding);
    bounds.right = Math.max(bounds.right, from.x + padding, to.x + padding);
    bounds.bottom = Math.max(bounds.bottom, from.y + padding, to.y + padding);
  } else {
    strokeBounds = {
      left: Math.min(from.x, to.x) - padding,
      top: Math.min(from.y, to.y) - padding,
      right: Math.max(from.x, to.x) + padding,
      bottom: Math.max(from.y, to.y) + padding,
    };
  }
}

/** 开始一个可撤销的画笔手势。
 * @param event 指针按下事件。
 * @returns 无返回值。
 * 副作用：捕获指针并编辑草稿蒙版。
 */
function beginStroke(event: PointerEvent): void {
  if (event.button !== 0 && event.button !== 1) return;
  if (mode.value === 'pan' || event.button === 1) {
    event.preventDefault();
    viewport.value?.setPointerCapture(event.pointerId);
    panStart = {x: event.clientX, y: event.clientY, offsetX: panX.value, offsetY: panY.value};
    pointerPosition = undefined;
    renderPreview();
    return;
  }
  if (view.value === 'original') {
    notice.value = '原图用于对照，请切换到抠图结果或蒙版后修整。';
    return;
  }
  const point = imagePoint(event);
  const canvas = preview.value;
  const mask = draft.value;
  if (!point || !canvas || !mask || point.x < 0 || point.y < 0 || point.x >= mask.width || point.y >= mask.height) return;
  event.preventDefault();
  notice.value = '';
  if (mode.value === 'remove-region') {
    const context = mask.getContext('2d', {willReadFrequently: true});
    const patch = context && removeMaskRegion(context, point.x, point.y);
    if (patch) pushPatch(patch);
    else notice.value = '请选择独立小残片；主体或相连区域请用擦除工具修整。';
    renderPreview();
    return;
  }
  viewport.value?.setPointerCapture(event.pointerId);
  isDrawing = true;
  pointerPosition = point;
  strokeBaseline = cloneMask(mask);
  edgeBaseline = mode.value === 'shrink' || mode.value === 'expand'
    ? mask.getContext('2d', {willReadFrequently: true})?.getImageData(0, 0, mask.width, mask.height) : undefined;
  strokeBounds = undefined;
  paintSegment(point, point);
  renderPreview();
}

/** 延续当前画笔手势。
 * @param event 指针移动事件。
 * @returns 无返回值。
 * 副作用：更新草稿蒙版与光标预览。
 */
function continueStroke(event: PointerEvent): void {
  if (panStart) {
    panX.value = panStart.offsetX + event.clientX - panStart.x;
    panY.value = panStart.offsetY + event.clientY - panStart.y;
    return;
  }
  const point = imagePoint(event);
  if (!point) return;
  const previous = pointerPosition;
  pointerPosition = point;
  if (isDrawing && previous) paintSegment(previous, point);
  renderPreview();
}

/** 离开预览画布时清除笔刷位置提示。
 * @returns 无返回值。
 * 副作用：更新预览画布。
 */
function clearPointerPosition(): void {
  if (isDrawing) return;
  pointerPosition = undefined;
  renderPreview();
}

/** 完成一次手势并保留最近20步历史。
 * @returns 无返回值。
 * 副作用：更新撤销/重做栈。
 */
function endStroke(): void {
  panStart = undefined;
  if (!isDrawing) return;
  isDrawing = false;
  const baseline = strokeBaseline;
  const bounds = strokeBounds;
  const mask = draft.value;
  strokeBaseline = undefined;
  strokeBounds = undefined;
  edgeBaseline = undefined;
  const beforeContext = baseline?.getContext('2d', {willReadFrequently: true});
  const afterContext = mask?.getContext('2d', {willReadFrequently: true});
  if (baseline && mask && beforeContext && afterContext && bounds) {
    const x = Math.max(0, Math.floor(bounds.left));
    const y = Math.max(0, Math.floor(bounds.top));
    const right = Math.min(mask.width, Math.ceil(bounds.right));
    const bottom = Math.min(mask.height, Math.ceil(bounds.bottom));
    const width = right - x;
    const height = bottom - y;
    if (width <= 0 || height <= 0) return;
    const patch: MaskPatch = {
      x,
      y,
      before: beforeContext.getImageData(x, y, width, height),
      after: afterContext.getImageData(x, y, width, height),
    };
    pushPatch(patch);
  }
}

/** 记录一次实际改变像素的操作。
 * @param patch 修改前后局部像素。
 * @returns 无返回值。
 * 副作用：维护最近20步历史，清空重做栈。
 */
function pushPatch(patch: MaskPatch): void {
  if (!patch.before.data.some((value, index) => value !== patch.after.data[index])) return;
  undoStack.push(patch);
  if (undoStack.length > 20) undoStack.shift();
  redoStack.length = 0;
  updateHistoryState();
}

/** 同步撤销和重做按钮状态。
 * @returns 无返回值。
 * 副作用：更新本地按钮状态。
 */
function updateHistoryState(): void {
  canUndo.value = undoStack.length > 0;
  canRedo.value = redoStack.length > 0;
}

/** 撤销最近一次完整拖动手势。
 * @returns 无返回值。
 * 副作用：恢复该手势涉及的 ImageData 区域。
 */
function undo(): void {
  endStroke();
  const patch = undoStack.pop();
  const context = draft.value?.getContext('2d', {willReadFrequently: true});
  if (!patch || !context) return;
  restoreMaskPatch(context, patch, 'before');
  redoStack.push(patch);
  updateHistoryState();
  renderPreview();
}

/** 重做最近撤销的完整拖动手势。
 * @returns 无返回值。
 * 副作用：恢复该手势保存的 ImageData 区域。
 */
function redo(): void {
  endStroke();
  const patch = redoStack.pop();
  const context = draft.value?.getContext('2d', {willReadFrequently: true});
  if (!patch || !context) return;
  restoreMaskPatch(context, patch, 'after');
  undoStack.push(patch);
  updateHistoryState();
  renderPreview();
}

/** 处理弹窗内撤销、重做、退出与焦点循环。
 * @param event 键盘事件。
 * @returns 无返回值。
 * 副作用：阻止浏览器默认撤销并更新蒙版历史。
 */
function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    event.preventDefault();
    emit('close');
    return;
  }
  if (event.key === 'Tab' && modal.value) {
    const controls = Array.from(modal.value.querySelectorAll<HTMLElement>('button:not(:disabled), input, select'));
    const first = controls[0], last = controls[controls.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  }
  if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'z') return;
  event.preventDefault();
  if (event.shiftKey) redo();
  else undo();
}

/** 仅把编辑草稿交给父组件合成人物层。
 * @returns 无返回值。
 * 副作用：触发父级 apply 事件。
 */
function apply(): void {
  endStroke();
  if (draft.value) emit('apply', draft.value);
}

watch(() => props.image, () => {
  nativePixels = undefined;
  nativeAlpha = undefined;
  renderPreview();
});
watch(() => props.mask, mask => {
  draft.value = cloneMask(mask);
  undoStack.length = 0;
  redoStack.length = 0;
  updateHistoryState();
  renderPreview();
}, {immediate: true});
watch([radius, feather, view, mode], () => {
  endStroke();
  pointerPosition = undefined;
  renderPreview();
});
onMounted(() => {
  previousFocus = document.activeElement;
  window.addEventListener('keydown', onKeydown);
  resizeObserver = new ResizeObserver(fitPreview);
  if (viewport.value) resizeObserver.observe(viewport.value);
  fitPreview();
  modal.value?.querySelector<HTMLButtonElement>('.brush-close')?.focus();
  renderPreview();
});
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown);
  resizeObserver?.disconnect();
  if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
});
</script>

<template>
  <div class="brush-backdrop"
       role="presentation"
       @click.self="emit('close')">
    <section ref="modal"
             class="brush-modal"
             role="dialog"
             aria-modal="true"
             aria-labelledby="brush-title">
      <header class="brush-header">
        <div>
          <p class="eyebrow">手动修图</p>
          <h2 id="brush-title">修整抠图</h2>
        </div>
        <button type="button"
                class="brush-close"
                aria-label="关闭画笔"
                @click="emit('close')">×
        </button>
      </header>

      <div class="brush-tools">
        <div class="brush-mode"
             role="group"
             aria-label="画笔工具">
          <button type="button"
                  :aria-pressed="mode === 'erase'"
                  @click="mode = 'erase'">擦除
          </button>
          <button type="button"
                  :aria-pressed="mode === 'restore'"
                  @click="mode = 'restore'">恢复
          </button>
          <button type="button"
                  :aria-pressed="mode === 'shrink'"
                  @click="mode = 'shrink'">局部收边
          </button>
          <button type="button"
                  :aria-pressed="mode === 'expand'"
                  @click="mode = 'expand'">局部补边
          </button>
          <button type="button"
                  :aria-pressed="mode === 'remove-region'"
                  @click="mode = 'remove-region'">点选残片
          </button>
          <button type="button"
                  :aria-pressed="mode === 'pan'"
                  @click="mode = 'pan'">拖动画面
          </button>
        </div>
        <button type="button"
                :disabled="!canUndo"
                @click="undo">撤销
        </button>
        <button type="button"
                :disabled="!canRedo"
                @click="redo">重做
        </button>
      </div>

      <div class="brush-view-tools">
        <label>查看
          <select v-model="view"
                  aria-label="查看模式">
            <option value="result">抠图结果</option>
            <option value="overlay">红色叠加</option>
            <option value="mask">黑白蒙版</option>
            <option value="original">原图对照</option>
          </select>
        </label>
        <label>背景
          <select v-model="background"
                  aria-label="对照背景">
            <option value="checker">棋盘格</option>
            <option value="black">黑色</option>
            <option value="white">白色</option>
          </select>
        </label>
        <div class="brush-zoom"
             role="group"
             aria-label="画面缩放">
          <button type="button"
                  aria-label="缩小画面"
                  :disabled="zoom <= 1"
                  @click="setZoom(zoom / 1.5)">−
          </button>
          <output aria-label="缩放倍数">{{ Math.round(zoom * 100) }}%</output>
          <button type="button"
                  aria-label="放大画面"
                  :disabled="zoom >= 8"
                  @click="setZoom(zoom * 1.5)">＋
          </button>
          <button type="button"
                  @click="setZoom(1)">适应画面
          </button>
        </div>
      </div>

      <div ref="viewport"
           class="brush-preview-wrap"
           :class="['background-' + background, {'is-panning': mode === 'pan'}]"
           @wheel.prevent="wheelZoom"
           @pointerdown="beginStroke"
           @pointermove="continueStroke"
           @pointerup="endStroke"
           @pointercancel="endStroke"
           @lostpointercapture="endStroke"
           @pointerleave="clearPointerPosition">
        <canvas
          ref="preview"
          class="brush-preview"
          :style="canvasStyle"
          aria-label="人物蒙版画布，可缩放、拖动和局部修整"
        ></canvas>
      </div>

      <div class="brush-sliders">
        <label>
          <span>半径 {{ radius }} px</span>
          <input v-model.number="radius"
                 type="range"
                 min="1"
                 max="120"
                 step="1">
        </label>
        <label>
          <span>羽化 {{ feather }} px</span>
          <input v-model.number="feather"
                 type="range"
                 min="0"
                 max="8"
                 step="1">
        </label>
      </div>

      <footer class="brush-actions">
        <span aria-live="polite">{{ notice || '滚轮缩放 · 拖动工具平移 · 收边/补边每笔1像素 · Ctrl+Z 撤销' }}</span>
        <button type="button"
                class="brush-apply"
                @click="apply">应用
        </button>
      </footer>
    </section>
  </div>
</template>

<style scoped>
.brush-backdrop {
  position: fixed;
  z-index: 20;
  inset: 0;
  display: grid;
  place-items: center;
  height: 100dvh;
  min-height: 0;
  overflow: hidden;
  padding: 16px;
  background: rgb(17 42 51 / 42%);
  backdrop-filter: blur(8px);
}

.brush-modal {
  display: flex;
  width: min(1080px, 100%);
  max-height: 100%;
  min-height: 0;
  flex-direction: column;
  overflow: auto;
  overscroll-behavior: contain;
  gap: 14px;
  padding: 24px;
  border: 1px solid var(--ui-line);
  border-radius: 24px;
  background: var(--ui-surface);
  color: var(--ui-text);
  box-shadow: 0 20px 70px rgb(17 42 51 / 16%);
}

.brush-modal > * {
  flex-shrink: 0;
}

.brush-header, .brush-tools, .brush-actions, .brush-view-tools {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.brush-tools, .brush-view-tools, .brush-mode {
  flex-wrap: wrap;
}

.brush-view-tools {
  justify-content: flex-start;
  font-size: 13px;
  color: var(--ui-muted);
}

.brush-view-tools label, .brush-zoom {
  display: flex;
  align-items: center;
  gap: 8px;
}

.brush-view-tools select {
  max-width: 130px;
  min-height: 36px;
  padding: 7px 10px;
  border: 1px solid var(--ui-line);
  border-radius: 8px;
  background: var(--ui-paper);
  color: var(--ui-text);
}

.brush-zoom {
  margin-left: auto;
}

.brush-zoom output {
  min-width: 50px;
  color: var(--ui-text);
  font-family: Consolas, monospace;
  font-size: 13px;
  text-align: center;
}

.brush-header {
  padding-bottom: 14px;
  border-bottom: 1px solid var(--ui-line);
}

.brush-header h2 {
  margin: 6px 0 0;
  color: var(--ui-text);
  font-size: 25px;
  font-weight: 400;
  line-height: 1.4;
}

.eyebrow {
  margin: 0;
  color: var(--ui-accent);
  font-family: Consolas, monospace;
  font-size: 11px;
  letter-spacing: .15em;
}

.brush-modal button {
  min-height: 36px;
  padding: 6px 12px;
  border: 1px solid var(--ui-line);
  border-radius: 999px;
  background: var(--ui-paper);
  color: var(--ui-text);
  font-size: 13px;
  cursor: pointer;
  transition: border-color 180ms ease, background-color 180ms ease, color 180ms ease;
}

.brush-modal button:hover:not(:disabled) {
  border-color: var(--ui-accent);
  color: var(--ui-accent);
}

.brush-modal :is(button, select, input):focus-visible {
  outline: 2px solid var(--ui-accent);
  outline-offset: 3px;
}

.brush-modal button:disabled {
  opacity: .4;
  cursor: default;
}

.brush-close {
  width: 36px;
  padding: 0 !important;
  font-size: 24px;
}

.brush-mode {
  display: flex;
  gap: 6px;
  margin-right: auto;
}

.brush-mode button[aria-pressed='true'], .brush-mode button[aria-pressed='true']:hover {
  border-color: var(--ui-accent);
  background: var(--ui-accent);
  color: #fff;
}

.brush-preview-wrap {
  position: relative;
  min-height: 180px;
  height: clamp(220px, 48vh, 540px);
  overflow: hidden;
  touch-action: none;
  border-radius: 14px;
  background-color: #171b24;
  background-image: linear-gradient(45deg, #232833 25%, transparent 25%), linear-gradient(-45deg, #232833 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #232833 75%), linear-gradient(-45deg, transparent 75%, #232833 75%);
  background-position: 0 0, 0 12px, 12px -12px, -12px 0;
  background-size: 24px 24px;
}

.brush-preview-wrap.background-black {
  background: #000;
}

.brush-preview-wrap.background-white {
  background: #fff;
}

.brush-preview-wrap.is-panning, .is-panning .brush-preview {
  cursor: grab;
}

.brush-preview {
  position: absolute;
  left: 50%;
  top: 50%;
  display: block;
  touch-action: none;
  cursor: crosshair;
}

.brush-sliders {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
}

.brush-sliders label {
  display: grid;
  gap: 7px;
  color: var(--ui-muted);
  font-size: 13px;
}

.brush-sliders input {
  width: 100%;
  accent-color: var(--ui-accent);
}

.brush-actions {
  padding-top: 12px;
  border-top: 1px solid var(--ui-line);
  color: var(--ui-muted);
  font-size: 12px;
  line-height: 1.7;
}

.brush-apply {
  min-width: 100px;
  border-color: var(--ui-accent) !important;
  background: var(--ui-accent) !important;
  color: #fff !important;
}

@media (max-width: 600px) {
  .brush-backdrop {
    padding: max(12px, env(safe-area-inset-top)) 12px max(12px, env(safe-area-inset-bottom));
  }

  .brush-modal {
    padding: 14px;
    border-radius: 18px;
  }

  .brush-header h2 {
    font-size: 21px;
  }

  .brush-view-tools {
    gap: 10px;
  }

  .brush-zoom {
    flex-wrap: wrap;
  }

  .brush-preview-wrap {
    height: 32vh;
  }

  .brush-zoom {
    margin-left: 0;
  }

  .brush-sliders {
    grid-template-columns: 1fr;
    gap: 10px;
  }

  .brush-actions span {
    max-width: 58%;
  }
}
</style>
