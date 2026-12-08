<script setup
        lang="ts">
/** 提供收藏卡预览、上传抠图、姿态调节与 PNG 导出入口。 */
import {computed, defineAsyncComponent, markRaw, nextTick, onBeforeUnmount, onMounted, ref, watch} from 'vue';
import CardStage from '../components/CardStage.vue';
import ControlPanel from '../components/ControlPanel.vue';
import BackgroundPanel from '../components/BackgroundPanel.vue';
import {useScene} from '../composables/use-scene';
import {THEME_PRESETS} from '../theme/presets';
import {captureParameters, createParameterPersistence, restoreParameters} from '../stores/persist';
import UploadZone from '../components/UploadZone.vue';
import {cancelAutoMask, createAutoMask, disposeAutoMask, type CutoutTier} from '../cutout/auto';
import {decodeImageFile} from '../cutout/image-decode';
import {createSolidMask} from '../cutout/mask-brush';
import {
  composeSubject,
  createInitialMask,
  createMaskFromBlob,
  validateImageFile
} from '../cutout/subject';
import type {ExportOptions} from '../export/export-card';
import {createShareLink, decodeShareHash} from '../share/encode';
import {SUBJECT} from '../geo';
import {useCardStore} from '../stores/card';

const BrushModal = defineAsyncComponent(() => import('../components/BrushModal.vue'));

const store = useCardStore();
const scene = useScene();
const {mode: sceneMode, notice: sceneNotice, busy: sceneBusy, presetId: scenePresetId} = scene;
const stage = ref<InstanceType<typeof CardStage> | null>(null);
const message = ref('');
const shareUrl = ref('');
const exporting = ref(false);
const decoding = ref(false);
let sampleSource: HTMLCanvasElement | undefined;
const uploadStatus = ref<'idle' | 'loading' | 'inference' | 'complete' | 'error'>('idle');
const uploadProgress = ref(0);
const uploadStatusText = ref('');
const brushOpen = ref(false);
const sourceHasTransparency = ref(false);
const brushImage = computed(() => store.card.source.image);
const brushMask = computed(() => store.card.source.mask);
let uploadVersion = 0;
let toastTimer = 0;
let activeImageHash = '';

/** 显示短暂的本地操作提示。
 * @param text 提示文案。
 * @returns 无返回值。
 * 副作用：更新状态提示并安排定时清除。
 */
function showToast(text: string): void {
  message.value = text;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    message.value = '';
  }, 5000);
}

/** 接收四种入口传来的图片并执行验证、解码和透明蒙版处理。
 * @param file 用户选择、拖入或粘贴的本地文件。
 * @returns 当前图片处理完成后的空值。
 * 副作用：可能启动本地模型并替换 Pinia 中的人物素材。
 */
async function processUpload(file: File): Promise<void> {
  const validationError = validateImageFile(file);
  if (validationError) {
    uploadStatus.value = 'error';
    uploadStatusText.value = validationError;
    showToast(validationError);
    return;
  }

  const version = ++uploadVersion;
  cancelAutoMask();
  decoding.value = true;

  brushOpen.value = false;
  uploadStatus.value = 'loading';
  uploadProgress.value = 0;
  uploadStatusText.value = '读取图片';
  let bitmap: ImageBitmap | undefined;

  try {
    const decoded = await decodeImageFile(file);
    bitmap = decoded.bitmap;
    if (version !== uploadVersion) {
      bitmap.close();
      return;
    }
    activeImageHash = decoded.hash;

    const initial = createInitialMask(bitmap);
    sourceHasTransparency.value = initial.hasTransparency;
    const mask = initial.hasTransparency
      ? initial.mask
      : createSolidMask(bitmap.width, bitmap.height);
    const subject = composeSubject(bitmap, mask, initial.hasTransparency);
    const uploadedBitmap = bitmap;
    const previousBitmap = store.card.source.image;
    store.setCard({
      ...store.card,
      fit: {scale: SUBJECT.defaultScale, dx: 0, dy: 0, breakout: 0},
      source: {
        kind: 'upload',
        image: markRaw(bitmap),
        mask: markRaw(mask),
        maskReady: initial.hasTransparency,
        subject: markRaw(subject),
      },
    });
    bitmap = undefined;
    await nextTick();
    if (previousBitmap && previousBitmap !== uploadedBitmap) previousBitmap.close();
    if (version !== uploadVersion) return;
    if (initial.hasTransparency) {
      uploadStatus.value = 'complete';
      uploadProgress.value = 100;
      uploadStatusText.value = '检测到透明通道，已直接使用原图透明蒙版';
    } else {
      uploadStatus.value = 'loading';
      uploadProgress.value = 0;
      uploadStatusText.value = '卡面已生成，正在抠图';
      void runCutout(uploadedBitmap, activeImageHash, version, 'quick');
    }
  } catch (error: unknown) {
    bitmap?.close();
    if (version !== uploadVersion) return;
    uploadStatus.value = 'error';
    uploadStatusText.value = '图片读取失败';
    showToast(error instanceof Error ? error.message : '图片读取失败');
  } finally {
    if (version === uploadVersion) decoding.value = false;
  }
}

/** 在后台抠图并替换当前人物蒙版，保留用户正在编辑的卡面参数。
 * @param image 当前上传的人物位图。
 * @param imageHash 解码Worker计算的降采样像素SHA-256。
 * @param version 上传任务版本。
 * @param tier 快抠或精抠档位。
 * @returns 推理完成后的空值。
 * 副作用：Worker完成后更新人物画布；失败或超时时保留原图人物。
 */
async function runCutout(image: ImageBitmap, imageHash: string, version: number, tier: CutoutTier): Promise<void> {
  try {
    const modelMask = await createAutoMask(image, imageHash, progress => {
      if (version !== uploadVersion) return;
      uploadStatus.value = progress.stage;
      uploadProgress.value = progress.percent;
      uploadStatusText.value = progress.detail;
    }, tier);
    if (version !== uploadVersion || store.card.source.image !== image) return;

    const mask = await createMaskFromBlob(modelMask, image.width, image.height);
    if (version !== uploadVersion || store.card.source.image !== image) return;
    const subject = composeSubject(image, mask, sourceHasTransparency.value);
    store.setCard({
      ...store.card,
      source: {...store.card.source, mask: markRaw(mask), maskReady: true, subject: markRaw(subject)},
    });
    uploadProgress.value = 100;
    uploadStatus.value = 'complete';
    uploadStatusText.value = tier === 'quick' ? '快抠完成，可重新精抠' : '精抠完成';
    showToast(tier === 'quick' ? '人物已抠出' : '精抠已完成');
  } catch (error: unknown) {
    if (version !== uploadVersion) return;
    uploadStatus.value = 'error';
    uploadStatusText.value = '已保留未抠图版本，可点击重新精抠';
    showToast(error instanceof Error ? error.message : '抠图失败，已保留未抠图版本');
  }
}

/** 以1024像素精抠替换人物蒙版，保留当前构图参数。
 * @returns 精抠完成后的空值。
 * 副作用：启动本地Worker并替换人物蒙版和置顶人物层。
 */
async function refineCutout(): Promise<void> {
  const image = store.card.source.image;
  if (!image || store.card.source.kind !== 'upload') return;
  cancelAutoMask();
  const version = ++uploadVersion;
  uploadStatus.value = 'loading';
  uploadProgress.value = 0;
  uploadStatusText.value = '重新抠图中';
  void runCutout(image, activeImageHash, version, 'precise');
}

/** 暂停未完成的推理再打开画笔，防止后台结果覆盖用户草稿。
 * @returns 无返回值。
 * 副作用：取消图片任务并打开蒙版弹窗。
 */
function openBrush(): void {
  if (uploadStatus.value === 'loading' || uploadStatus.value === 'inference') {
    uploadVersion += 1;
    cancelAutoMask();
    uploadStatus.value = 'complete';
    uploadStatusText.value = '自动抠图已暂停，可手动修整';
  }
  brushOpen.value = true;
}

/** 应用画笔草稿并重新合成人物透明画布。
 * @param mask 用户确认的蒙版草稿。
 * @returns 无返回值。
 * 副作用：替换蒙版及人物层；取消操作不会触碰原蒙版。
 */
function applyBrush(mask: HTMLCanvasElement): void {
  const image = store.card.source.image;
  if (!image) return;
  const subject = composeSubject(image, mask, sourceHasTransparency.value);
  store.setCard({
    ...store.card,
    source: {...store.card.source, mask: markRaw(mask), maskReady: true, subject: markRaw(subject)},
  });
  brushOpen.value = false;
}

onMounted(() => {
  window.addEventListener('hashchange', restoreShare);
});
onBeforeUnmount(() => {
  uploadVersion += 1;
  disposeAutoMask();
  store.card.source.image?.close();
  store.card.source = {kind: 'none'};
  store.card.scene = {kind: 'preset', presetId: 'starry'};
  stopPersistWatch();
  persistence.dispose();
  window.removeEventListener('hashchange', restoreShare);
  window.clearTimeout(toastTimer);
});

/** 将带透明通道的本地人物设为预览素材。
 * @param source 本地人物画布。
 * @returns 无返回值。
 * 副作用：更新 Pinia 状态，不发送图片。
 */
function sampleReady(source: HTMLCanvasElement): void {
  sampleSource = markRaw(source);
  if (store.card.source.kind !== 'upload') {
    store.setCard({...store.card, source: {kind: 'sample', subject: markRaw(source)}});
  }
}

/** 请求子组件下载 PNG。
 * @param options 导出规格与水印选项。
 * @returns 无返回值。
 * 副作用：触发浏览器下载。
 */
async function download(options: ExportOptions): Promise<void> {
  if (exporting.value) return;
  exporting.value = true;
  try {
    await stage.value?.download(options);
  } finally {
    exporting.value = false;
  }
}

/** 生成仅含参数的链接，复制失败时保留可手动选择的文本。
 * @returns 复制尝试完成后的空值。
 * 副作用：写剪贴板及界面链接，不上传或改变当前hash。
 */
async function share(): Promise<void> {
  try {
    const result = createShareLink(store.card);
    shareUrl.value = result.url;
    const summary = result.reduced ? '链接已精简为必要文案、稀有度与主题，其他参数使用默认值。' : '';
    try {
      await navigator.clipboard.writeText(result.url);
      showToast(summary + '分享链接已复制；图片不包含在链接中');
    } catch {
      showToast(summary + '自动复制不可用，请在下方选择并复制链接');
    }
  } catch (error: unknown) {
    showToast(error instanceof Error ? error.message : '无法生成分享链接');
  }
}

/** 将分享参数应用到内置人物，防止旧上传或后台推理覆盖分享预览。
 * @returns 是否识别并恢复了分享hash。
 * 副作用：取消本地任务、初始化参数、恢复示例素材并提示替换。
 */
function restoreShare(): boolean {
  try {
    const decoded = decodeShareHash(location.hash);
    if (!decoded) return false;
    uploadVersion += 1;
    cancelAutoMask();
    brushOpen.value = false;
    uploadStatus.value = 'idle';
    uploadStatusText.value = '';
    const previousImage = store.card.source.image;
    store.initialize(decoded.parameters);
    store.setCard({...store.card, source: sampleSource ? {kind: 'sample', subject: sampleSource} : {kind: 'none'}});
    scene.resetScene();
    void nextTick(() => previousImage?.close());
    showToast((decoded.reduced ? '已载入精简分享，其他参数使用默认值。' : '') + '已载入分享参数，人物为内置示例，请替换为自己的图片');
    return true;
  } catch (error: unknown) {
    showToast(error instanceof Error ? error.message : '分享链接无效');
    return false;
  }
}

// 恢复先于CardStage挂载；示例图片ready不会覆盖已经恢复的参数。
if (!restoreShare()) store.initialize(restoreParameters(showToast));
const persistence = createParameterPersistence(showToast);
const stopPersistWatch = watch(
  () => JSON.stringify(captureParameters(store.card)),
  () => persistence.schedule(captureParameters(store.card)),
);
</script>

<template>
  <main class="workspace">
    <header class="studio-masthead">
      <div class="studio-wordmark"
           aria-label="星藏收藏卡工坊">
        <span>星藏<span class="studio-wordmark-caption">收藏卡工坊</span></span>
      </div>
      <div class="studio-nav"
           aria-label="创作流程">
        <span class="studio-nav-current">卡片创作</span>
        <span>图片 · 卡面 · 导出</span>
      </div>
      <span class="studio-local"><span aria-hidden="true"></span>图片仅在本机处理</span>
    </header>
    <section class="studio-intro"
             aria-labelledby="studio-title">
      <div>
        <p class="studio-kicker"><span aria-hidden="true">●</span> 自定义收藏卡</p>
        <h1 id="studio-title"
            aria-label="做一张自己的收藏卡。">
          <span class="intro-word"
                aria-hidden="true"><span v-for="(letter, index) in '做一张'"
                                         :key="index"
                                         class="intro-letter"
                                         :style="{'--letter-index': index}">{{ letter }}</span></span>
          <span class="intro-word intro-word-accent"
                aria-hidden="true"><span v-for="(letter, index) in '自己的收藏卡。'"
                                         :key="index"
                                         class="intro-letter"
                                         :style="{'--letter-index': index + 3}">{{ letter }}</span></span>
        </h1>
      </div>
      <p class="studio-intro-copy">上传人物图片，选好卡面样式。<br>写上名字，就可以下载。</p>
    </section>
    <ControlPanel :message="message"
                  :share-url="shareUrl"
                  :exporting="exporting"
                  @share="share"
                  @toast="showToast"
                  @download="download">
      <template #upload>
        <UploadZone
          :status="uploadStatus"
          :progress="uploadProgress"
          :status-text="uploadStatusText"
          @file="processUpload"
        />
      </template>
      <template #cutout>
        <div class="cutout-actions">
          <button type="button"
                  :disabled="decoding || !brushImage"
                  @click="openBrush">手动修图
          </button>
          <button type="button"
                  :disabled="decoding || !brushImage"
                  @click="refineCutout">重新精抠
          </button>
        </div>
      </template>
      <template #scene>
        <BackgroundPanel
          :mode="sceneMode"
          :preset-id="scenePresetId"
          :notice="sceneNotice"
          :busy="sceneBusy"
          @mode="scene.chooseMode"
          @preset="scene.choosePreset"
          @file="scene.uploadBackground"
        />
      </template>
    </ControlPanel>
    <section class="stage-area"
             aria-label="卡片预览舞台">
      <header class="stage-heading">
        <div>
          <span class="eyebrow"><span class="preview-dot"
                                      aria-hidden="true"></span> 收藏卡预览</span>
          <h2>{{ THEME_PRESETS[store.card.style.theme].name }}</h2>
        </div>
        <span class="stage-badge">{{ store.card.text.rarity }} · {{ store.card.text.no }}</span>
      </header>
      <div class="stage-scroll">
        <CardStage
          ref="stage"
          :state="store.card"
          @ready="sampleReady"
          @upload="processUpload"
          @error="showToast"
        />
      </div>
      <footer class="stage-footer"><span>移动指针，看看光泽变化</span><span>支持透明 PNG</span></footer>
    </section>
    <footer class="studio-footer"><span>星藏 · 收藏卡工坊</span><span>图片不上传服务器</span></footer>
    <BrushModal
      v-if="brushOpen && brushImage && brushMask"
      :image="brushImage"
      :mask="brushMask"
      :source-has-transparency="sourceHasTransparency"
      @close="brushOpen = false"
      @apply="applyBrush"
    />
  </main>
</template>

<style scoped>
.cutout-actions {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  margin-top: 12px;
}

.cutout-actions button {
  min-height: 40px;
  padding: 8px;
  border: 1px solid var(--ui-line);
  border-radius: 20px;
  background: var(--ui-paper);
  color: var(--ui-text);
  font-size: 13px;
  cursor: pointer;
  transition: border-color .2s, color .2s, background .2s;
}

.cutout-actions button:hover:not(:disabled) {
  border-color: var(--ui-accent);
  background: #e8efff;
  color: var(--ui-accent);
}

.cutout-actions button:disabled {
  opacity: .4;
  cursor: default;
}

.cutout-actions button:focus-visible {
  outline: 2px solid var(--ui-focus);
  outline-offset: 3px;
}
</style>
