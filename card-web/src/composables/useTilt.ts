/** 用一个可休眠rAF统一纵深、倾斜和特效时钟，尊重减少动态效果偏好。 */
import {onBeforeUnmount, onMounted, ref, type Ref} from 'vue';
import {STAGE, TILT} from '../geo';
import {usePointer} from './usePointer';

interface TiltOptions {
  element: Ref<HTMLElement | null>;
  container: Ref<HTMLElement | null>;
  background: Ref<HTMLDivElement | null>;
  subject: Ref<HTMLCanvasElement | null>;
  structure?: Ref<HTMLCanvasElement | null>;
  draw: (x: number, y: number, time: number) => void;
}

/** 创建卡片3D交互及唯一动画调度器。
 * @param options 稳定外壳、共用变换容器、背景/人物层及纯数值绘制回调。
 * @returns 静态重绘入口、移动方向控制和诊断方法。
 * 副作用：挂载后绑定输入/偏好/可见性事件；卸载时全部清理。
 */
export function useTilt(options: TiltOptions) {
  const reducedMotion = ref(false);
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let rafId = 0;
  let disposed = false;
  let mounted = false;
  let x = .5;
  let y = .5;
  let targetX = .5;
  let targetY = .5;
  let lastActivity = 0;
  let returnStart = -1;
  let returnX = .5;
  let returnY = .5;
  let frameCount = 0;
  let frameTotal = 0;
  let frameMax = 0;
  const input = usePointer({element: options.element, change, leave: beginReturn, wake});

  function applyTransform(): void {
    if (options.container.value) {
      options.container.value.style.transform = reducedMotion.value
        ? 'none'
        : `rotateX(${-(y - .5) * TILT.rotateX}deg) rotateY(${(x - .5) * TILT.rotateY}deg)`;
    }
    // 前后两侧使用明确的4/12px幅度标定，共用反向坐标；统一18px硬限幅。
    const backgroundMotion = Math.min(TILT.maxParallax, TILT.backgroundParallax);
    const subjectMotion = Math.min(TILT.maxParallax, TILT.parallax);
    const structureMotion = Math.min(TILT.maxParallax, TILT.structureParallax);
    if (options.background.value) {
      options.background.value.style.transform = reducedMotion.value
        ? 'none'
        : `translate3d(${-(x - .5) * 2 * backgroundMotion}px, ${-(y - .5) * 2 * backgroundMotion}px, ${TILT.backgroundZ}px)`;
    }
    if (options.subject.value) {
      options.subject.value.style.transform = reducedMotion.value
        ? 'none'
        : `translate3d(${-(x - .5) * 2 * subjectMotion}px, ${-(y - .5) * 2 * subjectMotion}px, ${TILT.subjectZ}px)`;
    }
    if (options.structure?.value) {
      options.structure.value.style.transform = reducedMotion.value
        ? 'none'
        : `translate3d(${-(x - .5) * 2 * structureMotion}px, ${-(y - .5) * 2 * structureMotion}px, ${TILT.structureZ}px)`;
    }
  }

  function change(nextX: number, nextY: number): void {
    if (reducedMotion.value) return;
    // 相同读数不延长活跃时间，传感器静止持续发事件也能休眠。
    if (targetX === nextX && targetY === nextY && returnStart < 0) return;
    targetX = nextX;
    targetY = nextY;
    returnStart = -1;
    wake();
  }

  function beginReturn(): void {
    if (reducedMotion.value || disposed) return;
    returnX = x;
    returnY = y;
    targetX = .5;
    targetY = .5;
    returnStart = performance.now();
    wake();
  }

  function wake(): void {
    if (!mounted || disposed || reducedMotion.value || document.hidden) return;
    lastActivity = performance.now();
    if (!rafId) rafId = requestAnimationFrame(animate);
  }

  function animate(time: number): void {
    rafId = 0;
    if (disposed || document.hidden || reducedMotion.value) return;
    const started = performance.now();
    if (returnStart >= 0) {
      const progress = Math.min(1, (time - returnStart) / TILT.returnDuration);
      const remaining = (1 - progress) ** 3;
      x = .5 + (returnX - .5) * remaining;
      y = .5 + (returnY - .5) * remaining;
      if (progress === 1) returnStart = -1;
    } else {
      x += (targetX - x) * TILT.lerp;
      y += (targetY - y) * TILT.lerp;
      if (Math.abs(targetX - x) < TILT.epsilon) x = targetX;
      if (Math.abs(targetY - y) < TILT.epsilon) y = targetY;
    }
    applyTransform();
    // 复用同一阻尼坐标驱动高光与虹彩；render目录仍只接收数值。
    options.draw(x * 2 - 1, y, time);
    const duration = performance.now() - started;
    frameCount += 1;
    frameTotal += duration;
    frameMax = Math.max(frameMax, duration);
    if (time - lastActivity < TILT.idleDelay || returnStart >= 0 || x !== targetX || y !== targetY) {
      rafId = requestAnimationFrame(animate);
    }
  }

  /** 状态改变时刷新卡面，休眠时恢复同一个循环。
   * @returns 无返回值。
   * 副作用：减少动态效果时只同步画一帧，否则合帧调度。
   */
  function invalidate(): void {
    if (disposed || !mounted) return;
    if (reducedMotion.value) {
      options.draw(0, .5, STAGE.frozenTime);
    } else {
      wake();
    }
  }

  function reset(): void {
    cancelAnimationFrame(rafId);
    rafId = 0;
    x = .5;
    y = .5;
    targetX = .5;
    targetY = .5;
    returnStart = -1;
    applyTransform();
  }

  function motionChanged(): void {
    reducedMotion.value = motion.matches;
    input.stop();
    reset();
    if (!reducedMotion.value && !document.hidden) input.start();
    invalidate();
  }

  function visibilityChanged(): void {
    input.stop();
    reset();
    if (!document.hidden) {
      if (!reducedMotion.value) input.start();
      invalidate();
    }
  }

  onMounted(() => {
    mounted = true;
    motion.addEventListener('change', motionChanged);
    document.addEventListener('visibilitychange', visibilityChanged);
    motionChanged();
  });
  onBeforeUnmount(() => {
    disposed = true;
    input.stop();
    cancelAnimationFrame(rafId);
    rafId = 0;
    motion.removeEventListener('change', motionChanged);
    document.removeEventListener('visibilitychange', visibilityChanged);
  });

  return {
    reducedMotion,
    mobile: input.mobile,
    orientationState: input.orientationState,
    requestOrientation: input.requestOrientation,
    invalidate,
    /** 重置当前测量窗口。
     * @returns 无返回值。
     * 副作用：只清零诊断统计。
     */
    resetMetrics: () => {
      frameCount = 0;
      frameTotal = 0;
      frameMax = 0;
    },
    /** 返回非响应式交互与绘制诊断。
     * @returns 当前坐标、调度状态及JS耗时。
     * 副作用：无；仅显式查询时分配快照。
     */
    diagnostics: () => ({
      x, y, targetX, targetY, returning: returnStart >= 0, running: rafId !== 0,
      frameCount, mean: frameTotal / Math.max(1, frameCount), max: frameMax,
      reducedMotion: reducedMotion.value, ...input.diagnostics(),
    }),
  };
}
