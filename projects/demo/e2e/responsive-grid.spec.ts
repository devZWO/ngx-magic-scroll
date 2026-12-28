import AxeBuilder from '@axe-core/playwright';
import { expect, Page } from '@playwright/test';
import { test } from './fixtures';

const route = '/#/responsive-grid';
const documentRoute = `${route}/document`;
const viewport = (page: Page) => page.getByRole('region', { name: /Card viewport/ });
const card = (page: Page, id: number) => page.locator(`#grid-card-${id}`);
const scrollTop = (page: Page) => viewport(page).evaluate((el) => el.scrollTop);
const historyLength = (page: Page) => page.evaluate(() => history.length);
const documentScrollTop = (page: Page) => page.evaluate(() => window.scrollY);
const switchLayout = (page: Page) =>
  page.getByRole('button', { name: 'Switch layout and restore' });
const restoreStatus = (page: Page) =>
  page.getByRole('region', { name: 'Explicit reading position' }).getByRole('status');
const scenario = (page: Page) => page.getByRole('combobox', { name: 'Restore scenario' });

function offset(page: Page, id: number, pixels: number, continuous = false) {
  return expect
    .poll(() =>
      card(page, id).evaluate(
        (el, args) => {
          const line = args.continuous
            ? 0
            : document.querySelector('#grid-reading-line')!.getBoundingClientRect().bottom;
          return Math.abs(el.getBoundingClientRect().top - line - args.pixels);
        },
        { pixels, continuous },
      ),
    )
    .toBeLessThan(2);
}

async function active(page: Page, id: number) {
  const anchor = `grid-card-${id}`;
  await expect(page.getByTestId('grid-active')).toHaveText(anchor);
  await expect(page.getByTestId('grid-fragment')).toHaveText(anchor);
  await expect(page).toHaveURL(new RegExp(`#${anchor}$`));
}

test('preserves a non-leading card and its reading displacement through 3 → 2 → 1 → 3 columns', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 760 });
  await page.goto(`${route}?keep=yes`);
  const link = page.getByRole('link', { name: 'Go to card 8' });
  await link.click();
  await offset(page, 8, 0);
  await active(page, 8);

  // Establish a non-zero reading displacement with a gesture that interrupts any pending resize correction.
  await page.setViewportSize({ width: 500, height: 760 });
  await offset(page, 8, 0);
  await viewport(page).hover();
  await page.mouse.wheel(0, -25);
  await offset(page, 8, 25);
  await page.setViewportSize({ width: 1024, height: 760 });
  await offset(page, 8, 25);

  for (const [width, columns] of [
    [760, 2],
    [500, 1],
    [1024, 3],
  ]) {
    await page.setViewportSize({ width, height: 760 });
    await expect
      .poll(() =>
        page
          .locator('.card-grid')
          .evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length),
      )
      .toBe(columns);
    await offset(page, 8, 25);
    await active(page, 8);
  }

  // The prior row is clipped; card 7 leads the next row in DOM order after a real gesture.
  await viewport(page).hover();
  await page.mouse.wheel(0, -30);
  await offset(page, 8, 55);
  await active(page, 7);
  await expect(page).toHaveURL(/keep=yes#grid-card-7$/);
});

function readingDisplacement(page: Page, id: string, continuous: boolean) {
  return page.locator(`#${id}`).evaluate((element, documentMode) => {
    const section = element.closest('section')!;
    const header = section.querySelector('h2')!;
    const contentTop = documentMode ? 0 : section.getBoundingClientRect().top + section.clientTop;
    const headerHeight =
      documentMode && getComputedStyle(header).position !== 'sticky'
        ? 0
        : header.getBoundingClientRect().height;
    return element.getBoundingClientRect().top - contentTop - headerHeight;
  }, continuous);
}

async function monitorHistory(page: Page) {
  await page.evaluate(() => {
    document.documentElement.dataset['historyWrites'] = '0';
    for (const method of ['pushState', 'replaceState'] as const) {
      const original = history[method];
      history[method] = function (...args: Parameters<History[typeof method]>) {
        const data = document.documentElement.dataset;
        data['historyWrites'] = String(Number(data['historyWrites']) + 1);
        return original.apply(history, args);
      };
    }
  });
}

test('captures the same card again after restoring it beside its row leader', async ({ page }) => {
  await page.setViewportSize({ width: 580, height: 760 });
  await page.goto(`${route}#grid-card-8`);
  await offset(page, 8, 0);
  const button = switchLayout(page);
  const grid = page.locator('.card-grid');
  const snapshot = page.getByTestId('grid-position-snapshot');
  const id = 'grid-card-8';
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(restoreStatus(page)).toHaveText('Layout: expanded · completed');

  // Keep the expanded list single-column while giving the next layout room for three columns.
  await page.setViewportSize({ width: 1024, height: 760 });
  await expect(grid).toHaveClass(/\bexpanded\b/);
  await offset(page, 8, 0);
  const beforeRestore = await readingDisplacement(page, id, false);
  await page.keyboard.press('Enter');
  await expect(restoreStatus(page)).toHaveText('Layout: compact · completed');
  await expect(grid).not.toHaveClass(/\bexpanded\b/);
  const firstSnapshot = JSON.parse(await snapshot.innerText()) as {
    anchor: string;
    displacement: number;
  };
  expect(firstSnapshot.anchor).toBe(id);
  expect(Math.abs(firstSnapshot.displacement - beforeRestore)).toBeLessThanOrEqual(1);

  const leader = (await card(page, 7).boundingBox())!;
  const restored = (await card(page, 8).boundingBox())!;
  expect(Math.abs(leader.y - restored.y)).toBeLessThanOrEqual(1);
  expect(leader.x + leader.width).toBeLessThan(restored.x);
  const beforeRecapture = await readingDisplacement(page, id, false);
  expect(Math.abs(beforeRecapture - firstSnapshot.displacement)).toBeLessThanOrEqual(1);

  await page.keyboard.press('Enter');
  await expect(grid).toHaveClass(/\bexpanded\b/);
  await expect(restoreStatus(page)).toHaveText('Layout: expanded · completed');
  const recaptured = JSON.parse(await snapshot.innerText()) as {
    anchor: string;
    displacement: number;
  };
  expect(recaptured.anchor).toBe(id);
  expect(Math.abs(recaptured.displacement - beforeRecapture)).toBeLessThanOrEqual(1);
  await expect(button).toBeFocused();
});

for (const continuous of [false, true]) {
  test(`explicit restores settle within one pixel in the ${continuous ? 'document' : 'bordered scrollport'}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 580, height: 760 });
    await page.goto(`${continuous ? documentRoute : route}?keep=yes#grid-card-8`);
    await offset(page, 8, 0, continuous);
    const button = switchLayout(page);
    const port = continuous ? page.locator('html') : viewport(page);
    await port.evaluate((el) => el.scrollBy({ top: 34, behavior: 'instant' }));
    await expect.poll(() => readingDisplacement(page, 'grid-card-8', continuous)).toBeLessThan(-30);
    await monitorHistory(page);
    const url = page.url();
    const entries = await historyLength(page);
    for (const mode of ['normal', 'shift', 'normal']) {
      await scenario(page).selectOption(mode);
      await button.focus();
      const baseline = new Map(
        await page.locator('.card-grid article').evaluateAll((articles, documentMode) => {
          const section = articles[0].closest('section')!;
          const header = section.querySelector('h2')!;
          const top = documentMode ? 0 : section.getBoundingClientRect().top + section.clientTop;
          const height =
            documentMode && getComputedStyle(header).position !== 'sticky'
              ? 0
              : header.getBoundingClientRect().height;
          return articles.map(
            (el) => [el.id, el.getBoundingClientRect().top - top - height] as const,
          );
        }, continuous),
      );
      await page.keyboard.press('Enter');
      await expect(restoreStatus(page)).toContainText('completed');
      const snapshot = JSON.parse(
        (await page.getByTestId('grid-position-snapshot').textContent()) ?? 'null',
      ) as { anchor: string; displacement: number };
      expect(Math.abs(snapshot.displacement - baseline.get(snapshot.anchor)!)).toBeLessThanOrEqual(
        1,
      );
      await expect
        .poll(async () =>
          Math.abs(
            (await readingDisplacement(page, snapshot.anchor, continuous)) - snapshot.displacement,
          ),
        )
        .toBeLessThanOrEqual(1);
      if (mode === 'shift') await expect(page.locator('.layout-shift')).toBeAttached();
      await expect(button).toBeFocused();
      await expect(button).toHaveCSS('outline-style', 'solid');
      await expect(page).toHaveURL(url);
      expect(await historyLength(page)).toBe(entries);
      await expect(page.locator('html')).toHaveAttribute('data-history-writes', '0');
    }

    // A later independent scroll may publish normally; the restore above did not write even a replacement.
    await port.evaluate((el) => el.scrollBy({ top: 320, behavior: 'instant' }));
    await expect(page.getByTestId('grid-fragment')).not.toHaveText('grid-card-8');
    expect(await historyLength(page)).toBe(entries);
  });

  test(`explicit restore clamps to both limits in the ${continuous ? 'document' : 'bordered scrollport'}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 580, height: 760 });
    const port = continuous ? page.locator('html') : viewport(page);
    for (const limit of ['upper', 'lower']) {
      await page.goto(`${continuous ? documentRoute : route}?limit=${limit}#grid-card-8`);
      if (limit === 'lower') await page.reload();
      await offset(page, 8, 0, continuous);
      await scenario(page).selectOption(limit);
      await switchLayout(page).focus();
      await page.keyboard.press('Enter');
      await expect(restoreStatus(page)).toContainText('clamped');
      await expect
        .poll(() =>
          port.evaluate(
            (el, top) => (top ? el.scrollTop : el.scrollHeight - el.clientHeight - el.scrollTop),
            limit === 'upper',
          ),
        )
        .toBeLessThanOrEqual(1);
      await expect(page).toHaveURL(new RegExp('#grid-card-8$'));
    }
  });
}

test('can cancel a missing card by keyboard without moving when it later renders', async ({
  page,
}) => {
  await page.setViewportSize({ width: 580, height: 760 });
  await page.goto(`${route}#grid-card-8`);
  await offset(page, 8, 0);
  await monitorHistory(page);
  await scenario(page).selectOption('delay');
  const button = switchLayout(page);
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(restoreStatus(page)).toContainText('Restoring');
  const { anchor } = JSON.parse(
    (await page.getByTestId('grid-position-snapshot').textContent()) ?? 'null',
  ) as { anchor: string };
  const waitingCard = page.locator(`#${anchor}`);
  await expect(waitingCard).toHaveCount(0);
  await page.keyboard.press('Tab');
  const cancel = page.getByRole('button', { name: 'Cancel restore' });
  await expect(cancel).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(restoreStatus(page)).toContainText('cancelled');
  const baseline = await scrollTop(page);
  await page.keyboard.press('Tab');
  const renderCard = page.getByRole('button', { name: 'Render waiting card' });
  await expect(renderCard).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(waitingCard).toBeAttached();
  await expect(renderCard).toBeFocused();
  expect(await scrollTop(page)).toBe(baseline);
  await expect(page.locator('html')).toHaveAttribute('data-history-writes', '0');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByRole('button', { name: 'Reset demo' }).click();
  await expect(restoreStatus(page)).toHaveText('Layout: compact · Ready');
  await expect.poll(() => scrollTop(page)).toBe(0);
});

test('sorting a partly visible document section does not move the document or focus', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 500 });
  await page.goto(`${documentRoute}?keep=yes#grid-card-1`);
  await offset(page, 1, 0, true);
  const sort = page.getByRole('combobox', { name: 'Sort cards' });
  await sort.evaluate((el) =>
    window.scrollBy({ top: el.getBoundingClientRect().top - 60, behavior: 'instant' }),
  );
  await expect(sort).toBeInViewport();
  await expect(card(page, 15)).not.toBeInViewport();
  await sort.focus();
  const start = await documentScrollTop(page);
  expect(start).toBeGreaterThan(0);
  const entries = await historyLength(page);
  await sort.selectOption('descending');
  await expect(page.getByTestId('grid-sort-status')).toHaveText('descending');
  await expect(page.getByRole('article').first()).toHaveAttribute('id', 'grid-card-15');
  await active(page, 15);
  await expect(card(page, 1)).not.toBeInViewport();
  await expect(page).toHaveURL(/keep=yes&sort=descending#grid-card-15$/);
  expect(Math.abs((await documentScrollTop(page)) - start)).toBeLessThan(2);
  expect(await historyLength(page)).toBe(entries + 1);
  await expect(sort).toBeFocused();
});

test('sorting resets only the independent list, not the surrounding document or focus', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 760 });
  await page.goto(`${route}?keep=yes#grid-card-8`);
  await offset(page, 8, 0);
  expect(await scrollTop(page)).toBeGreaterThan(300);
  await page.evaluate(() => window.scrollTo({ top: 32, behavior: 'instant' }));
  const sort = page.getByRole('combobox', { name: 'Sort cards' });
  await sort.focus();
  const outer = await documentScrollTop(page);
  expect(outer).toBeGreaterThan(0);
  const entries = await historyLength(page);
  await sort.selectOption('descending');
  await expect(page.getByRole('article').first()).toHaveAttribute('id', 'grid-card-15');
  await expect.poll(() => scrollTop(page)).toBe(0);
  await active(page, 15);
  await expect(page).toHaveURL(/keep=yes&sort=descending#grid-card-15$/);
  expect(await documentScrollTop(page)).toBe(outer);
  expect(await historyLength(page)).toBe(entries + 1);
  await expect(sort).toBeFocused();

  await page.getByRole('link', { name: 'Go to card 8' }).click();
  await offset(page, 8, 0);
  await page.setViewportSize({ width: 500, height: 760 });
  await offset(page, 8, 0);
  await active(page, 8);
});

test('restores Back and Forward for two sort orders with the same fragment', async ({ page }) => {
  await page.setViewportSize({ width: 500, height: 360 });
  await page.goto(`${documentRoute}?sort=ascending&keep=yes#grid-card-8`);
  await offset(page, 8, 0, true);
  const sort = page.getByRole('combobox', { name: 'Sort cards' });
  await sort.selectOption('descending');
  await expect(page.getByRole('article').first()).toHaveAttribute('id', 'grid-card-15');
  await active(page, 8);

  for (const [direction, order] of [
    ['back', 'ascending'],
    ['forward', 'descending'],
  ] as const) {
    // Move away from alignment while keeping card 8 as the geometric winner.
    await page.evaluate(() => window.scrollBy({ top: -25, behavior: 'instant' }));
    await offset(page, 8, 25, true);
    if (direction === 'back') await page.goBack();
    else await page.goForward();
    await expect(sort).toHaveValue(order);
    await expect(page).toHaveURL(new RegExp(`sort=${order}&keep=yes#grid-card-8$`));
    await offset(page, 8, 0, true);
    await active(page, 8);
  }
});

test('restores a clamped last card on deep link and reload', async ({ page }) => {
  await page.goto(`${route}?keep=yes#grid-card-15`);
  for (let visit = 0; visit < 2; visit++) {
    await expect
      .poll(() =>
        viewport(page).evaluate(
          (el) => el.scrollTop > 0 && el.scrollHeight - el.clientHeight - el.scrollTop <= 1,
        ),
      )
      .toBe(true);
    await expect(card(page, 15)).toBeInViewport();
    await active(page, 15);
    if (visit === 0) await page.reload();
  }
});

test('is axe clean and offers labeled controls and a visibly focusable viewport', async ({
  page,
}) => {
  await page.goto(`${route}#grid-card-8`);
  await offset(page, 8, 0);
  const sort = page.getByRole('combobox', { name: 'Sort cards' });
  const link = page.getByRole('link', { name: 'Go to card 8' });
  await sort.focus();
  await page.keyboard.press('Tab');
  await expect(link).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(viewport(page)).toBeFocused();
  await expect(viewport(page)).toHaveCSS('outline-style', 'solid');
  const start = await scrollTop(page);
  await page.keyboard.press('PageDown');
  await expect.poll(() => scrollTop(page)).toBeGreaterThan(start);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test('the continuous document is axe clean and its sort has a keyboard focus indicator', async ({
  page,
}) => {
  await page.goto(documentRoute);
  const sort = page.getByRole('combobox', { name: 'Sort cards' });
  await page.getByRole('link', { name: 'Continuous document', exact: true }).focus();
  await page.keyboard.press('Tab');
  await expect(sort).toBeFocused();
  await expect(sort).toHaveCSS('outline-style', 'solid');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});
