<script setup
        lang="ts">
/** 提供点击、文件选择、剪贴板粘贴和状态可视化上传入口。 */
import {onBeforeUnmount, onMounted, ref} from 'vue';

type UploadStatus = 'idle' | 'loading' | 'inference' | 'complete' | 'error';

defineProps<{
  status: UploadStatus;
  progress: number;
  statusText: string;
}>();

const emit = defineEmits<{ file: [file: File] }>();
const fileInput = ref<HTMLInputElement | null>(null);

/** 从选择器读取单张图片，并允许之后重新选择同一文件。
 * @param event 文件选择事件。
 * @returns 无返回值。
 * 副作用：向父组件发送选中的图片。
 */
function onFileChange(event: Event): void {
  const input = event.currentTarget;
  if (!(input instanceof HTMLInputElement)) return;
  const file = input.files?.[0];
  input.value = '';
  if (file) emit('file', file);
}

/** 把剪贴板中的第一张支持图片交给上传流程。
 * @param event 粘贴事件。
 * @returns 无返回值。
 * 副作用：阻止图片粘贴为普通文本并发送本地文件。
 */
function onPaste(event: ClipboardEvent): void {
  const items = event.clipboardData?.items;
  if (!items) return;
  for (const item of Array.from(items)) {
    if (!item.type.startsWith('image/')) continue;
    const file = item.getAsFile();
    if (file) {
      event.preventDefault();
      emit('file', file);
      return;
    }
  }
}

/** 打开系统文件选择器。
 * @returns 无返回值。
 * 副作用：触发浏览器文件选择对话框。
 */
function chooseFile(): void {
  fileInput.value?.click();
}

onMounted(() => window.addEventListener('paste', onPaste));
onBeforeUnmount(() => window.removeEventListener('paste', onPaste));
</script>

<template>
  <section class="upload-zone"
           aria-label="上传人物图片">
    <input
      ref="fileInput"
      class="upload-input"
      type="file"
      accept="image/jpeg,image/png,image/webp"
      aria-label="选择 JPG、PNG 或 WebP 图片"
      @change="onFileChange"
    >
    <button class="upload-button"
            type="button"
            @click="chooseFile">
      <span class="upload-icon"
            aria-hidden="true">＋</span>
      <span>点击上传图片</span>
      <small>也可 Ctrl+V 粘贴 · JPG / PNG / WebP · 最大 20 MB</small>
    </button>
    <div
      v-if="status !== 'idle'"
      class="upload-status"
      :class="{
        'is-loading': status === 'loading',
        'is-inference': status === 'inference',
        'is-complete': status === 'complete',
        'is-error': status === 'error',
      }"
      role="status"
      aria-live="polite"
    >
      <span>{{ statusText }}</span>
      <progress v-if="status === 'loading' || status === 'inference'"
                :value="progress"
                max="100">{{ progress }}%
      </progress>
      <span v-if="status === 'loading' || status === 'inference'">{{ progress }}%</span>
    </div>
  </section>
</template>

<style scoped>
.upload-zone {
  display: grid;
  gap: 10px;
  margin-top: 18px;
}

.upload-input {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}

.upload-button {
  display: grid;
  min-height: 132px;
  place-items: center;
  gap: 8px;
  padding: 18px 14px;
  border: 1px solid var(--ui-line);
  border-radius: 18px;
  background: var(--ui-paper);
  color: var(--ui-text);
  font-size: 14px;
  cursor: pointer;
  transition: border-color 180ms ease, background-color 180ms ease;
}

.upload-button:hover {
  border-color: var(--ui-accent);
  background: var(--ui-blue-soft);
}

.upload-button:focus-visible {
  outline: 2px solid var(--ui-accent);
  outline-offset: 3px;
}

.upload-button small {
  max-width: 230px;
  color: var(--ui-muted);
  font-size: 11px;
  line-height: 1.8;
}

.upload-button:hover small {
  color: var(--ui-text);
}

.upload-icon {
  display: grid;
  width: 34px;
  height: 34px;
  place-items: center;
  border: 1px solid var(--ui-accent);
  border-radius: 50%;
  color: var(--ui-accent);
  font-size: 23px;
  line-height: 1;
}

.upload-status {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  color: var(--ui-muted);
  font-size: 12px;
  line-height: 1.6;
}

.upload-status progress {
  grid-column: 1 / -1;
  width: 100%;
  height: 6px;
  accent-color: var(--ui-accent);
}

.is-complete {
  color: var(--ui-success);
}

.is-error {
  color: var(--ui-danger);
}
</style>
