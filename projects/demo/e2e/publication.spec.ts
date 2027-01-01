import AxeBuilder from '@axe-core/playwright';
import { expect, type Locator, type Page } from '@playwright/test';
import { aligned, placeAnchor, test } from './fixtures';

const statusName = 'Publication classification';
const eventListName = 'Navigation start event history';
const route = '/#/navigation?delay=1#eintrag-1';

const status = (page: Page) => page.getByRole('status', { name: statusName });
const count = (page: Page) => page.getByLabel('Completed deliberate app actions');
const eventList = (page: Page) => page.getByRole('list', { name: eventListName });
const closedSection = (page: Page) => page.locator('#eintrag-closed');

async function checkAccessibility(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(violations).toEqual([]);
}

async function activateWithKeyboard(page: Page, control: Locator) {
  await control.focus();
  await expect(control).toBeFocused();
  await page.keyboard.press('Enter');
}

async function checkComparisonKeyboardOrder(page: Page) {
  const controls = [
    page.getByRole('button', { name: 'Reset comparison' }),
    page.getByRole('button', { name: 'Scroll to closed public section' }),
    page.getByRole('button', { name: "Scroll to local target's public section" }),
    page.getByRole('link', { name: 'Visit the closed section through an app link' }),
  ];
  await controls[0].focus();
  for (const control of controls.slice(1)) {
    await page.keyboard.press('Tab');
    await expect(control).toBeFocused();
    expect(await control.evaluate((element) => getComputedStyle(element).outlineStyle)).not.toBe(
      'none',
    );
  }
}

async function observeViewportScroll(page: Page) {
  await page.evaluate(() => {
    const viewport = document.querySelector<HTMLElement>('.viewport');
    if (!viewport) throw new Error('Navigation viewport is not rendered');
    const positions = [viewport.scrollTop];
    viewport.addEventListener('scroll', () => positions.push(viewport.scrollTop));
    (window as Window & { publicationScrollPositions?: number[] }).publicationScrollPositions =
      positions;
  });
}

async function assertNoDoubleMovement(page: Page) {
  const positions = await page.evaluate(
    () => (window as Window & { publicationScrollPositions?: number[] }).publicationScrollPositions,
  );
  expect(positions).toBeDefined();
  const observedPositions = positions ?? [];
  const directions = new Set(
    observedPositions
      .slice(1)
      .map((position, index) => position - observedPositions[index])
      .filter((difference) => Math.abs(difference) > 1)
      .map(Math.sign),
  );
  expect(directions.size).toBeLessThanOrEqual(1);
  const currentScrollTop = await page.locator('.viewport').evaluate((element) => element.scrollTop);
  expect(observedPositions.at(-1)).toBe(currentScrollTop);
}

async function openDemo(page: Page) {
  await page.goto(route);
  const viewport = page.locator('.viewport');
  await expect(page.locator('#eintrag-closed-local')).toBeVisible();
  await expect
    .poll(() => closedSection(page).evaluate((element) => element.getBoundingClientRect().height))
    .toBeGreaterThan(0);
  await aligned(page, '#eintrag-1', '.viewport');
  await expect(status(page)).toHaveText('No navigation start recorded since reset.');
  await expect(count(page)).toHaveText('0');
  await expect(eventList(page).getByRole('listitem')).toHaveCount(0);
  await expect(closedSection(page)).toHaveJSProperty('open', false);
  await checkComparisonKeyboardOrder(page);
  await checkAccessibility(page);
  return { viewport, historyLength: await page.evaluate(() => history.length) };
}

async function resetDemo(page: Page) {
  await activateWithKeyboard(page, page.getByRole('button', { name: 'Reset comparison' }));
  await expect(page).toHaveURL(/#eintrag-1$/);
  await expect(status(page)).toHaveText('No navigation start recorded since reset.');
  await expect(count(page)).toHaveText('0');
  await expect(eventList(page).getByRole('listitem')).toHaveCount(0);
  await expect(closedSection(page)).toHaveJSProperty('open', false);
  await aligned(page, '#eintrag-1', '.viewport');
  await checkAccessibility(page);
}

test('passive scrolling is recorded as publication without reopening or focusing the section', async ({
  page,
}) => {
  const { viewport, historyLength } = await openDemo(page);
  await observeViewportScroll(page);
  const focusedControl = page.getByRole('button', { name: 'Reset comparison' });
  await focusedControl.focus();
  await expect(focusedControl).toBeFocused();
  await placeAnchor(page, '#eintrag-closed', '.viewport', 0);

  await expect(page).toHaveURL(/#eintrag-closed$/);
  await expect(status(page)).toContainText('classified as a Magic Scroll publication');
  await expect(eventList(page).getByRole('listitem')).toHaveText(/Magic Scroll publication/);
  await expect(count(page)).toHaveText('0');
  await expect(closedSection(page)).toHaveJSProperty('open', false);
  await expect(focusedControl).toBeFocused();
  expect(await page.evaluate(() => history.length)).toBe(historyLength);
  const settledScrollTop = await viewport.evaluate((element) => element.scrollTop);
  await expect.poll(() => viewport.evaluate((element) => element.scrollTop)).toBe(settledScrollTop);
  await assertNoDoubleMovement(page);
  await checkAccessibility(page);

  await resetDemo(page);
});

test('explicit scrollTo is recorded as publication and leaves focus and section state alone', async ({
  page,
}) => {
  const { historyLength } = await openDemo(page);
  await observeViewportScroll(page);
  const control = page.getByRole('button', { name: 'Scroll to closed public section' });
  await activateWithKeyboard(page, control);

  await expect(page).toHaveURL(/#eintrag-closed$/);
  await expect(status(page)).toContainText('classified as a Magic Scroll publication');
  await expect(eventList(page).getByRole('listitem')).toHaveText(/Magic Scroll publication/);
  await expect(count(page)).toHaveText('0');
  await expect(closedSection(page)).toHaveJSProperty('open', false);
  await expect(control).toBeFocused();
  await aligned(page, '#eintrag-closed', '.viewport');
  await assertNoDoubleMovement(page);
  expect(await page.evaluate(() => history.length)).toBe(historyLength);
  await checkAccessibility(page);

  await resetDemo(page);
});

test('scrolling to a local target publishes its public ancestor', async ({ page }) => {
  const { historyLength } = await openDemo(page);
  await observeViewportScroll(page);
  const control = page.getByRole('button', { name: "Scroll to local target's public section" });
  await activateWithKeyboard(page, control);

  await expect(page).toHaveURL(/#eintrag-closed$/);
  await expect(status(page)).toContainText('classified as a Magic Scroll publication');
  await expect(eventList(page).getByRole('listitem')).toHaveText(/Magic Scroll publication/);
  await expect(page.locator('#eintrag-closed-local')).toBeVisible();
  await expect(count(page)).toHaveText('0');
  await expect(closedSection(page)).toHaveJSProperty('open', false);
  await expect(control).toBeFocused();
  await aligned(page, '#eintrag-closed-local', '.viewport');
  await assertNoDoubleMovement(page);
  expect(await page.evaluate(() => history.length)).toBe(historyLength);
  await checkAccessibility(page);

  await resetDemo(page);
});

test('a repeated app link cannot claim a later query change with the same fragment', async ({
  page,
}) => {
  await openDemo(page);
  const link = page.getByRole('link', { name: 'Visit the closed section through an app link' });
  await link.click();
  await expect(count(page)).toHaveText('1');
  await aligned(page, '#eintrag-closed', '.viewport');
  const length = await page.evaluate(() => history.length);
  await link.click();
  await expect(count(page)).toHaveText('1');
  await expect(eventList(page).getByRole('listitem')).toHaveCount(1);

  await page.getByText('Navigation behavior', { exact: true }).click();
  const delay = page.getByLabel('Leave delay (ms)');
  await delay.fill('50');
  await expect(page).toHaveURL(/leaveDelay=50#eintrag-closed$/);
  await expect(eventList(page).getByRole('listitem').last()).toContainText(
    'leaveDelay=50#eintrag-closed: other navigation',
  );
  await expect(count(page)).toHaveText('1');
  await expect(closedSection(page)).toHaveJSProperty('open', false);
  await expect(delay).toBeFocused();
  await aligned(page, '#eintrag-closed', '.viewport');
  expect(await page.evaluate(() => history.length)).toBe(length);
});

test('an app link to the same fragment is not a publication and counts only after success', async ({
  page,
}) => {
  const { historyLength } = await openDemo(page);
  await observeViewportScroll(page);
  const control = page.getByRole('link', { name: 'Visit the closed section through an app link' });
  await activateWithKeyboard(page, control);

  await expect(page).toHaveURL(/#eintrag-closed$/);
  await expect(status(page)).toContainText('not classified as a Magic Scroll publication');
  await expect(eventList(page).getByRole('listitem')).toHaveText(/other navigation/);
  await expect(count(page)).toHaveText('1');
  await expect(closedSection(page)).toHaveJSProperty('open', false);
  await expect(control).toBeFocused();
  await aligned(page, '#eintrag-closed', '.viewport');
  await assertNoDoubleMovement(page);
  expect(await page.evaluate(() => history.length)).toBe(historyLength + 1);
  await checkAccessibility(page);

  await resetDemo(page);
});
