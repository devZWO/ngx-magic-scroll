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

  // Establish a non-zero reading displacement where card 8 is the only card in its row.
  await page.setViewportSize({ width: 500, height: 760 });
  await offset(page, 8, 0);
  await viewport(page).evaluate(
    (el) =>
      new Promise<void>((resolve) => {
        el.addEventListener('scroll', () => resolve(), { once: true });
        el.scrollBy({ top: -25, behavior: 'instant' });
      }),
  );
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
