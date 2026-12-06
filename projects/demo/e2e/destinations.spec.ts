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

async function nativeSmoothFragment(page: Page, alreadyAligned = false) {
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
  await page.goto(nestedUrl);
  await expect.poll(() => top(nested)).toBeCloseTo(readingLine, 0);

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
    true,
  );
  expect(await top(section)).toBeCloseTo(readingLine, 0);

  await requestSection();
  await page.waitForTimeout(SETTLE);
  await expect(page).toHaveURL(sectionUrl);
  expect(await top(section)).toBeCloseTo(readingLine, 0);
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
