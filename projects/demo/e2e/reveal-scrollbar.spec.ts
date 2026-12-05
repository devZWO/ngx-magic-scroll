import { expect } from '@playwright/test';
import { test } from './fixtures';

test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } });

test('a thumb held during reveal keeps the URL until the user drags it', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'Uses a classic Chromium scrollbar in headless mode.');
  await page.goto('/#/reveal?journey=missing&keep=yes#projekt-99');
  await expect(page.getByLabel('Restoration state')).toHaveText('pending');
  await page.addStyleTag({
    content:
      'html::-webkit-scrollbar { width: 20px } html::-webkit-scrollbar-thumb { background: #888 }',
  });
  const { x, height, width } = await page.evaluate(() => ({
    x: (document.documentElement.clientWidth + window.innerWidth) / 2,
    height: window.innerHeight,
    width: window.innerWidth,
  }));
  expect(x).toBeLessThan(width);
  const originalUrl = page.url();
  const historyState: unknown = await page.evaluate(() => history.state);
  await page.evaluate(() => {
    window.addEventListener(
      'pointerup',
      () => {
        document.addEventListener(
          'scrollend',
          () => (document.documentElement.dataset['thumbScrollEnded'] = 'true'),
          { once: true },
        );
      },
      { capture: true, once: true },
    );
  });

  await page.mouse.move(x, 65);
  await page.mouse.down();
  await page.getByRole('button', { name: 'Finish project lookup' }).evaluate((button) => {
    if (button instanceof HTMLButtonElement) button.click();
  });
  await expect(page.getByLabel('Reveal result')).toContainText('Project Highlights are shown');
  await page.waitForTimeout(900);
  await expect(page).toHaveURL(originalUrl);
  await expect(page.getByLabel('Restoration state')).toHaveText('pending');
  expect(await page.evaluate(() => history.state)).toEqual(historyState);
  const heldTop = await page.evaluate(() => window.scrollY);

  await page.mouse.move(x, Math.round(height * 0.7), { steps: 5 });
  await page.mouse.up();
  await expect(page.locator('html')).toHaveAttribute('data-thumb-scroll-ended', 'true');
  expect(await page.evaluate(() => window.scrollY)).not.toBe(heldTop);
  await expect(page).toHaveURL(/keep=yes#project-(highlights|1|2)$/);
});

test('a stationary track click publishes its new anchor while reveal is settling', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'Uses a classic Chromium scrollbar in headless mode.');
  await page.goto('/#/reveal?journey=missing&keep=yes#projekt-99');
  await expect(page.getByLabel('Restoration state')).toHaveText('pending');
  await page.addStyleTag({
    content:
      'html::-webkit-scrollbar { width: 20px } html::-webkit-scrollbar-thumb { background: #888; min-height: 1px }',
  });
  const { x, width } = await page.evaluate(() => {
    // Keep reveal settling across the Playwright round trip, but deliver the track's own scrollend.
    window.addEventListener(
      'scrollend',
      (event) => {
        event.stopImmediatePropagation();
        document.documentElement.dataset['revealScrollEnded'] = 'true';
      },
      { capture: true, once: true },
    );
    return {
      x: (document.documentElement.clientWidth + window.innerWidth) / 2,
      width: window.innerWidth,
    };
  });
  expect(x).toBeLessThan(width);
  const originalUrl = page.url();
  await page.getByRole('button', { name: 'Finish project lookup' }).evaluate((button) => {
    if (button instanceof HTMLButtonElement) button.click();
  });
  await expect(page.locator('html')).toHaveAttribute('data-reveal-scroll-ended', 'true');
  await expect(page.getByLabel('Reveal result')).toContainText('Project Highlights are shown');
  await expect(page).toHaveURL(originalUrl);
  const revealedTop = await page.evaluate(() => window.scrollY);

  await page.mouse.click(x, 100);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeLessThan(revealedTop);
  await expect(page).toHaveURL(/\?journey=missing&keep=yes#(skills|other|project-[\w-]+)$/);
});
