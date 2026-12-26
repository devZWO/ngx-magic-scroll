import AxeBuilder from '@axe-core/playwright';
import { expect } from '@playwright/test';
import { aligned, test } from './fixtures';

async function drawerSnapshot(page: import('@playwright/test').Page) {
  return page.evaluate(() => {
    const activeElement = document.activeElement;
    const content = document.querySelector<HTMLElement>('mat-drawer-content');
    return {
      scrollTop: content?.scrollTop,
      focusId: activeElement?.id,
      url: location.href,
      historyLength: history.length,
    };
  });
}

test('waiting and releasing the target preserve position, focus, URL and history until explicit scroll', async ({
  page,
}) => {
  await page.goto('/#/drawer?keep=yes#antrag-card-4');
  const content = page.locator('mat-drawer-content');
  const target = content.locator('#antrag-card-delayed');
  const wait = page.getByRole('button', { name: 'Wait for delayed anchor' });
  const release = page.locator('#delayed-anchor-toggle');
  const status = page.locator('.wait-for-anchor-status');
  await expect(content.getByRole('heading', { name: 'Application 8' })).toBeVisible();
  await expect(target).toHaveCount(0);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  await wait.focus();
  const beforeWait = await drawerSnapshot(page);
  await page.keyboard.press('Enter');
  await expect(status).toHaveText(
    'Waiting for the delayed anchor; no scrolling or navigation has occurred.',
  );
  const waitingState = await drawerSnapshot(page);
  expect(waitingState.scrollTop).toBe(beforeWait.scrollTop);
  expect(waitingState.focusId).toBe(beforeWait.focusId);
  expect(waitingState.url).toBe(beforeWait.url);
  expect(waitingState.historyLength).toBe(beforeWait.historyLength);
  await release.focus();
  const beforeRelease = await drawerSnapshot(page);
  await page.keyboard.press('Space');
  await expect(target.getByRole('heading')).toHaveText('Delayed anchor target');
  await expect(release).toBeFocused();
  await expect(content.getByRole('heading', { name: 'Application 8' })).toBeVisible();
  await expect(status).toHaveText('Anchor is ready. Nothing has scrolled yet.');
  const readyState = await drawerSnapshot(page);
  expect(readyState.scrollTop).toBe(waitingState.scrollTop);
  expect(readyState.scrollTop).toBe(beforeRelease.scrollTop);
  expect(readyState.focusId).toBe(beforeRelease.focusId);
  expect(readyState.url).toBe(beforeRelease.url);
  expect(readyState.historyLength).toBe(beforeRelease.historyLength);
  expect(readyState.url).toContain('keep=yes#antrag-card-4');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  const scroll = page.getByRole('button', { name: 'Scroll to ready anchor' });
  await scroll.focus();
  await page.keyboard.press('Enter');
  await expect(status).toHaveText('Explicit scroll initiated.');
  await aligned(page, '#antrag-card-delayed', 'mat-drawer-content');
  expect((await drawerSnapshot(page)).scrollTop).not.toBe(readyState.scrollTop);
});

test('cancel, retry and reset remain separate from rendering and scrolling', async ({ page }) => {
  await page.goto('/#/drawer#antrag-card-4');
  const status = page.locator('.wait-for-anchor-status');
  const wait = page.getByRole('button', { name: 'Wait for delayed anchor' });
  const cancel = page.getByRole('button', { name: 'Cancel wait' });
  const release = page.getByRole('button', { name: 'Render delayed anchor' });
  const reset = page.getByRole('button', { name: 'Reset wait demo' });
  const content = page.locator('mat-drawer-content');
  const target = content.locator('#antrag-card-delayed');

  await wait.focus();
  await page.keyboard.press('Enter');
  await expect(status).toContainText('Waiting for the delayed anchor');
  await cancel.focus();
  await page.keyboard.press('Enter');
  await expect(status).toHaveText('Wait cancelled. No scroll or URL change was made.');
  await expect(target).toHaveCount(0);

  await wait.focus();
  await page.keyboard.press('Enter');
  await expect(status).toContainText('Waiting for the delayed anchor');
  await release.focus();
  await page.keyboard.press('Enter');
  await expect(target).toBeAttached();
  await expect(status).toHaveText('Anchor is ready. Nothing has scrolled yet.');

  await reset.focus();
  await page.keyboard.press('Enter');
  await expect(target).toHaveCount(0);
  await expect(status).toHaveText(
    'Wait demo reset. Loaded application data and scroll position are unchanged.',
  );
  await expect(content.getByRole('heading', { name: 'Application 8' })).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test('optional user-scroll cancellation leaves the delayed rendering control available', async ({
  page,
}) => {
  await page.goto('/#/drawer#antrag-card-4');
  const status = page.locator('.wait-for-anchor-status');
  const cancelOnScroll = page.getByRole('checkbox', { name: 'Cancel waiting when I scroll' });
  const wait = page.getByRole('button', { name: 'Wait for delayed anchor' });
  const content = page.locator('mat-drawer-content');

  await cancelOnScroll.check();
  await wait.focus();
  await page.keyboard.press('Enter');
  await expect(status).toContainText('Waiting for the delayed anchor');
  await content.hover();
  await page.mouse.wheel(0, 40);
  await expect(status).toHaveText('Waiting was cancelled. You can start another wait.');
  await expect(page.getByRole('button', { name: 'Render delayed anchor' })).toBeEnabled();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});
