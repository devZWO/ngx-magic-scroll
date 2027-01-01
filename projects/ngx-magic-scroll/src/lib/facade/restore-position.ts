import type { MagicScrollPosition } from './magic-scroll.directive';
import type { ElementAlignment } from '../navigation/scroll-service';
import {
  createWaitForAnchorTask,
  hasVisibleLayoutBox,
  type WaitForAnchorOptions,
} from './wait-for-anchor';

export function isPositionSnapshot(value: unknown): value is MagicScrollPosition {
  return (
    typeof value === 'object' &&
    value !== null &&
    'anchor' in value &&
    typeof value.anchor === 'string' &&
    value.anchor.length > 0 &&
    !value.anchor.startsWith('#') &&
    'displacement' in value &&
    Number.isFinite(value.displacement)
  );
}

type RestoreStatus = 'completed' | 'clamped' | 'cancelled' | 'unavailable';

interface RestoreTaskOptions extends Omit<WaitForAnchorOptions, 'findTarget'> {
  readonly view: Window;
  readonly smooth: boolean;
  readonly findTarget: () => HTMLElement | 'unavailable' | undefined;
  readonly history?: {
    readonly hasMoved: () => boolean;
    readonly ownsPort: (port: HTMLElement) => boolean;
  };
  readonly measure: (target: HTMLElement) => ElementAlignment;
  readonly move: (scrollable: HTMLElement, top: number) => void;
  readonly finish: (alignment: ElementAlignment | undefined) => void;
}

const TOLERANCE = 1;

/** The directive owns precedence; this task owns readiness, animation frames and cleanup. */
export function createRestorePositionTask(options: RestoreTaskOptions) {
  let resolve!: (result: { readonly status: RestoreStatus }) => void;
  const promise = new Promise<{ readonly status: RestoreStatus }>((done) => (resolve = done));
  let settled = false;
  let frame: number | undefined;
  // The readiness task resolves `ready` only after its lookup returns a measurable element.
  let target!: HTMLElement;
  let scrollport: HTMLElement | undefined;
  let animation: { start: number; time: number; duration: number } | undefined;
  let stable: ElementAlignment | undefined;

  const current = () => !settled && !options.signal.aborted && options.isCurrent();
  const finish = (status: RestoreStatus, alignment?: ElementAlignment) => {
    if (settled) return;
    settled = true;
    readiness.cancel('cancelled');
    options.signal.removeEventListener('abort', cancel);
    if (frame !== undefined) options.view.cancelAnimationFrame(frame);
    options.finish(alignment);
    resolve({ status });
  };
  const cancel = () => finish('cancelled');

  let readiness = createReadiness();
  function createReadiness() {
    return createWaitForAnchorTask({
      ...options,
      isCurrent: current,
      findTarget: () => {
        const candidate = options.findTarget();
        if (candidate === 'unavailable') {
          finish('unavailable');
          return undefined;
        }
        if (candidate) target = candidate;
        return candidate;
      },
    });
  }

  function waitForTarget(): void {
    readiness.start();
    void readiness.promise.then(({ status }) => {
      if (status === 'ready' && current()) schedule();
      else cancel();
    });
  }

  const schedule = () => {
    frame = options.view.requestAnimationFrame(align);
  };

  function align(time: number): void {
    frame = undefined;
    // Revalidate the same element on every frame, not just at the readiness handoff.
    if (!current()) return cancel();
    const candidate = options.findTarget();
    if (candidate !== target || !hasVisibleLayoutBox(target, options.host, options.document)) {
      if (!options.history || candidate === 'unavailable') return finish('unavailable');
      // After movement, transient DOM churn must not send the reader back to the fragment.
      if (options.history.hasMoved()) return cancel();
      // Each observer task is one-shot. Discard geometry from the invalidated frame.
      stable = undefined;
      animation = undefined;
      scrollport = undefined;
      readiness = createReadiness();
      return waitForTarget();
    }
    const alignment = options.measure(target);
    const { scrollable, displacement, top, clamped } = alignment;
    scrollport ??= scrollable;
    // A changed or contested port revokes automatic movement. Reporting an unavailable
    // anchor here would start a second, competing fragment scroll on the new port.
    if (options.history && (scrollable !== scrollport || !options.history.ownsPort(scrollable))) {
      return cancel();
    }
    if (scrollable !== scrollport || !Number.isFinite(top)) return finish('unavailable');

    const distance = Math.abs(top - scrollable.scrollTop);
    const needsMovement = distance > TOLERANCE;
    if (options.smooth && !animation && needsMovement) {
      animation = {
        start: scrollable.scrollTop,
        time,
        duration: Math.min(600, Math.max(180, distance * 0.35)),
      };
    }
    if (animation && time < animation.time + animation.duration) {
      // Own the animation rather than leaving a browser smooth scroll running after cancellation.
      const progress = (time - animation.time) / animation.duration;
      const eased = 1 - (1 - progress) ** 3;
      options.move(scrollable, animation.start + (top - animation.start) * eased);
    } else if (needsMovement) {
      stable = undefined;
      options.move(scrollable, top);
    } else if (stable?.displacement === displacement && stable.top === top) {
      // Confirm on a later render frame: observers can invalidate an apparently aligned frame.
      return finish(clamped ? 'clamped' : 'completed', alignment);
    } else {
      stable = alignment;
    }
    schedule();
  }

  return {
    promise,
    cancel,
    start() {
      options.signal.addEventListener('abort', cancel, { once: true });
      waitForTarget();
    },
    layoutChanged() {
      stable = undefined;
    },
  };
}
