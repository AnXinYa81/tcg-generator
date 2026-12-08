<script setup
        lang="ts">
/** 管理画布挂载、响应尺寸、静态更新和动画生命周期，不包含绘制逻辑。 */
import {onBeforeUnmount, onMounted, nextTick, ref, watch} from 'vue';
import {CANVAS, ORIGIN, STAGE, TILT, WIN} from '../geo';
import {exportCard, exportFilename, type ExportOptions} from '../export/export-card';
import {useTilt} from '../composables/useTilt';
import type {CardState} from '../types';
import {
  createRenderEngine,
  loadSampleAssets,
  rebuildBase,
  rebuildBackground,
  rebuildSubject,
  renderFxFrame,
  type RenderEngine
} from '../render/compose';

const props = defineProps<{ state: CardState }>();
const emit = defineEmits<{
  ready: [source: HTMLCanvasElement];
  error: [message: string];
  upload: [file: File];
}>();
const wrapper = ref<HTMLDivElement | null>(null);
const tiltContainer = ref<HTMLDivElement | null>(null);
const backgroundLayer = ref<HTMLDivElement | null>(null);
const backgroundCanvas = ref<HTMLCanvasElement | null>(null);
const cardCanvas = ref<HTMLCanvasElement | null>(null);
const subjectCanvas = ref<HTMLCanvasElement | null>(null);
const structureCanvas = ref<HTMLCanvasElement | null>(null);
const stageScale = ref(1);
const ready = ref(false);
const dragging = ref(false);
let engine: RenderEngine | undefined;
let observer: ResizeObserver | undefined;
let disposed = false;
const tilt = useTilt({
  element: wrapper,
  container: tiltContainer,
  background: backgroundLayer,
  subject: subjectCanvas,
  structure: structureCanvas,
  draw: (x, y, time) => {
    if (engine) renderFxFrame(engine, props.state, x, y, time);
  },
});
const {reducedMotion, mobile, orientationState, requestOrientation} = tilt;

/** 根据舞台容器宽度换算显示比例。
 * @returns 无返回值。
 * 副作用：更新视觉缩放，不改变 backing store。
 */
function resize(): void {
  if (wrapper.value) stageScale.value = wrapper.value.clientWidth / CANVAS.w;
}

/** 把拖到预览舞台上的第一张文件交给上传流程。
 * @param event 拖放事件。
 * @returns 无返回值。
 * 副作用：发送本地 File，不读取远端资源。
 */
function dropUpload(event: DragEvent): void {
  const file = event.dataTransfer?.files[0];
  if (file) emit('upload', file);
}

/** 下载固定居中特效的卡面、结构框与置顶人物PNG。
 * @param options 尺寸和水印选项。
 * @returns 导出完成后的空值。
 * 副作用：触发浏览器文件下载，延后释放 Blob URL。
 */
async function download(options: ExportOptions = {}): Promise<void> {
  await nextTick();
  if (!ready.value || !engine) return;
  try {
    const filename = exportFilename(props.state.text);
    const blob = await exportCard(engine, props.state, options);
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), STAGE.urlLifetime);
  } catch (error: unknown) {
    emit('error', error instanceof Error ? error.message : '导出失败');
  }
}

watch([() => JSON.stringify(props.state.text), () => props.state.style.theme, () => props.state.style.hue], () => {
  if (engine) rebuildBase(engine, props.state);
});
watch([() => props.state.scene.kind, () => props.state.scene.presetId, () => props.state.scene.image,
  () => props.state.style.sceneBlur], () => {
  if (engine) rebuildBackground(engine, props.state);
});
watch([() => props.state.source.subject, () => props.state.fit.scale, () => props.state.fit.dx, () => props.state.fit.dy, () => props.state.fit.breakout, () => props.state.style.goldThick, () => props.state.style.emboss], () => {
  if (engine) rebuildSubject(engine, props.state);
});
watch(() => props.state, () => {
  if (engine) tilt.invalidate();
}, {deep: true});

/** 浏览器恢复2D上下文后重建缓存及缩放状态，避免继续显示空白画布。
 * @returns 无返回值。
 * 副作用：重新初始化四张显示画布与离屏缓存，不修改卡片参数。
 */
function restoreStage(): void {
  if (disposed || !backgroundCanvas.value || !cardCanvas.value || !structureCanvas.value || !subjectCanvas.value) return;
  engine = createRenderEngine({
    backgroundCanvas: backgroundCanvas.value,
    cardCanvas: cardCanvas.value,
    subjectCanvas: subjectCanvas.value,
    structureCanvas: structureCanvas.value,
  });
  rebuildBackground(engine, props.state);
  rebuildBase(engine, props.state);
  rebuildSubject(engine, props.state);
  ready.value = true;
  tilt.invalidate();
}

onMounted(async () => {
  observer = new ResizeObserver(resize);
  if (wrapper.value) observer.observe(wrapper.value);
  try {
    const assets = await loadSampleAssets();
    if (disposed || !backgroundCanvas.value || !cardCanvas.value || !structureCanvas.value || !subjectCanvas.value) return;
    emit('ready', assets.subject);
    await nextTick();
    restoreStage();
  } catch (error: unknown) {
    emit('error', error instanceof Error ? error.message : '本地素材加载失败');
  }
});

onBeforeUnmount(() => {
  disposed = true;
  observer?.disconnect();
});

defineExpose({
  download,
  /** 清空统计以测量新的固定时间窗口。
   * @returns 无返回值。
   * 副作用：仅重置诊断计数，不修改卡面。
   */
  resetMetrics: tilt.resetMetrics,
  /** 返回无需每帧更新 Vue 的诊断数据。
   * @returns 绘制统计。
   * 副作用：无。
   */
  diagnostics: () => ({
    ...tilt.diagnostics(),
    baseBuilds: engine?.baseBuilds,
    backgroundBuilds: engine?.backgroundBuilds,
    shadowBuilds: engine?.shadowBuilds,
    subjectBuilds: engine?.subjectBuilds,
    structureBuilds: engine?.structureBuilds,
  }),
});
</script>

<template>
  <div
    class="stage-preview"
    :style="{'--canvas-width': CANVAS.w + 'px', '--canvas-height': CANVAS.h + 'px', '--canvas-ratio': CANVAS.w / CANVAS.h, '--stage-reserved': STAGE.reservedHeight + 'px', '--stage-mobile-max': STAGE.mobileMaxWidth + 'px', '--tilt-perspective': TILT.perspective + 'px', '--background-scale': TILT.backgroundScale, '--window-center-x': (ORIGIN.x + WIN.x + WIN.w / 2) + 'px', '--window-center-y': (ORIGIN.y + WIN.y + WIN.h / 2) + 'px'}"
  >
    <div
      ref="wrapper"
      class="card-stage"
      :class="{'is-dragover': dragging}"
      role="img"
      :aria-label="state.text.rarity + ' ' + state.text.name + ' 收藏卡预览'"
      :aria-busy="!ready"
      @dragenter.prevent="dragging = true"
      @dragover.prevent="dragging = true"
      @dragleave.prevent="dragging = false"
      @drop.prevent="dragging = false; dropUpload($event)"
    >
      <div
        ref="tiltContainer"
        class="card-tilt"
      >
        <div
          class="canvas-stack"
          :style="{transform: 'scale(' + stageScale + ')'}"
        >
          <div
            ref="backgroundLayer"
            class="background-layer"
            data-depth="background"
          >
            <canvas
              ref="backgroundCanvas"
              class="stage-canvas"
              data-layer="background"
              aria-hidden="true"
              @contextrestored="restoreStage"
            ></canvas>
          </div>
          <canvas
            ref="cardCanvas"
            class="stage-canvas"
            data-layer="card"
            aria-hidden="true"
            @contextrestored="restoreStage"
          ></canvas>
          <canvas
            ref="structureCanvas"
            class="stage-canvas"
            data-layer="structure"
            aria-hidden="true"
            @contextrestored="restoreStage"
          ></canvas>
          <canvas
            ref="subjectCanvas"
            class="stage-canvas"
            data-layer="subject"
            aria-hidden="true"
            @contextrestored="restoreStage"
          ></canvas>
        </div>
      </div>
      <span v-if="!ready"
            class="stage-loading">正在读取本地素材…</span>
    </div>
    <div v-if="mobile && !reducedMotion"
         class="stage-interaction">
      <button
        v-if="orientationState !== 'active'"
        type="button"
        class="orientation-button"
        :disabled="orientationState === 'requesting'"
        @click="requestOrientation"
      >{{ orientationState === 'requesting' ? '正在连接设备方向…' : '开启重力感应' }}
      </button>
      <span role="status"
            aria-live="polite">{{
          orientationState === 'active' ? '重力感应已开启 · 转动手机探索光泽' : orientationState === 'unavailable' ? '设备方向不可用 · 可直接拖动卡片' : '可拖动卡片，或开启重力感应'
        }}</span>
    </div>
  </div>
</template>
