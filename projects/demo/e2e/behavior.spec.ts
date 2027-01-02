import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { test, aligned, atOffset, pausePageClock, placeAnchor } from './fixtures';

function demoRouteUrl(url: string): URL {
  return new URL(new URL(url).hash.slice(1), url);
}

const listLoadDelay = 1200;

async function openPendingList(page: Page) {
  await pausePageClock(page);
  await page.goto(`/#/navigation?delay=${listLoadDelay}#eintrag-4`);

  const loading = page.getByRole('status').filter({ hasText: 'Loading…' });
  await expect
    .poll(async () => {
      await page.clock.runFor(16);
      return loading.isVisible();
    })
    .toBe(true);
  await expect(page.locator('#eintrag-4')).not.toBeAttached();
  return loading;
}

for (const { behavior, cssSmooth, reducedMotion } of [
  { behavior: 'smooth', cssSmooth: false, reducedMotion: 'no-preference' as const },
  { behavior: 'instant', cssSmooth: true, reducedMotion: 'no-preference' as const },
  { behavior: 'auto', cssSmooth: false, reducedMotion: 'no-preference' as const },
  { behavior: 'auto', cssSmooth: true, reducedMotion: 'no-preference' as const },
  { behavior: 'auto', cssSmooth: true, reducedMotion: 'reduce' as const },
]) {
  test(`document ${behavior} scrolling (CSS smooth: ${cssSmooth}, motion: ${reducedMotion}) has the expected animation and keeps the page stationary`, async ({
    page,
  }) => {
    const offset = 20;
    await page.emulateMedia({ reducedMotion });
    await page.goto('/#/document');
    await page.getByText('Options', { exact: true }).click();
    await page.getByLabel('Scroll behavior').selectOption(behavior);
    await page.getByLabel('Top offset').selectOption(String(offset));
    await page.getByText('Options', { exact: true }).click();
    const viewport = page.locator('.viewport');
    await viewport.evaluate((el, smooth) => {
      el.style.scrollBehavior = smooth ? 'smooth' : 'auto';
    }, cssSmooth);
    // Keep the navigation and the viewport visible so Playwright need not scroll the page.
    await page.evaluate(() => window.scrollTo(0, 0));
    const outerPosition = await page.evaluate(() => window.scrollY);
    const action = page.getByRole('button', { name: 'kapitel-4', exact: true });
    await action.evaluate((button, topOffset) => {
      const scroller = document.querySelector<HTMLElement>('.viewport')!;
      const anchor = document.querySelector('#kapitel-4')!;
      // Start sampling before the click handler, not during earlier setup scrolls.
      button.addEventListener(
        'click',
        () => {
          const start = scroller.scrollTop;
          const target =
            start +
            anchor.getBoundingClientRect().top -
            scroller.getBoundingClientRect().top -
            scroller.clientTop -
            topOffset;
          const samples = [start];
          const sample = () => {
            samples.push(scroller.scrollTop);
            frame = requestAnimationFrame(sample);
          };
          let frame = requestAnimationFrame(sample);
          const onScrollEnd = () => {
            if (scroller.scrollTop === start || Math.abs(scroller.scrollTop - target) >= 2) return;
            cancelAnimationFrame(frame);
            scroller.removeEventListener('scrollend', onScrollEnd);
            samples.push(scroller.scrollTop);
            scroller.dataset['scrollSamples'] = samples.join(',');
          };
          scroller.addEventListener('scrollend', onScrollEnd);
        },
        { capture: true, once: true },
      );
    }, offset);
    await action.click();
    await atOffset(page, '#kapitel-4', '.viewport', offset);
    await expect(viewport).toHaveAttribute('data-scroll-samples', /,/);
    await expect(page).toHaveURL(/#kapitel-4$/);
    const samples = (await viewport.getAttribute('data-scroll-samples'))!.split(',').map(Number);
    const [start] = samples;
    const target = samples[samples.length - 1];
    expect(target).toBeGreaterThan(start);
    const intermediate = [...new Set(samples)].filter((value) => value > start && value < target);
    if (behavior === 'smooth' || (behavior === 'auto' && cssSmooth)) {
      expect(intermediate.length).toBeGreaterThan(1);
      expect(intermediate.some((value) => value > start + 2 && value < target - 2)).toBe(true);
    } else {
      expect(intermediate).toEqual([]);
    }
    expect(await page.evaluate(() => window.scrollY)).toBe(outerPosition);
  });
}

for (const { behavior, cssSmooth, reducedMotion } of [
  { behavior: 'instant', cssSmooth: false, reducedMotion: 'no-preference' as const },
  { behavior: 'smooth', cssSmooth: false, reducedMotion: 'no-preference' as const },
  { behavior: 'auto', cssSmooth: true, reducedMotion: 'no-preference' as const },
  { behavior: 'auto', cssSmooth: true, reducedMotion: 'reduce' as const },
]) {
  test(`keyboard focus transfer follows ${behavior} scrolling with ${reducedMotion} motion and keeps the outer page stationary`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion });
    await page.goto('/#/document');
    if (behavior !== 'instant') {
      await page.getByText('Options', { exact: true }).click();
      await page.getByLabel('Scroll behavior').selectOption(behavior);
      await page.getByText('Options', { exact: true }).click();
    }
    await page.locator('.viewport').evaluate((el, smooth) => {
      el.style.scrollBehavior = smooth ? 'smooth' : 'auto';
    }, cssSmooth);

    const action = page.getByRole('button', { name: 'Jump to Chapter 3' });
    const target = page.locator('#kapitel-3');
    await target.evaluate((el) => {
      el.addEventListener(
        'focus',
        () => {
          const viewport = document.querySelector<HTMLElement>('.viewport')!;
          const top =
            el.getBoundingClientRect().top -
            viewport.getBoundingClientRect().top -
            viewport.clientTop;
          el.setAttribute('data-focus-aligned', String(Math.abs(top) < 1));
        },
        { once: true },
      );
    });
    await action.focus();
    const outerPosition = await page.evaluate(() => window.scrollY);
    await action.press('Enter');
    await expect(page.getByRole('status', { name: 'Scroll result' })).toHaveText(
      'Scrolling initiated; focus transfer requested.',
    );
    await expect(target).toBeFocused();
    await expect(target).toHaveAttribute('data-focus-aligned', 'true');
    await atOffset(page, '#kapitel-3', '.viewport', 0);
    await expect(page).toHaveURL(/#kapitel-3$/);
    expect(await page.evaluate(() => window.scrollY)).toBe(outerPosition);

    await action.focus();
    await action.press('Enter');
    await expect(target).toBeFocused();
    await expect(page).toHaveURL(/#kapitel-3$/);
    expect(await page.evaluate(() => window.scrollY)).toBe(outerPosition);

    if (reducedMotion === 'reduce') {
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    }
  });
}

test('keyboard and pointer handoff cancel a pending smooth focus transfer', async ({ page }) => {
  await page.goto('/#/document');
  await page.getByText('Options', { exact: true }).click();
  await page.getByLabel('Scroll behavior').selectOption('smooth');
  await page.getByText('Options', { exact: true }).click();
  const chapterAction = page.getByRole('button', { name: 'Jump to Chapter 3' });
  const appendixAction = page.getByRole('button', { name: 'Jump to Appendix' });

  const keyboardScrollEnd = page
    .locator('.viewport')
    .evaluate(
      (el) =>
        new Promise<void>((resolve) =>
          el.addEventListener('scrollend', () => resolve(), { once: true }),
        ),
    );
  await chapterAction.focus();
  await chapterAction.press('Enter');
  await page.keyboard.press('Tab');
  await expect(appendixAction).toBeFocused();
  await keyboardScrollEnd;
  await expect(appendixAction).toBeFocused();

  await page.locator('.viewport').evaluate((el) => {
    el.style.scrollBehavior = 'auto';
    el.scrollTop = 0;
    el.style.scrollBehavior = 'smooth';
  });
  const pointerScrollEnd = page
    .locator('.viewport')
    .evaluate(
      (el) =>
        new Promise<void>((resolve) =>
          el.addEventListener('scrollend', () => resolve(), { once: true }),
        ),
    );
  await chapterAction.focus();
  await chapterAction.press('Enter');
  await appendixAction.click();
  await pointerScrollEnd;
  await expect(appendixAction).toBeFocused();
  await expect(page.getByRole('status', { name: 'Scroll result' })).toHaveText(
    'Scrolling was not initiated; focus transfer was requested if the target is eligible.',
  );
});

test('smooth focus transfer ignores a target removed before scroll completion', async ({
  page,
}) => {
  await page.goto('/#/document');
  await page.getByText('Options', { exact: true }).click();
  await page.getByLabel('Scroll behavior').selectOption('smooth');
  await page.getByText('Options', { exact: true }).click();
  const action = page.getByRole('button', { name: 'Jump to Chapter 3' });
  const target = page.locator('#kapitel-3');

  const scrollEnd = page
    .locator('.viewport')
    .evaluate(
      (el) =>
        new Promise<void>((resolve) =>
          el.addEventListener('scrollend', () => resolve(), { once: true }),
        ),
    );
  await action.focus();
  await action.press('Enter');
  await target.evaluate((el) => el.remove());
  await scrollEnd;
  await expect(target).toHaveCount(0);
  await expect(action).toBeFocused();
});

for (const { name, top, height, edges, skipped } of [
  {
    name: 'fully visible',
    top: 100,
    height: 280,
    edges: [true, true],
    skipped: ['top', 'full', 'always'],
  },
  {
    name: 'only top visible',
    top: 350,
    height: 280,
    edges: [true, false],
    skipped: ['top', 'always'],
  },
  {
    name: 'only bottom visible',
    top: -100,
    height: 280,
    edges: [false, true],
    skipped: ['always'],
  },
  { name: 'below viewport', top: 500, height: 280, edges: [false, false], skipped: [] },
  { name: 'above viewport', top: -350, height: 280, edges: [false, false], skipped: [] },
  {
    name: 'both edges outside viewport',
    top: -50,
    height: 600,
    edges: [false, false],
    skipped: [],
  },
]) {
  for (const mode of ['none', 'top', 'full', 'always']) {
    test(`visibility modes: ${name}, mode ${mode}`, async ({ page }) => {
      await page.goto('/#/document');
      const options = page.getByText('Options', { exact: true });
      await options.click();
      await page.getByLabel('Skip scrolling').selectOption(mode);
      await options.click();

      const viewport = page.locator('.viewport');
      const target = page.locator('#kapitel-3');
      await target.evaluate((el, size) => (el.style.minHeight = `${size}px`), height);
      await placeAnchor(page, '#kapitel-3', '.viewport', top);
      const { scrollTop, visibleEdges } = await viewport.evaluate((el) => {
        const rect = el.querySelector('#kapitel-3')!.getBoundingClientRect();
        const top = el.getBoundingClientRect().top + el.clientTop;
        const bottom = top + el.clientHeight;
        const isVisible = (edge: number) => edge >= top && edge <= bottom;
        return {
          scrollTop: el.scrollTop,
          visibleEdges: [isVisible(rect.top), isVisible(rect.bottom)],
        };
      });
      expect(visibleEdges, 'Target edges visible inside the scrollport before clicking').toEqual(
        edges,
      );

      await page.getByRole('button', { name: 'kapitel-3', exact: true }).click();
      const result = page.getByRole('status', { name: 'Scroll result' });
      if (skipped.includes(mode)) {
        await expect(result).toContainText('skipped');
        expect(await viewport.evaluate((el) => el.scrollTop)).toBe(scrollTop);
      } else {
        await expect(result).toHaveText('Scrolling initiated.');
        await aligned(page, '#kapitel-3', '.viewport');
        expect(await viewport.evaluate((el) => el.scrollTop)).not.toBe(scrollTop);
      }
    });
  }
}

test('scroll spy debounces a burst, uses the final anchor and reacts to a changed delay', async ({
  page,
}) => {
  await page.goto('/#/document?keep=yes');
  await page.getByText('Options', { exact: true }).click();
  await page.getByLabel('Scroll-spy delay').selectOption('1000');
  await page.clock.install();
  const history = await page.evaluate(() => window.history.length);
  await placeAnchor(page, '#kapitel-3', '.viewport', 0);
  await page.clock.runFor(400);
  await expect(page.locator('main output')).toHaveText('');
  await placeAnchor(page, '#kapitel-4', '.viewport', 0);
  await page.clock.runFor(500);
  await expect(page.locator('main output')).toHaveText('');
  await page.clock.runFor(550);
  await expect(page).toHaveURL(/keep=yes#kapitel-4$/);
  await expect(page.locator('main output')).toHaveText('kapitel-4');
  await page.getByLabel('Scroll-spy delay').selectOption('0');
  await placeAnchor(page, '#kapitel-2', '.viewport', 0);
  await page.clock.runFor(50);
  await expect(page).toHaveURL(/keep=yes#kapitel-2$/);
  expect(await page.evaluate(() => window.history.length)).toBe(history);
});

test('prefix filtering excludes a closer intermediate anchor and can be disabled at runtime', async ({
  page,
}) => {
  await page.goto('/#/document');
  await page.getByText('Options', { exact: true }).click();
  await page.getByLabel('Scroll-spy delay').selectOption('0');
  await placeAnchor(page, '#zwischen-kapitel-3', '.viewport', 0);
  await expect(page).toHaveURL(/#kapitel-4$/);
  await page.getByLabel('Only consider chapter anchors').uncheck();
  await expect(page).toHaveURL(/#zwischen-kapitel-3$/);
});

test('anchor selection strategy options switch between prefixes and explicit-only mode while excluding generated Material IDs', async ({
  page,
}) => {
  await page.goto('/#/document');
  await page.getByText('Options', { exact: true }).click();
  await page.getByLabel('Scroll-spy delay').selectOption('0');

  // Verify Angular Material input is rendered with an ID
  const matInput = page.locator('.demo-material-form input');
  await expect(matInput).toBeVisible();
  const matId = await matInput.getAttribute('id');
  expect(matId).toBeTruthy();

  // Positioning the generated input must not discover matId as anchor in prefix mode; an eligible section is selected instead
  await placeAnchor(page, `#${matId}`, '.viewport', 0);
  await expect(page).toHaveURL(/#kapitel-3$/);
  await expect(page.locator('main output')).toHaveText('kapitel-3');

  // In default single prefix mode: explicit marker spezial-notiz is eligible
  await page.getByRole('button', { name: 'spezial-notiz', exact: true }).click();
  await aligned(page, '#spezial-notiz', '.viewport');
  await expect(page).toHaveURL(/#spezial-notiz$/);

  // Switch to multi-prefix mode: anhang-detail is now eligible
  await page.getByLabel('Anchor selection').selectOption('multi-prefix');
  await page.getByRole('button', { name: 'anhang-detail', exact: true }).click();
  await aligned(page, '#anhang-detail', '.viewport');
  await expect(page).toHaveURL(/#anhang-detail$/);

  // Switch to explicit-only mode: only explicit scrollAnchor markers are eligible (kapitel-4 is ignored)
  await page.getByLabel('Anchor selection').selectOption('explicit');
  await page.getByRole('button', { name: 'kapitel-4', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Scroll result' })).toContainText(
    'Scrolling skipped',
  );

  // Positioning the generated input in explicit mode must not select matId; the only explicit marker spezial-notiz is selected
  await placeAnchor(page, `#${matId}`, '.viewport', 0);
  await expect(page).toHaveURL(/#spezial-notiz$/);
  await expect(page.locator('main output')).toHaveText('spezial-notiz');

  // Explicit target works in explicit mode
  await page.getByRole('button', { name: 'spezial-notiz', exact: true }).click();
  await aligned(page, '#spezial-notiz', '.viewport');
  await expect(page).toHaveURL(/#spezial-notiz$/);
});

test('wheel and keyboard scroll the document container and synchronize its anchor', async ({
  page,
}) => {
  await page.goto('/#/document');
  await page.getByText('Options', { exact: true }).click();
  await page.getByLabel('Scroll-spy delay').selectOption('0');
  await page.locator('.viewport').hover();
  const outerPosition = await page.evaluate(() => window.scrollY);
  await page.mouse.wheel(0, 280);
  await expect
    .poll(() => page.locator('.viewport').evaluate((el) => el.scrollTop))
    .toBeGreaterThan(200);
  await expect(page).toHaveURL(/#kapitel-2$/);
  expect(await page.evaluate(() => window.scrollY)).toBe(outerPosition);
  // Explicit focus makes keyboard ownership unambiguous across browser engines.
  await page.locator('.viewport').evaluate((el) => {
    el.setAttribute('tabindex', '0');
    (el as HTMLElement).focus({ preventScroll: true });
  });
  await page.keyboard.press('Home');
  await expect.poll(() => page.locator('.viewport').evaluate((el) => el.scrollTop)).toBe(0);
  await expect(page).toHaveURL(/#kapitel-1$/);
  expect(await page.evaluate(() => window.scrollY)).toBe(outerPosition);
});

test('drawer scroll spy responds to wheel input independently of navigation buttons', async ({
  page,
}) => {
  await page.goto('/#/drawer#antrag-card-4');
  await aligned(page, '#antrag-card-4', 'mat-drawer-content');
  await page.locator('mat-drawer-content').hover();
  const outerPosition = await page.evaluate(() => window.scrollY);
  const drawerPosition = await page.locator('mat-drawer').evaluate((el) => el.scrollTop);
  await page.mouse.wheel(0, 280);
  await expect
    .poll(() => page.locator('mat-drawer-content').evaluate((el) => el.scrollTop))
    .toBeGreaterThan(1000);
  await expect(page).toHaveURL(/#antrag-card-5$/);
  expect(await page.evaluate(() => window.scrollY)).toBe(outerPosition);
  expect(await page.locator('mat-drawer').evaluate((el) => el.scrollTop)).toBe(drawerPosition);
});

test('navigation options changed through the UI preserve query parameters and history', async ({
  page,
}) => {
  await page.goto('/#/navigation?keep=yes#eintrag-4');
  await aligned(page, '#eintrag-4', '.viewport');
  const history = await page.evaluate(() => window.history.length);
  await page.getByText('Options', { exact: true }).click();
  await page.getByLabel('Scroll behavior').selectOption('smooth');
  await page.getByLabel('Top offset').selectOption('64');
  await expect.poll(() => demoRouteUrl(page.url()).searchParams.get('offset')).toBe('64');
  expect(demoRouteUrl(page.url()).searchParams.get('scroll')).toBe('smooth');
  expect(demoRouteUrl(page.url()).searchParams.get('keep')).toBe('yes');
  expect(demoRouteUrl(page.url()).hash).toBe('#eintrag-4');
  expect(await page.evaluate(() => window.history.length)).toBe(history);
  await page.getByRole('link', { name: 'Details for 4', exact: true }).click();
  await page.getByRole('link', { name: 'Back to list', exact: true }).click();
  await atOffset(page, '#eintrag-4', '.viewport', 64);
  await page.reload();
  await atOffset(page, '#eintrag-4', '.viewport', 64);
});

test('scrolling does not cancel a detail navigation delayed by the leave guard', async ({
  page,
}) => {
  await page.goto('/#/navigation?leaveDelay=1000');
  await expect(page.locator('#eintrag-3')).toBeAttached();
  await page.clock.install();
  await page.locator('.viewport').hover();
  await page.mouse.wheel(0, 620);
  await page.getByRole('link', { name: 'Details for 3', exact: true }).click({ timeout: 500 });
  await page.clock.runFor(1000);

  await expect(page.getByRole('heading', { name: 'Details for 3' })).toBeVisible();
  await expect(page.getByLabel('Aborted navigation count')).toHaveText('0');
});

test('scrolling does not cancel navigation while the lazy route is loading', async ({ page }) => {
  await page.goto('/#/document');
  await page.clock.install();
  await page.locator('.viewport').hover();
  await page.mouse.wheel(0, 620);
  await page.getByRole('link', { name: 'Open delayed lazy page' }).click();
  await page.clock.runFor(1000);

  await expect(page.getByRole('heading', { name: 'Slow lazy page loaded' })).toBeVisible();
  await expect(page.getByLabel('Aborted navigation count')).toHaveText('0');
});

test('initial restoration waits for loading and does not repeat after a later reload', async ({
  page,
}) => {
  const loading = await openPendingList(page);
  expect(await page.locator('.viewport').evaluate((el) => el.scrollTop)).toBe(0);

  await page.clock.runFor(listLoadDelay + 100);
  await expect(loading).toBeHidden();
  await aligned(page, '#eintrag-4', '.viewport');
  await placeAnchor(page, '#eintrag-6', '.viewport', 0);
  await expect
    .poll(async () => {
      await page.clock.runFor(100);
      return demoRouteUrl(page.url()).hash;
    })
    .toBe('#eintrag-6');

  await page.getByText('Loading behavior', { exact: true }).click();
  await page.getByRole('button', { name: 'Reload list' }).click();
  await page.clock.runFor(100);
  await expect(loading).toBeVisible();
  await page.clock.runFor(listLoadDelay + 100);
  await expect(loading).toBeHidden();
  await aligned(page, '#eintrag-6', '.viewport');
  await expect(page).toHaveURL(/#eintrag-6$/);
});

test('leaving a pending load prevents stale scrolling and URL updates', async ({ page }) => {
  await page.goto('/#/navigation?delay=1200#eintrag-4');
  await expect(page.locator('p[role="status"]')).toHaveText('Loading…');
  // Retain the old DOM node to dispatch events after its directive has been destroyed.
  const oldViewport = await page.locator('.viewport').elementHandle();
  await page
    .getByRole('navigation', { name: 'Examples' })
    .getByRole('link', { name: 'Document', exact: true })
    .click();
  await page.getByRole('button', { name: 'kapitel-3', exact: true }).click();
  await aligned(page, '#kapitel-3', '.viewport');
  await expect(page).toHaveURL(/\/document#kapitel-3$/);
  await oldViewport!.evaluate((el) => el.dispatchEvent(new Event('scroll')));
  await page.clock.install();
  await page.clock.runFor(2000);
  await aligned(page, '#kapitel-3', '.viewport');
  await expect(page).toHaveURL(/\/document#kapitel-3$/);
  await expect(page.locator('#eintrag-4')).not.toBeAttached();
  await oldViewport!.dispose();
});

for (const fragment of ['', '#nicht-vorhanden']) {
  test(`navigation handles ${fragment ? 'unknown' : 'missing'} fragments without a scroll or URL rewrite`, async ({
    page,
  }) => {
    await page.goto(`/#/navigation?keep=yes${fragment}`);
    await expect(page.locator('#eintrag-8')).toBeAttached();
    await page.clock.install();
    await page.clock.runFor(1000);
    expect(await page.locator('.viewport').evaluate((el) => el.scrollTop)).toBe(0);
    expect(demoRouteUrl(page.url()).hash).toBe(fragment);
    expect(demoRouteUrl(page.url()).searchParams.get('keep')).toBe('yes');
  });
}

test('an empty loaded list leaves the scroll position and requested fragment untouched', async ({
  page,
}) => {
  await page.goto('/#/navigation?result=empty#eintrag-4');
  await expect(page.locator('p[role="status"]')).toHaveText('No entries.');
  await expect(page.locator('.viewport section')).toHaveCount(0);
  await page.clock.install();
  await page.clock.runFor(1000);
  expect(await page.locator('.viewport').evaluate((el) => el.scrollTop)).toBe(0);
  await expect(page).toHaveURL(/#eintrag-4$/);
});

test('a failed initial load can be retried and then restores the requested anchor', async ({
  page,
}) => {
  await page.goto('/#/navigation?result=error#eintrag-4');
  await expect(page.getByRole('alert')).toContainText('Please try again');
  expect(await page.locator('.viewport').evaluate((el) => el.scrollTop)).toBe(0);
  await page.getByText('Loading behavior', { exact: true }).click();
  await page.getByLabel('Loading result').selectOption('data');
  await page.getByRole('button', { name: 'Reload list' }).click();
  await aligned(page, '#eintrag-4', '.viewport');
  await expect(page.getByRole('alert')).toBeHidden();
  await expect(page).toHaveURL(/#eintrag-4$/);
});

test('first and last anchors respect the scroll limits without fragment oscillation', async ({
  page,
}) => {
  await page.goto('/#/document?keep=yes');
  await page.getByRole('button', { name: 'kapitel-1', exact: true }).click();
  // Container borders account for one pixel; use the same strict tolerance as alignment checks.
  expect(await page.locator('.viewport').evaluate((el) => el.scrollTop)).toBeLessThan(2);
  await page.getByRole('button', { name: 'kapitel-5', exact: true }).click();
  await expect
    .poll(() =>
      page
        .locator('.viewport')
        .evaluate((el) => Math.abs(el.scrollTop - (el.scrollHeight - el.clientHeight))),
    )
    .toBeLessThan(2);
  await expect(page).toHaveURL(/keep=yes#kapitel-5$/);
  const history = await page.evaluate(() => window.history.length);
  await page.clock.install();
  await page.clock.runFor(2000);
  await expect(page).toHaveURL(/keep=yes#kapitel-5$/);
  expect(await page.evaluate(() => window.history.length)).toBe(history);
});

test('wheel scrolling the master-detail page updates the active project without moving the master', async ({
  page,
}) => {
  await page.goto('/#/master-detail#projekt-8');
  await expect
    .poll(() =>
      page
        .locator('#projekt-8')
        .evaluate((el) =>
          Math.abs(
            el.getBoundingClientRect().top -
              document.querySelector('.portfolio-header')!.getBoundingClientRect().bottom -
              16,
          ),
        ),
    )
    .toBeLessThan(3);
  await page.locator('#projekt-8').hover();
  const masterPosition = await page.locator('.portfolio-master').evaluate((el) => el.scrollTop);
  const documentPosition = await page.evaluate(() => window.scrollY);
  await page.mouse.wheel(0, 220);
  await expect
    .poll(() => page.evaluate(() => window.scrollY))
    .toBeGreaterThan(documentPosition + 100);
  await expect(page).toHaveURL(/#projekt-8$/);
  await expect(page.getByRole('button', { name: 'Project 8', exact: true })).toHaveAttribute(
    'aria-current',
    'true',
  );
  expect(await page.locator('.portfolio-master').evaluate((el) => el.scrollTop)).toBe(
    masterPosition,
  );
  await page.mouse.wheel(0, 300);
  await expect(page).toHaveURL(/#projekt-9$/);
  await expect(page.getByRole('button', { name: 'Project 9', exact: true })).toHaveAttribute(
    'aria-current',
    'true',
  );
});

test('reading within a section taller than the viewport keeps that section active when its heading leaves view and only changes when the next section crosses the activation boundary', async ({
  page,
}) => {
  await page.goto('/#/master-detail#projekt-2');

  await expect
    .poll(() =>
      page
        .locator('#projekt-2')
        .evaluate((el) =>
          Math.abs(
            el.getBoundingClientRect().top -
              document.querySelector('.portfolio-header')!.getBoundingClientRect().bottom -
              16,
          ),
        ),
    )
    .toBeLessThan(3);
  await expect(page.getByRole('button', { name: 'Project 2', exact: true })).toHaveAttribute(
    'aria-current',
    'true',
  );
  await expect(page).toHaveURL(/#projekt-2$/);

  // Scroll 200px into Project 2 (each section has min-height 440px)
  await page.locator('#projekt-2').hover();
  await page.mouse.wheel(0, 200);

  // Project 2 heading is now above the header, Project 3 heading is still below the header
  await expect
    .poll(() =>
      page
        .locator('#projekt-2')
        .evaluate(
          (el) =>
            el.getBoundingClientRect().top <
            document.querySelector('.portfolio-header')!.getBoundingClientRect().bottom,
        ),
    )
    .toBe(true);
  await expect
    .poll(() =>
      page
        .locator('#projekt-3')
        .evaluate(
          (el) =>
            el.getBoundingClientRect().top >
            document.querySelector('.portfolio-header')!.getBoundingClientRect().bottom + 50,
        ),
    )
    .toBe(true);

  // Active anchor and URL MUST remain project-2
  await expect(page).toHaveURL(/#projekt-2$/);
  await expect(page.getByRole('button', { name: 'Project 2', exact: true })).toHaveAttribute(
    'aria-current',
    'true',
  );
  await expect(page.getByRole('button', { name: 'Project 3', exact: true })).not.toHaveAttribute(
    'aria-current',
    'true',
  );

  // Now scroll further down so Project 3 heading crosses the header threshold
  await page.mouse.wheel(0, 300);
  await expect
    .poll(() =>
      page
        .locator('#projekt-3')
        .evaluate(
          (el) =>
            el.getBoundingClientRect().top <=
            document.querySelector('.portfolio-header')!.getBoundingClientRect().bottom + 16,
        ),
    )
    .toBe(true);

  // Now Project 3 becomes active
  await expect(page).toHaveURL(/#projekt-3$/);
  await expect(page.getByRole('button', { name: 'Project 3', exact: true })).toHaveAttribute(
    'aria-current',
    'true',
  );

  // Scroll back up into Project 2
  await page.mouse.wheel(0, -300);
  await expect(page).toHaveURL(/#projekt-2$/);
  await expect(page.getByRole('button', { name: 'Project 2', exact: true })).toHaveAttribute(
    'aria-current',
    'true',
  );
});

test('container scrolling activates fully visible sections and retains active reading state when tall', async ({
  page,
}) => {
  await page.goto('/#/document');
  await page.getByText('Options', { exact: true }).click();
  await page.getByLabel('Scroll-spy delay').selectOption('0');

  // Place kapitel-2 inside viewport so it is fully visible below the top edge
  await placeAnchor(page, '#kapitel-2', '.viewport', 40);

  // kapitel-2 is fully contained within the visible container area
  await expect(page).toHaveURL(/#kapitel-2$/);
  await expect(page.locator('main output')).toHaveText('kapitel-2');

  // When sections inside the container are tall (taller than container height), reading fallback keeps section active
  await page.locator('#kapitel-2').evaluate((el) => {
    (el as HTMLElement).style.minHeight = '600px';
  });
  await placeAnchor(page, '#kapitel-2', '.viewport', -100);

  // kapitel-2 heading is scrolled past container top, but kapitel-3 is still below container bottom
  await expect(page).toHaveURL(/#kapitel-2$/);
  await expect(page.locator('main output')).toHaveText('kapitel-2');
});

test('live activation threshold adjustment changes section trigger point', async ({ page }) => {
  await page.goto('/#/document');
  await page.getByText('Options', { exact: true }).click();
  await page.getByLabel('Scroll-spy delay').selectOption('0');

  // Place kapitel-2 at top -200 (scrolled past top) and kapitel-3 at top 250
  // Container height is 480px.
  // With threshold 0% (trigger line = 0px), kapitel-3 (top 250 > 0) is below trigger line, so kapitel-2 is active
  await page.locator('#kapitel-2').evaluate((el) => {
    (el as HTMLElement).style.minHeight = '450px';
  });
  await placeAnchor(page, '#kapitel-2', '.viewport', -200);
  await expect(page).toHaveURL(/#kapitel-2$/);
  await expect(page.locator('main output')).toHaveText('kapitel-2');

  // Now change activation threshold live to 75% (0.75 * 480 = 360px)
  // Since kapitel-3 top (250px) is <= 360px trigger line, kapitel-3 becomes active immediately
  await page.getByLabel('Activation threshold').selectOption('0.75');
  await page.locator('.viewport').dispatchEvent('scroll');

  await expect(page).toHaveURL(/#kapitel-3$/);
  await expect(page.locator('main output')).toHaveText('kapitel-3');
});

test('toggling active zone overlay renders exclusion zones and dynamic trigger badge', async ({
  page,
}) => {
  await page.goto('/#/document');
  await page.getByText('Options', { exact: true }).click();

  // Overlay is initially hidden
  await expect(page.locator('.active-zone-overlay')).toBeHidden();

  // Toggle overlay on
  await page.getByLabel('Show active zone overlay').check();
  await expect(page.locator('.active-zone-overlay')).toBeVisible();
  await expect(page.locator('[data-testid="reading-area-zone"]')).toBeVisible();
  await expect(page.locator('[data-testid="trigger-line"]')).toBeVisible();
  await expect(page.locator('[data-testid="trigger-line-badge"]')).toHaveText('Trigger Line (0%)');

  // Adjust offsets and threshold
  await page.getByLabel('Top offset').selectOption('20');
  await page.getByLabel('Bottom offset').selectOption('48');
  await page.getByLabel('Activation threshold').selectOption('0.5');

  await expect(page.locator('[data-testid="top-exclusion-zone"]')).toContainText(
    'Top Exclusion (20px)',
  );
  await expect(page.locator('[data-testid="bottom-exclusion-zone"]')).toContainText(
    'Bottom Exclusion (48px)',
  );
  await expect(page.locator('[data-testid="trigger-line-badge"]')).toHaveText('Trigger Line (50%)');

  // Navigation buttons still work through the non-blocking overlay
  await page.getByRole('button', { name: 'kapitel-4', exact: true }).click();
  await expect(page).toHaveURL(/#kapitel-4$/);

  // Toggle overlay off
  await page.getByLabel('Show active zone overlay').uncheck();
  await expect(page.locator('.active-zone-overlay')).toBeHidden();
});

test('master-detail supports live active zone overlay and dynamic header offset updates', async ({
  page,
}) => {
  await page.goto('/#/master-detail');
  await page.getByText('Options', { exact: true }).click();

  await page.getByLabel('Show active zone overlay').check();
  await expect(page.locator('.active-zone-overlay')).toBeVisible();
  await expect(page.locator('[data-testid="top-exclusion-zone"]')).toBeVisible();

  // Expanding header dynamically increases measured header height and top exclusion zone
  const initialTopHeight = await page
    .locator('[data-testid="top-exclusion-zone"]')
    .evaluate((el) => el.getBoundingClientRect().height);

  await page.getByRole('button', { name: 'Change header height' }).click();

  await expect
    .poll(async () => {
      const newHeight = await page
        .locator('[data-testid="top-exclusion-zone"]')
        .evaluate((el) => el.getBoundingClientRect().height);
      return newHeight > initialTopHeight;
    })
    .toBe(true);
});

test('user wheel scrolling before delayed data readiness cancels initial restoration', async ({
  page,
}) => {
  await page.goto('/#/navigation?delay=1200#eintrag-4');
  await expect(page.locator('p[role="status"]')).toHaveText('Loading…');
  await page.locator('.viewport').hover();
  await page.mouse.wheel(0, 100);
  await expect(page.locator('p[role="status"]')).toBeHidden();
  await expect(page.locator('#eintrag-4')).toBeAttached();
  await page.waitForTimeout(300);
  const isAligned = await page.locator('#eintrag-4').evaluate((el) => {
    const scroller = document.querySelector('.viewport')!;
    return Math.abs(el.getBoundingClientRect().top - scroller.getBoundingClientRect().top) < 5;
  });
  expect(isAligned).toBe(false);
});

test('user keyboard scrolling before delayed data readiness cancels initial restoration', async ({
  page,
}) => {
  const loading = await openPendingList(page);
  const viewport = page.locator('.viewport');
  const target = page.locator('#eintrag-4');
  await viewport.evaluate((el) => {
    el.tabIndex = 0;
    el.focus({ preventScroll: true });
  });
  await expect(viewport).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(loading).toBeVisible();
  await expect(target).not.toBeAttached();

  await page.clock.runFor(listLoadDelay + 100);
  await expect(loading).toBeHidden();
  await expect(target).toBeAttached();
  await expect(target).not.toBeInViewport();
  expect(await viewport.evaluate((el) => el.scrollTop)).toBe(0);
});

test('typing inside form controls does not cancel pending initial restoration', async ({
  page,
}) => {
  await page.goto('/#/navigation?delay=1200#eintrag-4');
  await expect(page.locator('p[role="status"]')).toHaveText('Loading…');
  // Interact with input inside details
  await page.getByText('Loading behavior', { exact: true }).click();
  await page.getByLabel('Loading delay (ms)').focus();
  await page.keyboard.press('ArrowDown');
  await page.getByLabel('Loading delay (ms)').fill('1200');
  await expect(page.locator('p[role="status"]')).toBeHidden();
  await aligned(page, '#eintrag-4', '.viewport');
});

test('explicit navigation functions normally after user cancellation', async ({ page }) => {
  await page.goto('/#/navigation?delay=1200#eintrag-4');
  await expect(page.locator('p[role="status"]')).toHaveText('Loading…');
  await page.locator('.viewport').hover();
  await page.mouse.wheel(0, 100);
  await expect(page.locator('p[role="status"]')).toBeHidden();
  await expect(page.locator('#eintrag-4')).toBeAttached();
  await page.waitForTimeout(300);

  // Now explicitly navigate to eintrag-2
  await page.locator('.viewport').evaluate((el) => {
    el.scrollTop = 0;
  });
  await placeAnchor(page, '#eintrag-2', '.viewport', 0);
  await expect(page).toHaveURL(/#eintrag-2$/);
});

test('subsequent external router fragment navigation restores target element alignment', async ({
  page,
}) => {
  await page.goto('/#/document#kapitel-1');
  await aligned(page, '#kapitel-1', '.viewport');

  // Navigate to #kapitel-4 via router navigation
  await page.evaluate(() => {
    window.location.hash = '/document#kapitel-4';
  });
  await aligned(page, '#kapitel-4', '.viewport');
  await expect(page).toHaveURL(/#kapitel-4$/);

  // Navigate to #kapitel-2
  await page.evaluate(() => {
    window.location.hash = '/document#kapitel-2';
  });
  await aligned(page, '#kapitel-2', '.viewport');
  await expect(page).toHaveURL(/#kapitel-2$/);
});

test('browser history back and forward navigation automatically restores fragment position', async ({
  page,
}) => {
  await page.goto('/#/document#kapitel-1');
  await aligned(page, '#kapitel-1', '.viewport');

  // Push new fragment to history
  await page.evaluate(() => {
    window.location.hash = '/document#kapitel-3';
  });
  await aligned(page, '#kapitel-3', '.viewport');

  // Browser back
  await page.goBack();
  await aligned(page, '#kapitel-1', '.viewport');
  await expect(page).toHaveURL(/#kapitel-1$/);

  // Browser forward
  await page.goForward();
  await aligned(page, '#kapitel-3', '.viewport');
  await expect(page).toHaveURL(/#kapitel-3$/);
});

test('subsequent navigation during async data loading queues and restores once data is ready', async ({
  page,
}) => {
  await page.goto('/#/navigation?delay=1200#eintrag-1');
  await expect(page.locator('p[role="status"]')).toHaveText('Loading…');

  // Navigate to eintrag-4 while still loading
  await page.evaluate(() => {
    window.location.hash = '/navigation?delay=1200#eintrag-4';
  });

  await expect(page.locator('p[role="status"]')).toBeHidden();
  await expect(page.locator('#eintrag-4')).toBeAttached();
  await aligned(page, '#eintrag-4', '.viewport');
  await expect(page).toHaveURL(/#eintrag-4$/);
});
