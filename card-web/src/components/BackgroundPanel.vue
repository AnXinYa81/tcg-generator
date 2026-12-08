<script setup
        lang="ts">
/** 提供原图、上传和预设三种背景来源及持续可见的回退说明。 */
import {ref} from 'vue';
import type {SceneMode} from '../composables/use-scene';
import {SCENE_PRESETS} from '../scene/presets';
import type {ScenePresetId} from '../types';

defineProps<{ mode: SceneMode; presetId: ScenePresetId | 'none'; notice: string; busy: boolean }>();
const emit = defineEmits<{
  mode: [mode: SceneMode];
  preset: [id: ScenePresetId | 'none'];
  file: [file: File];
}>();
const input = ref<HTMLInputElement | null>(null);
const modes: { value: SceneMode; label: string }[] = [
  {value: 'original', label: '用人物原图'},
  {value: 'upload', label: '上传背景'},
  {value: 'preset', label: '预设'},
];

/** 取第一张背景文件并清空input以支持重复选择同图。
 * @param event 文件选择变更事件。
 * @returns 无返回值。
 * 副作用：发送File，由外部处理本地解码。
 */
function picked(event: Event): void {
  const target = event.target as HTMLInputElement;
  const file = target.files?.[0];
  target.value = '';
  if (file) emit('file', file);
}
</script>

<template>
  <div class="scene-controls">
    <div class="scene-modes"
         role="group"
         aria-label="背景来源">
      <button v-for="item in modes"
              :key="item.value"
              type="button"
              :aria-pressed="mode === item.value"
              @click="emit('mode', item.value)">{{ item.label }}
      </button>
    </div>
    <div v-if="mode === 'upload'"
         class="scene-upload">
      <button type="button"
              @click="input?.click()">{{ busy ? '重新选择背景' : '选择背景图片' }}
      </button>
      <input ref="input"
             type="file"
             aria-label="上传背景图片"
             accept="image/jpeg,image/png,image/webp"
             @change="picked">
      <p>JPG / PNG / WebP · 最大20 MB</p>
    </div>
    <div v-if="mode === 'preset'"
         class="scene-presets"
         role="group"
         aria-label="背景预设">
      <button v-for="item in SCENE_PRESETS"
              :key="item.id"
              type="button"
              :aria-pressed="presetId === item.id"
              @click="emit('preset', item.id)">{{ item.name }}
      </button>
      <button type="button"
              :aria-pressed="presetId === 'none'"
              @click="emit('preset', 'none')">无
      </button>
    </div>
    <p class="scene-notice"
       role="status"
       aria-live="polite">{{ notice }}</p>
    <p class="scene-hint">背景会自动调暗，可用下方滑块调整虚化。刷新页面后，需要重新选择背景图片。</p>
  </div>
</template>

<style scoped>
.scene-modes, .scene-presets {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 5px;
}

.scene-presets {
  grid-template-columns: repeat(4, minmax(0, 1fr));
  margin-top: 10px;
}

button {
  min-height: 36px;
  padding: 6px 5px;
  border: 1px solid var(--ui-line);
  border-radius: 999px;
  background: var(--ui-paper);
  color: var(--ui-muted);
  cursor: pointer;
  font: inherit;
  font-size: 12px;
  line-height: 1.4;
  transition: border-color 180ms ease, background-color 180ms ease, color 180ms ease;
}

button:hover {
  border-color: var(--ui-accent);
  color: var(--ui-accent);
}

button[aria-pressed='true'] {
  border-color: var(--ui-accent);
  background: var(--ui-accent);
  color: #fff;
}

button:focus-visible {
  outline: 2px solid var(--ui-accent);
  outline-offset: 3px;
}

.scene-upload {
  margin-top: 10px;
}

.scene-upload button {
  width: 100%;
  border-color: var(--ui-accent);
  color: var(--ui-accent);
}

.scene-upload input {
  display: none;
}

.scene-notice, .scene-hint, .scene-upload p {
  margin: 10px 0 0;
  font-size: 12px;
  line-height: 1.7;
  color: var(--ui-muted);
}

.scene-notice {
  padding-left: 10px;
  border-left: 2px solid var(--ui-accent);
  color: var(--ui-text);
}
</style>
