import { expect, Page } from '@playwright/test';
import { test, aligned, placeAnchor } from './fixtures';

// Longer than the default 500 ms scroll-spy debounce, so a pending publication would have committed.
const SETTLE = 900;
const fragment = (page: Page) => page.evaluate(() => location.hash.split('#').at(-1));
// The last section cannot reach the top: restoration ends at the maximum scroll position.
const atScrollEnd = (page: Page) =>
  expect
    .poll(() =>
      page
        .locator('.viewport')
        .evaluate(
          (el) => el.scrollTop > 0 && el.scrollHeight - el.clientHeight - el.scrollTop <= 1,
        ),
    )
    .toBe(true);

test('keeps a deep-linked last section that cannot reach the reading line', async ({ page }) => {
  await page.goto('/#/destinations?keep=yes#ziel-ende');
  await atScrollEnd(page);
  await page.waitForTimeout(SETTLE);
  await page.locator('.viewport').dispatchEvent('scroll');
  await page.waitForTimeout(SETTLE);

  await expect(page).toHaveURL(/keep=yes#ziel-ende$/);
  await expect(page.getByLabel('URL fragment')).toHaveText('ziel-ende');
});

test('keeps a tall section although its nested anchor is fully visible, and repeated links add no entry', async ({
  page,
}) => {
  await page.goto('/#/destinations');
  const toc = page.getByRole('navigation', { name: 'Table of contents' });
  await toc.getByRole('link', { name: 'ziel-projekte', exact: true }).click();
  await aligned(page, '#ziel-projekte', '.viewport');
  const history = await page.evaluate(() => window.history.length);
  await page.waitForTimeout(SETTLE);
  await expect(page).toHaveURL(/#ziel-projekte$/);

  await toc.getByRole('link', { name: 'ziel-projekte', exact: true }).click();
  await page.waitForTimeout(SETTLE);
  await expect(page).toHaveURL(/#ziel-projekte$/);
  expect(await page.evaluate(() => window.history.length)).toBe(history);
});

test('keeps the section fragment when layout shifts before the first restoration scroll event', async ({
  page,
}) => {
  const nested = 'ziel-projekte-liste';
  const section = 'ziel-projekte';
  const base = '/#/destinations?keep=yes';
  await page.goto(`${base}#${nested}`);
  await aligned(page, `#${nested}`, '.viewport');
  const entries = await page.evaluate(() => history.length);

  const viewport = page.locator('.viewport');
  await viewport.evaluate((viewport, section) => {
    const precedingContent = viewport.querySelector<HTMLElement>('#ziel-einleitung')!;
    const target = viewport.querySelector<HTMLElement>(`#${section}`)!;
    // Make the layout change visible instead of letting native scroll anchoring compensate for it.
    viewport.style.overflowAnchor = 'none';
    viewport.addEventListener(
      'scroll',
      () => {
        viewport.dataset['fragmentAtScroll'] = location.hash;
        viewport.dataset['historyAtScroll'] = JSON.stringify(history.state);
        const before = target.getBoundingClientRect().top;
        const scrollTop = viewport.scrollTop;
        precedingContent.style.minHeight = `${precedingContent.getBoundingClientRect().height + 2}px`;
        viewport.dataset['layoutShift'] = String(target.getBoundingClientRect().top - before);
        viewport.dataset['scrollDelta'] = String(viewport.scrollTop - scrollTop);
      },
      { capture: true, once: true },
    );
  }, section);
  await page.goto(`${base}#${section}`);
  await expect(viewport).toHaveAttribute('data-fragment-at-scroll', `${base.slice(1)}#${section}`);
  await expect(viewport).toHaveAttribute('data-layout-shift', '2');
  await expect(viewport).toHaveAttribute('data-scroll-delta', '0');
  await aligned(page, `#${section}`, '.viewport');
  await page.waitForTimeout(SETTLE);

  await expect(page).toHaveURL(`${base}#${section}`);
  expect(await page.evaluate(() => JSON.stringify(history.state))).toBe(
    await viewport.getAttribute('data-history-at-scroll'),
  );
  expect(await page.evaluate(() => history.length)).toBe(entries + 1);

  await page.goBack();
  await expect(page).toHaveURL(`${base}#${nested}`);
  await page.goForward();
  await expect(page).toHaveURL(`${base}#${section}`);
  await aligned(page, `#${section}`, '.viewport');

  await viewport.hover();
  await page.mouse.wheel(0, 40);
  await expect(page).toHaveURL(`${base}#${nested}`);
  expect(await page.evaluate(() => history.length)).toBe(entries + 1);
});

async function nativeSmoothFragment(
  page: Page,
  { alreadyAligned = false, startAnchor = 'projekt-8-description' } = {},
) {
  const base = '/#/master-detail?keep=yes';
  const section = 'projekt-8';
  const nested = 'projekt-8-description';
  const sectionHash = `${base.slice(1)}#${section}`;
  const nestedUrl = `${base}#${nested}`;
  const target = page.locator(`#${section}`);
  await page.goto(base);
  await target.evaluate(
    (el, { nested, sectionHash, alreadyAligned }) => {
      // Only the nested anchor fits fully below the sticky header.
      el.style.minHeight = '100vh';
      const heading = el.querySelector('h3')!;
      heading.id = nested;
      if (alreadyAligned) heading.style.cssText = 'position: absolute; top: 0; margin-top: 0';

      // With hash-based routing, Chromium looks for the entire hash as a DOM id.
      const nativeTarget = document.createElement('span');
      nativeTarget.id = sectionHash.slice(1);
      nativeTarget.style.cssText = 'position: absolute; top: 0; left: 0';
      el.style.position = 'relative';
      el.prepend(nativeTarget);
      document.documentElement.style.scrollBehavior = 'smooth';
    },
    { nested, sectionHash, alreadyAligned },
  );
  const readingLine = await page
    .locator('.portfolio-layout')
    .evaluate((el) => Number.parseFloat(getComputedStyle(el).getPropertyValue('--header-offset')));

  const top = (id: string) =>
    page.locator(`#${id}`).evaluate((el) => el.getBoundingClientRect().top);
  await page.goto(`${base}#${startAnchor}`);
  await expect.poll(() => top(startAnchor)).toBeCloseTo(readingLine, 0);

  const requestSection = () =>
    page.evaluate(
      (hash) =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => {
            location.hash = hash;
            resolve();
          }),
        ),
      sectionHash,
    );
  return {
    section,
    nestedUrl,
    sectionUrl: `${base}#${section}`,
    target,
    readingLine,
    top,
    requestSection,
  };
}

test('keeps the section fragment after a native same-document smooth scroll', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'Reproduces a Chromium native fragment scroll race.');
  const { section, nestedUrl, sectionUrl, target, readingLine, top, requestSection } =
    await nativeSmoothFragment(page);
  const entries = await page.evaluate(() => history.length);
  await target.evaluate((anchor, offset) => {
    const start = anchor.getBoundingClientRect().top;
    document.addEventListener('scroll', () => {
      const current = anchor.getBoundingClientRect().top;
      if (current > start + 4 && current < offset - 4) anchor.dataset['animated'] = 'true';
    });
  }, readingLine);

  await requestSection();
  await expect(target).toHaveAttribute('data-animated', 'true');
  await expect.poll(() => top(section)).toBeCloseTo(readingLine, 0);
  const state = await page.evaluate(() => history.state);
  await page.waitForTimeout(SETTLE);
  await expect(page).toHaveURL(sectionUrl);
  expect(await page.evaluate(() => history.state)).toEqual(state);
  expect(await page.evaluate(() => history.length)).toBe(entries + 1);

  await page.goBack();
  await expect(page).toHaveURL(nestedUrl);
  await page.goForward();
  await expect(page).toHaveURL(sectionUrl);
  await expect.poll(() => top(section)).toBeCloseTo(readingLine, 0);
  await page.mouse.move(800, 500);
  await page.mouse.wheel(0, 135);
  await expect(page).toHaveURL(nestedUrl);
  expect(await page.evaluate(() => history.length)).toBe(entries + 1);
});

test('keeps the sticky offset when the native target is already aligned', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'Exercises the Chromium native fragment scroll race.');
  const { section, sectionUrl, readingLine, top, requestSection } = await nativeSmoothFragment(
    page,
    {
      alreadyAligned: true,
    },
  );
  expect(await top(section)).toBeCloseTo(readingLine, 0);

  await requestSection();
  await page.waitForTimeout(SETTLE);
  await expect(page).toHaveURL(sectionUrl);
  expect(await top(section)).toBeCloseTo(readingLine, 0);
});

test('keeps the sticky offset when content above the destination grows during a native smooth scroll', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'Exercises Chromium native fragment scrolling.');
  const { section, sectionUrl, target, readingLine, top, requestSection } =
    await nativeSmoothFragment(page, { startAnchor: 'projekt-1' });
  await target.evaluate((anchor, offset) => {
    const preceding = document.getElementById('projekt-7')!;
    document.documentElement.style.overflowAnchor = 'none';
    const growDuringScroll = () => {
      const before = anchor.getBoundingClientRect().top;
      if (before >= innerHeight || before <= offset + 10) return;
      document.removeEventListener('scroll', growDuringScroll);
      preceding.style.minHeight = `${preceding.getBoundingClientRect().height + 350}px`;
      anchor.dataset['layoutShift'] = String(anchor.getBoundingClientRect().top - before);
    };
    document.addEventListener('scroll', growDuringScroll);
  }, readingLine);

  await requestSection();
  await expect(target).toHaveAttribute('data-layout-shift', '350');
  await expect.poll(() => top(section)).toBeCloseTo(readingLine, 0);
  await expect(page).toHaveURL(sectionUrl);
});

type LayoutTraceEntry = {
  event: string;
  ms: number;
  y: number;
  top: number;
  hash: string;
  saved: number;
  live: string | null;
  smooth: string | null;
  deferred: boolean;
  frame: boolean;
  timer: number | null;
  source?: string;
  command?: { anchor: string | null; behavior?: ScrollBehavior; displacement?: number };
};

type LayoutPhase = 'during' | 'after' | 'none' | 'after-spy';

async function traceNativeLayout(
  target: ReturnType<Page['locator']>,
  settings: { readingLine: number; preserve: boolean; phase: LayoutPhase },
) {
  return target.evaluate((anchor, { readingLine, preserve, phase }) => {
    type Options = { preserveOnLayoutChange?: boolean };
    type CommandOptions = Omit<NonNullable<LayoutTraceEntry['command']>, 'anchor'>;
    type Directive = {
      scrollOptions: () => Options;
      options: () => Options;
      liveAnchor: () => string | null;
      savedDisplacement: number;
      smoothNavigation?: string;
      pendingDestination: string | null;
      pendingLayoutPreservation: boolean;
      layoutCorrectionFrameId?: number;
      timer?: number;
      scrollRevision: { update: (change: (revision: number) => number) => void };
      endSmoothNavigation: () => void;
      scheduleLayoutPreservation: () => void;
      execute: (id: string | null | undefined, options: CommandOptions) => boolean;
    };
    const host = anchor.closest('.portfolio-details')!;
    const { ng } = window as Window & {
      ng?: {
        getDirectives: (element: Element) => Directive[];
        getOwningComponent: (element: Element) => object;
        applyChanges: (component: object) => void;
      };
    };
    if (!ng) throw new Error('Angular debug API not found in the dev-server demo');
    const directive = ng.getDirectives(host).find((candidate) => candidate.scrollOptions);
    if (!directive) throw new Error('MagicScrollDirective not found in the dev-server demo');
    const { scrollOptions } = directive;
    // Apply the override to the existing Angular input, without changing the demo template.
    const inputNode = Object.getOwnPropertySymbols(scrollOptions)
      .map((key): unknown => Object.getOwnPropertyDescriptor(scrollOptions, key)?.value)
      .find(
        (value): value is { applyValueToInputSignal: (node: object, value: Options) => void } =>
          typeof value === 'object' &&
          value !== null &&
          'applyValueToInputSignal' in value &&
          typeof value.applyValueToInputSignal === 'function',
      );
    if (!inputNode) throw new Error('Angular input signal node not found');
    const original = directive.options();
    if (preserve) {
      inputNode.applyValueToInputSignal(inputNode, {
        ...scrollOptions(),
        preserveOnLayoutChange: true,
      });
      ng.applyChanges(ng.getOwningComponent(host));
    }
    const effective = directive.options();

    const preceding = document.getElementById('projekt-7')!;
    let height = preceding.getBoundingClientRect().height;
    document.documentElement.style.overflowAnchor = 'none';
    const startY = scrollY;
    const trace: LayoutTraceEntry[] = [];
    const record = (event: string, details: Pick<LayoutTraceEntry, 'command' | 'source'> = {}) => {
      const entry = {
        event,
        ...details,
        ms: Math.round(performance.now()),
        y: scrollY,
        top: anchor.getBoundingClientRect().top,
        hash: location.hash,
        saved: directive.savedDisplacement,
        live: directive.liveAnchor(),
        smooth: directive.smoothNavigation ?? null,
        deferred: directive.pendingLayoutPreservation,
        frame: directive.layoutCorrectionFrameId !== undefined,
        timer: directive.timer ?? null,
      };
      trace.push(entry);
      anchor.dataset['layoutTrace'] = JSON.stringify(trace);
      return entry;
    };
    // Observe assignments even from the scroll listener that Angular has already registered.
    let timer = directive.timer;
    Object.defineProperty(directive, 'timer', {
      configurable: true,
      get: () => timer,
      set: (next: number | undefined) => {
        const previous = timer;
        timer = next;
        if (next !== undefined) record('spy-timer:start', { source: new Error().stack });
        else if (previous !== undefined) record('spy-timer:clear');
      },
    });
    for (const method of ['pushState', 'replaceState'] as const) {
      const write = history[method].bind(history);
      history[method] = (state: unknown, unused: string, nextUrl?: string | URL | null) => {
        const url = location.href;
        write(state, unused, nextUrl);
        if (location.href !== url) record(`history:${method}`);
      };
    }
    const schedule = directive.scheduleLayoutPreservation.bind(directive);
    directive.scheduleLayoutPreservation = () => {
      record('schedule:before');
      schedule();
      record('schedule:after');
    };
    const end = directive.endSmoothNavigation.bind(directive);
    directive.endSmoothNavigation = () => {
      const completing =
        phase === 'after' &&
        directive.smoothNavigation === 'native-fragment' &&
        !directive.pendingDestination;
      if (completing) {
        // Give the final correction real work regardless of the last animation frame's rounding.
        preceding.style.minHeight = `${height + 10}px`;
        height = preceding.getBoundingClientRect().height;
      }
      const before = record('end-smooth:before');
      end();
      const after = record('end-smooth:after');
      if (completing) {
        anchor.dataset['completionScroll'] = String(after.y - before.y);
        anchor.dataset['historyAtCompletion'] = JSON.stringify(history.state);
      }
    };
    const execute = directive.execute.bind(directive);
    directive.execute = (id, options) => {
      const command = { anchor: id ?? null, ...options };
      record('execute:before', { command });
      const result = execute(id, options);
      record('execute:after', { command });
      return result;
    };
    // Wait for the final scroll-spy revision as well as the correction frame and scrollend.
    let firedTimer: number | undefined;
    const revise = directive.scrollRevision.update.bind(directive.scrollRevision);
    directive.scrollRevision.update = (change) => {
      firedTimer = directive.timer;
      revise(change);
      record('spy-revision');
    };

    let shifted = false;
    let yBeforeLayout = startY;
    let resizeDelivered = false;
    let moving = false;
    let endedAt: number | undefined;
    const grow = () => {
      const before = record('layout:before');
      yBeforeLayout = before.y;
      preceding.style.minHeight = `${height + 350}px`;
      shifted = true;
      const after = record('layout:after');
      anchor.dataset['layoutShift'] = String(after.top - before.top);
    };
    const resize = new ResizeObserver(() => {
      if (!shifted || preceding.getBoundingClientRect().height !== height + 350) return;
      resize.disconnect();
      resizeDelivered = true;
      record('resize-delivered');
    });
    resize.observe(preceding);
    document.addEventListener('scroll', () => record('scroll'), true);
    document.addEventListener('scroll', () => {
      if (!moving) {
        if (scrollY === startY || !location.hash.endsWith('#projekt-8')) return;
        moving = true;
        record('first-scroll');
      }
      endedAt = undefined;
      if (phase !== 'during' || shifted) return;
      const top = anchor.getBoundingClientRect().top;
      if (top < innerHeight && top > readingLine + 10) grow();
    });
    document.addEventListener(
      'scrollend',
      () => {
        if (!moving) return;
        const entry = record('scrollend');
        endedAt = entry.y;
        if (phase === 'after' && !shifted && Math.abs(entry.top - readingLine) < 0.5) {
          requestAnimationFrame(grow);
        }
      },
      true,
    );

    let quietFrames = 0;
    const settle = () => {
      const quiet =
        (resizeDelivered || phase === 'none' || (phase === 'after-spy' && !shifted)) &&
        endedAt === scrollY &&
        !directive.smoothNavigation &&
        !directive.pendingDestination &&
        !directive.pendingLayoutPreservation &&
        directive.layoutCorrectionFrameId === undefined &&
        (directive.timer === undefined || directive.timer === firedTimer);
      quietFrames = quiet ? quietFrames + 1 : 0;
      if (quietFrames < 2) {
        requestAnimationFrame(settle);
      } else if (phase === 'after-spy' && !shifted) {
        record('spy-settled:before-layout');
        grow();
        quietFrames = 0;
        requestAnimationFrame(settle);
      } else {
        const settled = record('settled');
        anchor.dataset['layoutFinalTop'] = String(settled.top);
        anchor.dataset['layoutScrollDelta'] = String(settled.y - yBeforeLayout);
      }
    };
    record('ready');
    requestAnimationFrame(settle);
    return { original, effective };
  }, settings);
}

for (const phase of ['during', 'after', 'none', 'after-spy'] as const) {
  for (const preserve of phase === 'none' || phase === 'after-spy' ? [false] : [false, true]) {
    test(`layout diagnostic: ${phase} native scroll, preserve ${preserve ? 'on' : 'off'}`, async ({
      page,
      browser,
      browserName,
    }, testInfo) => {
      test.skip(browserName !== 'chromium', 'Exercises Chromium native fragment scrolling.');
      const { sectionUrl, target, readingLine, requestSection } = await nativeSmoothFragment(page, {
        startAnchor: 'projekt-1',
      });
      const options = await traceNativeLayout(target, { readingLine, preserve, phase });
      const entries = await page.evaluate(() => history.length);
      try {
        expect(options.original.preserveOnLayoutChange).toBe(false);
        expect(options.effective).toEqual({
          ...options.original,
          preserveOnLayoutChange: preserve,
        });
        await requestSection();
        if (phase === 'after') {
          await expect(target).toHaveAttribute('data-completion-scroll', /^[1-9]\d*$/);
        }
        if (phase !== 'none') await expect(target).toHaveAttribute('data-layout-shift', '350');
        await expect(target).toHaveAttribute('data-layout-final-top', /.+/);
        await test.step('Check the final scroll position', async () => {
          const finalTop = Number(await target.getAttribute('data-layout-final-top'));
          if ((phase === 'after' || phase === 'after-spy') && !preserve) {
            await expect.soft(target).toHaveAttribute('data-layout-scroll-delta', '0');
            expect.soft(finalTop).toBeCloseTo(readingLine + 350, 0);
          } else {
            expect.soft(finalTop).toBeCloseTo(readingLine, 0);
          }
        });
        await test.step('Check the requested section, query and history entry', async () => {
          await expect(page).toHaveURL(sectionUrl);
          expect(await page.evaluate(() => history.length)).toBe(entries + 1);
          if (phase === 'after') {
            expect(await page.evaluate(() => JSON.stringify(history.state))).toBe(
              await target.getAttribute('data-history-at-completion'),
            );
          }
        });
      } finally {
        const trace: unknown = JSON.parse((await target.getAttribute('data-layout-trace')) ?? '[]');
        await testInfo.attach('layout-timeline', {
          contentType: 'application/json',
          body: JSON.stringify({ chromium: browser.version(), readingLine, options, trace }),
        });
      }
    });
  }
}

test('lets the user scroll back to the top during native fragment scrolling', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'Exercises Chromium native fragment scrolling.');
  const { target, requestSection } = await nativeSmoothFragment(page, { startAnchor: 'projekt-1' });
  await target.evaluate((anchor) => {
    const start = scrollY;
    const onScroll = () => {
      if (scrollY < start + 50 || anchor.getBoundingClientRect().top < innerHeight) return;
      document.removeEventListener('scroll', onScroll);
      anchor.dataset['scrollStarted'] = 'true';
    };
    document.addEventListener('scroll', onScroll);
    document.addEventListener(
      'wheel',
      (event) => {
        if (
          event.isTrusted &&
          event.deltaY < 0 &&
          anchor.getBoundingClientRect().top > innerHeight
        ) {
          anchor.dataset['interruptedBeforeArrival'] = 'true';
        }
      },
      { once: true, passive: true },
    );
  });
  await page.mouse.move(800, 500);
  await requestSection();
  await expect(target).toHaveAttribute('data-scroll-started', 'true');
  await page.mouse.wheel(0, -10000);
  await expect(target).toHaveAttribute('data-interrupted-before-arrival', 'true');
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
  await page.waitForTimeout(SETTLE);
  expect(await page.evaluate(() => scrollY)).toBe(0);
});

test('yields to a single wheel notch without jumping to either end of the document', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'Exercises Chromium native fragment scrolling.');
  const { target, requestSection } = await nativeSmoothFragment(page, { startAnchor: 'projekt-1' });
  await page.mouse.move(800, 500);
  const start = await page.evaluate(() => scrollY);
  await target.evaluate((anchor) => {
    let wheelY: number | undefined;
    document.addEventListener(
      'wheel',
      (event) => {
        if (
          event.isTrusted &&
          event.deltaY < 0 &&
          anchor.getBoundingClientRect().top > innerHeight
        ) {
          wheelY = scrollY;
        }
      },
      { once: true, passive: true },
    );
    document.addEventListener('scrollend', () => {
      if (wheelY !== undefined && scrollY < wheelY) {
        anchor.dataset['wheelTravel'] = String(wheelY - scrollY);
      }
    });
  });

  await requestSection();
  await page.waitForFunction((startY) => scrollY >= startY + 150, start);
  await page.mouse.wheel(0, -120);
  await expect(target).toHaveAttribute('data-wheel-travel', /.+/);
  expect(Number(await target.getAttribute('data-wheel-travel'))).toBeLessThanOrEqual(121);
  const finalY = await page.evaluate(() => scrollY);
  expect(finalY).toBeGreaterThan(0);
  await page.waitForTimeout(SETTLE);
  expect(await page.evaluate(() => scrollY)).toBe(finalY);
});

test('leaves a newer fragment navigation in control while the native animation is moving', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'Exercises the Chromium native fragment scroll race.');
  const { target, readingLine, top, requestSection } = await nativeSmoothFragment(page);
  const next = '/#/master-detail?keep=next#projekt-9';
  await target.evaluate(
    (anchor, { offset, hash }) => {
      const start = anchor.getBoundingClientRect().top;
      const onScroll = () => {
        const current = anchor.getBoundingClientRect().top;
        if (current <= start + 4 || current >= offset - 4) return;
        document.removeEventListener('scroll', onScroll);
        location.hash = hash;
      };
      document.addEventListener('scroll', onScroll);
    },
    { offset: readingLine, hash: next.slice(1) },
  );

  await requestSection();
  await expect(page).toHaveURL(next);
  await expect.poll(() => top('projekt-9')).toBeCloseTo(readingLine, 0);
  await page.waitForTimeout(SETTLE);
  await expect(page).toHaveURL(next);
  expect(await top('projekt-9')).toBeCloseTo(readingLine, 0);
});

test('realigns to the measured sticky offset and leaves an immediate next navigation intact', async ({
  page,
}) => {
  const base = '/#/master-detail?keep=yes';
  const section = 'projekt-8';
  const nested = 'projekt-8-description';
  const next = '/#/master-detail?keep=next#projekt-9';
  await page.goto(`${base}#${section}`);
  await page
    .locator(`#${section} h3`)
    .first()
    .evaluate((heading, id) => (heading.id = id), nested);
  const layout = page.locator('.portfolio-layout');
  const readingLine = await layout.evaluate((el) =>
    Number.parseFloat(getComputedStyle(el).getPropertyValue('--header-offset')),
  );
  expect(readingLine).toBeGreaterThan(16);
  const distanceToReadingLine = (id: string) =>
    page
      .locator(`#${id}`)
      .evaluate((el, offset) => Math.abs(el.getBoundingClientRect().top - offset), readingLine);

  await page.goto(`${base}#${nested}`);
  await expect.poll(() => distanceToReadingLine(nested)).toBeLessThan(1);
  await layout.evaluate(
    (el, { section, next, readingLine }) => {
      const target = document.getElementById(section)!;
      const preceding = document.getElementById('projekt-7')!;
      document.documentElement.style.overflowAnchor = 'none';
      const onScroll = () => {
        if (!location.hash.endsWith(`#${section}`)) return;
        if (!el.hasAttribute('data-shifted')) {
          const before = target.getBoundingClientRect().top;
          preceding.style.minHeight = `${preceding.getBoundingClientRect().height + 2}px`;
          el.setAttribute('data-initial-offset', String(before));
          el.setAttribute('data-layout-shift', String(target.getBoundingClientRect().top - before));
          el.setAttribute('data-shifted', '');
        } else if (Math.abs(target.getBoundingClientRect().top - readingLine) < 1) {
          document.removeEventListener('scroll', onScroll, true);
          el.setAttribute('data-realized-offset', String(target.getBoundingClientRect().top));
          location.hash = next.slice(1);
        }
      };
      document.addEventListener('scroll', onScroll, true);
    },
    { section, next, readingLine },
  );
  await page.goto(`${base}#${section}`);
  await expect(layout).toHaveAttribute('data-layout-shift', '2');
  await expect(layout).toHaveAttribute('data-realized-offset', /.+/);
  const initialOffset = Number(await layout.getAttribute('data-initial-offset'));
  const realizedOffset = Number(await layout.getAttribute('data-realized-offset'));
  // Check the library's alignment tolerance separately from the exact correction of the shift.
  expect(Math.abs(realizedOffset - readingLine)).toBeLessThan(1);
  expect(realizedOffset).toBe(initialOffset);
  await expect(page).toHaveURL(next);
  await expect.poll(() => distanceToReadingLine('projekt-9')).toBeLessThan(1);
  const state = await page.evaluate(() => JSON.stringify(history.state));
  await page.waitForTimeout(SETTLE);
  await expect(page).toHaveURL(next);
  await expect.poll(() => distanceToReadingLine('projekt-9')).toBeLessThan(1);
  expect(await page.evaluate(() => JSON.stringify(history.state))).toBe(state);

  await page.goBack();
  await expect(page).toHaveURL(`${base}#${section}`);
  await page.goForward();
  await expect(page).toHaveURL(next);
});

test('releases the destination when the user scrolls', async ({ page }) => {
  await page.goto('/#/destinations#ziel-ende');
  await atScrollEnd(page);
  await page.locator('.viewport').hover();
  await page.mouse.wheel(0, -900);
  await expect.poll(() => fragment(page)).not.toBe('ziel-ende');
});

test('suspendPublication pauses URL updates until resumed', async ({ page }) => {
  await page.goto('/#/destinations#ziel-einleitung');
  await aligned(page, '#ziel-einleitung', '.viewport');
  const pause = page.getByRole('checkbox', { name: /Pause URL publication/ });

  await pause.check();
  await placeAnchor(page, '#ziel-projekte', '.viewport', 0);
  await page.waitForTimeout(SETTLE);
  await expect(page).toHaveURL(/#ziel-einleitung$/);

  await pause.uncheck();
  await page.locator('.viewport').evaluate((el) => el.scrollBy({ top: -4, behavior: 'instant' }));
  // Scrolled by the user, the tall section yields to its fully visible nested anchor.
  await expect(page).toHaveURL(/#ziel-projekte-liste$/);
});

test('discardPendingPublication drops an update scheduled by an earlier scroll', async ({
  page,
}) => {
  await page.goto('/#/destinations#ziel-einleitung');
  await aligned(page, '#ziel-einleitung', '.viewport');
  // Discard right after the scroll spy scheduled its publication for this scroll event.
  await page.locator('.viewport').evaluate((viewport) => {
    viewport.addEventListener(
      'scroll',
      () =>
        Array.from(document.querySelectorAll('button'))
          .find((button) => button.textContent?.includes('Discard pending update'))!
          .click(),
      { once: true },
    );
    const target = viewport.querySelector<HTMLElement>('#ziel-projekte')!;
    viewport.scrollBy({
      top: target.getBoundingClientRect().top - viewport.getBoundingClientRect().top,
      behavior: 'instant',
    });
  });
  await expect(page.getByLabel('Publication result')).toHaveText('Pending URL update discarded.');
  await page.waitForTimeout(SETTLE);

  await expect(page).toHaveURL(/#ziel-einleitung$/);
});

for (const { protect, back } of [
  { protect: true, back: 'ziel-einleitung' },
  { protect: false, back: 'ziel-projekte-liste' },
]) {
  test(`overlay flow ${protect ? 'with' : 'without'} suspendPublication returns Back to ${back}`, async ({
    page,
  }) => {
    await page.goto('/#/destinations#ziel-einleitung');
    await aligned(page, '#ziel-einleitung', '.viewport');
    const protection = page.getByRole('checkbox', { name: /Protect with/ });
    if (!protect) await protection.uncheck();
    const history = await page.evaluate(() => window.history.length);

    await page.getByRole('button', { name: 'Open contact via overlay' }).click();
    await expect(page).toHaveURL(/#ziel-kontakt$/);
    await expect(page.getByRole('button', { name: 'Open contact via overlay' })).toBeEnabled();
    expect(await page.evaluate(() => window.history.length)).toBe(history + 1);

    await page.goBack();
    await expect.poll(() => fragment(page)).toBe(back);
  });
}
