import AxeBuilder from '@axe-core/playwright';
import { expect, Page } from '@playwright/test';
import { aligned, atOffset, test } from './fixtures';

interface HistoryWrite {
  readonly method: 'pushState' | 'replaceState';
  readonly url: string;
}

async function captureHistoryWrites(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const writes: HistoryWrite[] = [];
    Object.defineProperty(window, '__localAnchorHistoryWrites', { value: writes });
    for (const method of ['pushState', 'replaceState'] as const) {
      const write = history[method].bind(history);
      history[method] = (state: unknown, title: string, nextUrl?: string | URL | null) => {
        const previousUrl = location.href;
        write(state, title, nextUrl);
        if (location.href !== previousUrl) writes.push({ method, url: location.href });
      };
    }
  });
}

async function historyWrites(page: Page): Promise<HistoryWrite[]> {
  return page.evaluate(
    () =>
      (window as Window & { __localAnchorHistoryWrites?: HistoryWrite[] })
        .__localAnchorHistoryWrites ?? [],
  );
}

async function inScrollport(page: Page, anchor: string, scrollportSelector: string): Promise<void> {
  await expect
    .poll(() =>
      page.locator(anchor).evaluate((element, selector) => {
        const scrollport = document.querySelector<HTMLElement>(selector)!;
        const scrollportTop = scrollport.getBoundingClientRect().top + scrollport.clientTop;
        const scrollportBottom = scrollportTop + scrollport.clientHeight;
        const target = element.getBoundingClientRect();
        return target.bottom > scrollportTop && target.top < scrollportBottom;
      }, scrollportSelector),
    )
    .toBe(true);
}

test('local reading preserves the field position and publishes only public fragments', async ({
  page,
}) => {
  await captureHistoryWrites(page);
  await page.goto('/#/local-anchors?keep=yes#next-section');
  await expect(page.getByLabel('URL fragment')).toHaveText('next-section');

  await page.evaluate(() => {
    history.replaceState({ ...history.state, foreignMarker: 'retained' }, '');
  });
  const historyLength = await page.evaluate(() => history.length);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  const openEditor = page.getByRole('button', { name: 'Open editor' });
  await openEditor.click();
  const firstNote = page.getByRole('button', { name: 'Scroll to first note' });
  const secondNote = page.getByRole('button', { name: 'Scroll to second note' });
  await expect(page.locator('#note-one')).toBeVisible();
  await expect(page.locator('#note-two')).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  await firstNote.click();
  await expect(firstNote).toBeFocused();
  await atOffset(page, '#note-one', '.reader', 0);
  await expect(page.getByLabel('Live position target')).toHaveText('note-one');
  await expect(page.getByLabel('URL fragment')).toHaveText('article');
  await expect(page).toHaveURL(/keep=yes#article$/);

  const writesAfterFirstNote = await historyWrites(page);
  expect(writesAfterFirstNote.some((write) => write.url.endsWith('#article'))).toBe(true);
  expect(writesAfterFirstNote.every((write) => !write.url.includes('#note-'))).toBe(true);
  expect(writesAfterFirstNote.every((write) => write.method === 'replaceState')).toBe(true);
  expect(await page.evaluate(() => history.length)).toBe(historyLength);

  await page.keyboard.press('Tab');
  await expect(secondNote).toBeFocused();
  await expect(secondNote).toHaveCSS('outline-style', 'solid');
  await page.keyboard.press('Enter');
  await atOffset(page, '#note-two', '.reader', 0);
  await expect(page.getByLabel('Live position target')).toHaveText('note-two');
  await expect(page.getByLabel('URL fragment')).toHaveText('article');
  expect(await historyWrites(page)).toHaveLength(writesAfterFirstNote.length);

  const reader = page.locator('.reader');
  const scrollHeightBefore = await reader.evaluate((element) => element.scrollHeight);
  const unattachedNote = page.getByRole('button', { name: 'Scroll to unattached note' });
  const addText = page.getByRole('button', { name: 'Add text above the current field' });
  await page.keyboard.press('Tab');
  await expect(unattachedNote).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(addText).toBeFocused();
  await expect(addText).toHaveCSS('outline-style', 'solid');
  await page.keyboard.press('Enter');
  await expect(page.locator('.inserted-content')).toHaveCount(1);
  await expect
    .poll(() => reader.evaluate((element) => element.scrollHeight))
    .toBeGreaterThan(scrollHeightBefore);
  await atOffset(page, '#note-two', '.reader', 0);
  await expect(addText).toBeFocused();

  await page.getByRole('button', { name: 'Scroll to the next public section' }).click();
  await inScrollport(page, '#next-section', '.reader');
  await expect(page.getByLabel('Live position target')).toHaveText('next-section');
  await expect(page.getByLabel('URL fragment')).toHaveText('next-section');
  await expect(page).toHaveURL(/keep=yes#next-section$/);
  expect(await page.evaluate(() => history.length)).toBe(historyLength);
  expect(await page.evaluate(() => history.state.foreignMarker)).toBe('retained');

  const finalWrites = await historyWrites(page);
  expect(finalWrites.every((write) => !write.url.includes('#note-'))).toBe(true);
  expect(
    finalWrites.every(
      (write) => write.url.endsWith('#article') || write.url.endsWith('#next-section'),
    ),
  ).toBe(true);
  expect(finalWrites.every((write) => write.method === 'replaceState')).toBe(true);
});

test('selected fields expose a native share link, missing targets and a reset state', async ({
  page,
}) => {
  await page.goto('/#/local-anchors?keep=yes#article');
  await expect(page.getByRole('button', { name: 'Open editor' })).toBeVisible();
  await expect(page.locator('#note-one')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Copy section link' })).toHaveCount(0);

  await expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByRole('button', { name: 'Open editor' }).click();
  await expect(page.locator('#note-one')).toBeVisible();
  await expect(page.locator('#orphan-note')).toBeVisible();
  await expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  const selectedPosition = await page.getByLabel('Live position target').textContent();
  const reset = page.getByRole('button', { name: 'Reset demo' });
  const shareTarget = page.getByLabel('Choose a field for its section link');
  await reset.focus();
  await page.keyboard.press('Tab');
  await expect(shareTarget).toBeFocused();
  await expect(shareTarget).toHaveCSS('outline-style', 'solid');
  await shareTarget.selectOption('note-one');

  const shareLink = page.getByRole('link', { name: 'Copy section link' });
  await expect(shareLink).toBeVisible();
  await expect(shareLink).toHaveAttribute('href', /keep=yes#article$/);
  const href = await shareLink.getAttribute('href');
  expect(href).not.toBeNull();
  await expect(page.getByLabel('Shareable section link URL')).toHaveText(href!);
  await expect(page.getByLabel('Live position target')).toHaveText(selectedPosition!);
  await shareTarget.focus();
  await page.keyboard.press('Tab');
  await expect(shareLink).toBeFocused();
  await expect(shareLink).toHaveCSS('outline-style', 'solid');
  await expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  await shareTarget.selectOption('orphan-note');
  await expect(shareLink).toHaveCount(0);
  await expect(
    page.getByRole('status').filter({ hasText: 'No shareable section link' }),
  ).toBeVisible();
  await expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  await shareTarget.selectOption('note-one');
  const sourceUrl = page.url();
  const expectedHref = new URL(href!, sourceUrl).toString();
  const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
  const popupPromise = page.context().waitForEvent('page');
  await shareLink.click({ modifiers: [modifier] });
  const popup = await popupPromise;
  await expect(page).toHaveURL(sourceUrl);
  await expect(popup).toHaveURL(expectedHref);
  await expect(popup.getByRole('button', { name: 'Open editor' })).toBeVisible();
  await expect(popup.locator('#note-one')).toHaveCount(0);
  await aligned(popup, '#article', '.reader');
  expect((await new AxeBuilder({ page: popup }).analyze()).violations).toEqual([]);

  await reset.click();
  await expect(page.getByRole('button', { name: 'Open editor' })).toBeVisible();
  await expect(page.locator('#note-one')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Copy section link' })).toHaveCount(0);
  await expect(
    page.getByText('The demo is reset. Open the editor to choose a local field.'),
  ).toBeVisible();
  await expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});
