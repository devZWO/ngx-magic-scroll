interface FocusManagerOptions {
  readonly document: Document;
  readonly isCurrentTarget: (target: HTMLElement) => boolean;
  readonly isScrollKeyOutsideEditableTarget: (event: KeyboardEvent) => boolean;
}

/** Determines whether an element is naturally focusable by default or has an explicit tabindex. */
function isNaturallyFocusable(element: HTMLElement): boolean {
  if (element.hasAttribute('tabindex')) {
    return true;
  }
  const tag = element.tagName.toLowerCase();
  if (tag === 'button' || tag === 'select' || tag === 'textarea') {
    return !(element as HTMLButtonElement | HTMLSelectElement | HTMLTextAreaElement).disabled;
  }
  if (tag === 'input') {
    return (
      (element as HTMLInputElement).type !== 'hidden' && !(element as HTMLInputElement).disabled
    );
  }
  if (tag === 'a' || tag === 'area') {
    return element.hasAttribute('href');
  }
  if (tag === 'iframe') {
    return true;
  }
  return false;
}

export function createFocusManager({
  document,
  isCurrentTarget,
  isScrollKeyOutsideEditableTarget,
}: FocusManagerOptions) {
  const temporaryTabindexCleanups = new Set<() => void>();
  let pendingFocusTarget: HTMLElement | undefined;
  let scrollEndHandler: (() => void) | undefined;
  let scrollEndTarget: EventTarget | undefined;
  let focusTimeoutTimer: ReturnType<typeof setTimeout> | undefined;
  let focusInitiator: Element | null | undefined;

  const apply = (target: HTMLElement): void => {
    if (
      !document.defaultView ||
      typeof target.focus !== 'function' ||
      !target.isConnected ||
      !isCurrentTarget(target)
    ) {
      return;
    }
    const addedTabindex = !isNaturallyFocusable(target);
    let cleanup: (() => void) | undefined;
    if (addedTabindex) {
      target.setAttribute('tabindex', '-1');
      const onBlur = () => cleanupFn();
      const cleanupFn = () => {
        target.removeEventListener('blur', onBlur);
        if (target.getAttribute('tabindex') === '-1') {
          target.removeAttribute('tabindex');
        }
        temporaryTabindexCleanups.delete(cleanupFn);
      };
      cleanup = cleanupFn;
      temporaryTabindexCleanups.add(cleanupFn);
      target.addEventListener('blur', onBlur, { once: true });
    }
    target.focus({ preventScroll: true });
    if (document.activeElement !== target && cleanup) {
      cleanup();
    }
  };

  const cancel = (): void => {
    if (scrollEndHandler && scrollEndTarget) {
      scrollEndTarget.removeEventListener('scrollend', scrollEndHandler);
      scrollEndHandler = undefined;
      scrollEndTarget = undefined;
    }
    clearTimeout(focusTimeoutTimer);
    focusTimeoutTimer = undefined;
    document.removeEventListener('focusin', onFocusIn);
    document.removeEventListener('keydown', onKeyDown);
    document.removeEventListener('pointerdown', onPointerDown, true);
    document.removeEventListener('wheel', onScrollIntent);
    document.removeEventListener('touchstart', onScrollIntent);
    document.removeEventListener('touchmove', onScrollIntent);
    focusInitiator = undefined;
    pendingFocusTarget = undefined;
  };

  const onScrollIntent = (): void => {
    cancel();
  };

  const onFocusIn = (event: Event): void => {
    if (pendingFocusTarget && event.target !== focusInitiator) {
      cancel();
    }
  };

  const onKeyDown = (event: Event): void => {
    if (!(event instanceof KeyboardEvent)) return;
    if (event.key === 'Tab') {
      cancel();
      return;
    }
    if (isScrollKeyOutsideEditableTarget(event)) {
      cancel();
    }
  };

  const onPointerDown = (event: Event): void => {
    const target = event.target;
    if (
      pendingFocusTarget &&
      target instanceof Node &&
      target !== focusInitiator &&
      !focusInitiator?.contains(target)
    ) {
      cancel();
    }
  };

  const schedule = (target: HTMLElement, eventTarget: EventTarget): void => {
    cancel();
    pendingFocusTarget = target;
    focusInitiator = document.activeElement;
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('wheel', onScrollIntent, { passive: true });
    document.addEventListener('touchstart', onScrollIntent, { passive: true });
    document.addEventListener('touchmove', onScrollIntent, { passive: true });
    scrollEndTarget = eventTarget;
    scrollEndHandler = () => {
      cancel();
      apply(target);
    };
    eventTarget.addEventListener('scrollend', scrollEndHandler, { once: true });
    focusTimeoutTimer = setTimeout(cancel, 5000);
  };

  const destroy = (): void => {
    cancel();
    for (const cleanup of temporaryTabindexCleanups) {
      cleanup();
    }
    temporaryTabindexCleanups.clear();
  };

  return { apply, schedule, cancel, destroy };
}
