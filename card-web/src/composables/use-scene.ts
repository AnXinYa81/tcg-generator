/** 管理背景来源、异步上传及人物蒙版联动，图片始终留在本地。 */
import {markRaw, nextTick, onBeforeUnmount, ref, watch} from 'vue';
import {useCardStore} from '../stores/card';
import {decodeImageFile} from '../cutout/image-decode';
import {validateImageFile} from '../cutout/subject';
import {prepareOriginalScene} from '../scene/original';
import type {ScenePresetId} from '../types';

export type SceneMode = 'original' | 'upload' | 'preset';

/** 创建背景控制器，不修改人物状态和姿态。
 * @returns 面板状态、选择方法与分享恢复清理方法。
 * 副作用：观察人物原图/蒙版；解码上传，管理背景位图生命周期。
 */
export function useScene() {
  const store = useCardStore();
  const mode = ref<SceneMode>('original');
  const notice = ref('');
  const busy = ref(false);
  const presetId = ref<ScenePresetId | 'none'>('starry');
  let uploadVersion = 0;
  let uploaded: ImageBitmap | undefined;
  let originalImage: ImageBitmap | undefined;
  let originalMask: HTMLCanvasElement | undefined;
  let prepared: ReturnType<typeof prepareOriginalScene> | undefined;
  let disposed = false;

  function refreshOriginal(): void {
    if (mode.value !== 'original') return;
    const source = store.card.source;
    if (!source.image) {
      store.card.scene = {kind: 'preset', presetId: 'starry'};
      notice.value = '示例人物是透明立绘，没有原图场景，当前使用星夜预设。';
      return;
    }
    const mask = source.maskReady ? source.mask : undefined;
    if (source.image !== originalImage || mask !== originalMask || !prepared) {
      prepared = prepareOriginalScene(source.image, mask);
      originalImage = source.image;
      originalMask = mask;
    }
    if (prepared.reason || !prepared.image) {
      store.card.scene = {kind: 'preset', presetId: 'starry'};
      notice.value = prepared.reason ?? '原图没有可用场景，已改用星夜预设。';
    } else {
      store.card.scene = {kind: 'original', image: markRaw(prepared.image)};
      notice.value = source.maskReady ? '已使用原图去除人物后的场景。'
        : '人物蒙版尚未完成，暂用原图虚化；完成后会自动去除背景中的人物。';
    }
  }

  /** 切换来源；无上传图片时保留当前画面，等待用户选图。
   * @param next 目标来源。
   * @returns 无返回值。
   * 副作用：使旧解码结果失效，仅修改scene。
   */
  function chooseMode(next: SceneMode): void {
    uploadVersion++;
    busy.value = false;
    mode.value = next;
    if (next === 'original') refreshOriginal();
    else if (next === 'upload') {
      if (uploaded) store.card.scene = {kind: 'upload', image: markRaw(uploaded)};
      notice.value = uploaded ? '已使用上传背景。' : '请选择背景图片，选好前保留当前背景。';
    } else choosePreset(presetId.value);
  }

  /** 选择预设或纯色。
   * @param id 预设标识，none表示无场景。
   * @returns 无返回值。
   * 副作用：更新scene，不触碰人物或参数历史。
   */
  function choosePreset(id: ScenePresetId | 'none'): void {
    uploadVersion++;
    busy.value = false;
    mode.value = 'preset';
    presetId.value = id;
    store.card.scene = id === 'none' ? {kind: 'none'} : {kind: 'preset', presetId: id};
    notice.value = id === 'none' ? '不使用场景图片，保留深色底。' : '当前使用预设背景。';
  }

  /** 校验并在Worker解码背景，最长边1024；切换来源或后选文件使旧任务失效。
   * @param file 用户上传的背景图片。
   * @returns 当前解码结束后的空值。
   * 副作用：更新scene，延后释放旧背景位图；不启动抠图。
   */
  async function uploadBackground(file: File): Promise<void> {
    const error = validateImageFile(file);
    if (error) {
      notice.value = error;
      return;
    }
    mode.value = 'upload';
    const version = ++uploadVersion;
    busy.value = true;
    notice.value = '正在读取背景图片…';
    try {
      const {bitmap} = await decodeImageFile(file);
      if (disposed || version !== uploadVersion) {
        bitmap.close();
        return;
      }
      const previous = uploaded;
      uploaded = bitmap;
      store.card.scene = {kind: 'upload', image: markRaw(bitmap)};
      notice.value = '已使用上传背景。';
      await nextTick();
      previous?.close();
    } catch (error: unknown) {
      if (version === uploadVersion) notice.value = error instanceof Error ? error.message : '背景读取失败，请重试。';
    } finally {
      if (version === uploadVersion) busy.value = false;
    }
  }

  /** 恢复分享时清除未分享图片的背景，防止旧图残留。
   * @returns 无返回值。
   * 副作用：使解码失效，释放上传缓存，恢复原图来源意图。
   */
  function resetScene(): void {
    uploadVersion++;
    busy.value = false;
    const previous = uploaded;
    uploaded = undefined;
    prepared = undefined;
    originalImage = undefined;
    originalMask = undefined;
    mode.value = 'original';
    refreshOriginal();
    void nextTick(() => previous?.close());
  }

  watch([() => store.card.source.image, () => store.card.source.mask, () => store.card.source.maskReady],
    refreshOriginal, {immediate: true});
  onBeforeUnmount(() => {
    disposed = true;
    uploadVersion++;
    uploaded?.close();
    prepared = undefined;
  });
  return {mode, notice, busy, presetId, chooseMode, choosePreset, uploadBackground, resetScene};
}
