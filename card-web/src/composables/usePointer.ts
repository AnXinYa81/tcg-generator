/** 统一鼠标、触控和需手势授权的设备方向输入，输出卡体内零至一坐标。 */
import {ref, type Ref} from 'vue';
import {CANVAS, CARD, ORIGIN, TILT} from '../geo';

interface PointerOptions {
  element: Ref<HTMLElement | null>;
  change: (x: number, y: number) => void;
  leave: () => void;
  wake: () => void;
}

type OrientationState = 'idle' | 'requesting' | 'active' | 'unavailable';
type OrientationConstructor = typeof DeviceOrientationEvent & {
  requestPermission?: () => Promise<PermissionState>;
};

/** 创建统一指针控制器，由调用方按动态偏好绑定和清理。
 * @param options 稳定命中区域与输入回调。
 * @returns 绑定、解绑、方向授权方法及少量界面状态。
 * 副作用：绑定后监听输入；仅显式手势调用时申请方向权限，不创建动画循环。
 */
export function usePointer(options: PointerOptions) {
  const mobile = ref(false);
  const orientationState = ref<OrientationState>('idle');
  let enabled = false;
  let element: HTMLElement | null = null;
  let pointerId: number | undefined;
  let orientationListening = false;
  let permissionVersion = 0;
  let sensorTimer = 0;
  let baselineBeta: number | undefined;
  let baselineGamma: number | undefined;

  function updatePointer(event: PointerEvent): void {
    if (!element) return;
    // 使用不参与3D变换的外壳命中框，避免倾斜反馈造成坐标抖动。
    const bounds = element.getBoundingClientRect();
    const x = ((event.clientX - bounds.left) / bounds.width * CANVAS.w - ORIGIN.x) / CARD.w;
    const y = ((event.clientY - bounds.top) / bounds.height * CANVAS.h - ORIGIN.y) / CARD.h;
    options.change(Math.max(0, Math.min(1, x)), Math.max(0, Math.min(1, y)));
  }

  function enter(event: PointerEvent): void {
    if (event.pointerType !== 'mouse') return;
    options.wake();
    updatePointer(event);
  }

  function move(event: PointerEvent): void {
    if (!event.isPrimary) return;
    if (event.pointerType !== 'mouse' && pointerId !== event.pointerId) return;
    if (event.pointerType !== 'mouse' && orientationState.value === 'active') return;
    if (event.cancelable && event.pointerType !== 'mouse') event.preventDefault();
    updatePointer(event);
  }

  function down(event: PointerEvent): void {
    if (!event.isPrimary || event.button !== 0 || pointerId !== undefined) return;
    pointerId = event.pointerId;
    element?.setPointerCapture(event.pointerId);
    options.wake();
    if (event.pointerType === 'mouse' || orientationState.value !== 'active') updatePointer(event);
  }

  function release(): void {
    const captured = pointerId;
    pointerId = undefined;
    if (captured !== undefined && element?.hasPointerCapture(captured)) element.releasePointerCapture(captured);
  }

  function end(event: PointerEvent): void {
    if (event.pointerId !== pointerId) return;
    release();
    if (event.pointerType !== 'mouse' || event.type !== 'pointerup') options.leave();
  }

  function leave(): void {
    if (pointerId === undefined && orientationState.value !== 'active') options.leave();
  }

  function blur(): void {
    release();
    baselineBeta = undefined;
    baselineGamma = undefined;
    options.leave();
  }

  function stopOrientation(): void {
    window.clearTimeout(sensorTimer);
    window.removeEventListener('deviceorientation', orient);
    window.removeEventListener('orientationchange', calibrate);
    orientationListening = false;
    baselineBeta = undefined;
    baselineGamma = undefined;
  }

  function calibrate(): void {
    baselineBeta = undefined;
    baselineGamma = undefined;
    options.leave();
  }

  function orient(event: DeviceOrientationEvent): void {
    if (!enabled || document.hidden || event.beta === null || event.gamma === null) return;
    if (!Number.isFinite(event.beta) || !Number.isFinite(event.gamma)) return;
    window.clearTimeout(sensorTimer);
    orientationState.value = 'active';
    if (baselineBeta === undefined || baselineGamma === undefined) {
      baselineBeta = event.beta;
      baselineGamma = event.gamma;
    }
    const angle = (window.screen.orientation?.angle ?? 0) * Math.PI / 180;
    // 按当前屏幕方向投影相对姿态，首次读数作为中立位置，支持横屏。
    const beta = event.beta - baselineBeta;
    const gamma = event.gamma - baselineGamma;
    const horizontal = gamma * Math.cos(angle) + beta * Math.sin(angle);
    const vertical = beta * Math.cos(angle) - gamma * Math.sin(angle);
    const x = Math.max(0, Math.min(1, .5 + horizontal / TILT.orientationRange));
    const y = Math.max(0, Math.min(1, .5 + vertical / TILT.orientationRange));
    options.change(x, y);
  }

  /** 在点击按钮的同步调用栈中请求权限，失败或没有有效读数时降级为拖动。
   * @returns 授权尝试结束后的空值；有效传感器事件另行确认。
   * 副作用：可能弹出浏览器权限框并绑定方向事件，不上传数据。
   */
  async function requestOrientation(): Promise<void> {
    if (!enabled || !mobile.value || orientationState.value === 'requesting') return;
    const version = ++permissionVersion;
    const sensor = window.DeviceOrientationEvent as OrientationConstructor | undefined;
    orientationState.value = 'requesting';
    try {
      if (!window.isSecureContext || !sensor) throw new Error('设备方向不可用');
      // 必须在任何await之前发起，保留iOS要求的用户手势上下文。
      const permission = sensor.requestPermission ? await sensor.requestPermission() : 'granted';
      if (!enabled || version !== permissionVersion) return;
      if (permission !== 'granted') throw new Error('未获得设备方向权限');
      stopOrientation();
      window.addEventListener('deviceorientation', orient, {passive: true});
      window.addEventListener('orientationchange', calibrate);
      orientationListening = true;
      sensorTimer = window.setTimeout(() => {
        stopOrientation();
        orientationState.value = 'unavailable';
        options.leave();
      }, TILT.sensorTimeout);
    } catch {
      if (!enabled || version !== permissionVersion) return;
      stopOrientation();
      orientationState.value = 'unavailable';
      options.leave();
    }
  }

  /** 绑定指针输入，检测是否需要提供移动设备方向入口。
   * @returns 无返回值。
   * 副作用：监听稳定外壳的Pointer Events及窗口失焦。
   */
  function start(): void {
    if (enabled || !options.element.value) return;
    enabled = true;
    element = options.element.value;
    mobile.value = window.matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
    element.addEventListener('pointerenter', enter);
    element.addEventListener('pointermove', move, {passive: false});
    element.addEventListener('pointerdown', down);
    element.addEventListener('pointerup', end);
    element.addEventListener('pointercancel', end);
    element.addEventListener('lostpointercapture', end);
    element.addEventListener('pointerleave', leave);
    window.addEventListener('blur', blur);
  }

  /** 取消所有输入与未完成的权限尝试。
   * @returns 无返回值。
   * 副作用：释放指针捕获、传感器、计时器和监听器，可安全重复调用。
   */
  function stop(): void {
    enabled = false;
    permissionVersion += 1;
    release();
    element?.removeEventListener('pointerenter', enter);
    element?.removeEventListener('pointermove', move);
    element?.removeEventListener('pointerdown', down);
    element?.removeEventListener('pointerup', end);
    element?.removeEventListener('pointercancel', end);
    element?.removeEventListener('lostpointercapture', end);
    element?.removeEventListener('pointerleave', leave);
    window.removeEventListener('blur', blur);
    stopOrientation();
    orientationState.value = 'idle';
    element = null;
  }

  return {
    mobile, orientationState, requestOrientation, start, stop,
    /** 返回输入诊断快照，不在事件或帧内分配。
     * @returns 当前监听与捕获状态。
     * 副作用：无。
     */
    diagnostics: () => ({enabled, pointerId, orientationListening}),
  };
}
