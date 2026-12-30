import AxeBuilder from '@axe-core/playwright';
import { expect, type Locator, type Page } from '@playwright/test';
import { aligned, test } from './fixtures';

const project = '#kapitel-project';
const budget = '[data-reading-paragraph="budget"]';
const risks = '[data-reading-paragraph="risks"]';
const viewport = '.viewport';
const publicUrl = '/document?reading=on#kapitel-project';
const status = (page: Page) => page.getByRole('status', { name: 'Reading history result' });
const axe = async (page: Page) => {
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
};

// Independent WCAG AA contrast check for the demo's text feedback against its opaque surface.
async function readableFeedback(feedback: Locator) {
  await expect(feedback).toBeVisible();
  const contrast = await feedback.evaluate((element) => {
    const channels = (color: string) => (color.match(/[\d.]+/g) ?? []).map(Number);
    const luminance = (rgb: number[]) =>
      [0.2126, 0.7152, 0.0722].reduce((sum, weight, index) => {
        const value = rgb[index] / 255;
        return sum + weight * (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
      }, 0);
    const foreground = luminance(channels(getComputedStyle(element).color));
    for (let parent: Element | null = element; parent; parent = parent.parentElement) {
      const background = channels(getComputedStyle(parent).backgroundColor);
      if (background.length === 4 && background[3] === 0) continue;
      const surface = luminance(background);
      return (Math.max(surface, foreground) + 0.05) / (Math.min(surface, foreground) + 0.05);
    }
    throw new Error('No background surface for reading feedback');
  });
  expect(contrast).toBeGreaterThanOrEqual(4.5);
}

async function enter(page: Page, name: string) {
  const control = page.getByRole('link', { name });
  await control.focus();
  await expect(control).toBeFocused();
  await page.keyboard.press('Enter');
}

test('Back and Forward resume different paragraphs of the same document URL', async ({ page }) => {
  await page.goto('/document');
  await enter(page, 'Enable reading history');
  await aligned(page, project, viewport);
  await expect(status(page)).toContainText('Reading history is on');
  await axe(page);
  await readableFeedback(status(page));
  const read = page.getByRole('button', { name: 'Read Budget assumptions' });
  await read.focus();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Read Delivery risks' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(read).toBeFocused();
  await expect(read).not.toHaveCSS('outline-style', 'none');
  await page.keyboard.press('Space');
  await aligned(page, budget, viewport);
  await page.evaluate(() =>
    history.replaceState({ ...history.state, application: { audit: 'preserve' } }, ''),
  );
  await enter(page, 'Open budget details');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Budget assumptions · Details');
  await axe(page);
  await readableFeedback(page.getByRole('heading', { level: 1 }));
  await enter(page, 'Start another visit to the same document link');
  await expect(page).toHaveURL(new RegExp(`${publicUrl.replace('?', '\\?')}$`));
  await aligned(page, project, viewport);
  await page.getByRole('button', { name: 'Read Delivery risks' }).click();
  await aligned(page, risks, viewport);
  await enter(page, 'Open delivery details');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Delivery risks · Details');
  const length = await page.evaluate(() => history.length);
  await page.goBack();
  await aligned(page, risks, viewport);
  await expect(page.locator('body')).toBeFocused();
  await axe(page);
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Budget assumptions · Details');
  await page.goBack();
  await aligned(page, budget, viewport);
  await expect(page.locator('body')).toBeFocused();
  expect(
    await page.evaluate(() => ({ length: history.length, application: history.state.application })),
  ).toEqual({
    length,
    application: { audit: 'preserve' },
  });
  await page.goForward();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Budget assumptions · Details');
  await page.goForward();
  await aligned(page, risks, viewport);
  const popupPromise = page.waitForEvent('popup');
  await enter(page, 'Open public project link in a new tab');
  const popup = await popupPromise;
  await aligned(popup, project, viewport);
  await axe(popup);
  await readableFeedback(status(popup));
  await popup.close();
  await page.reload();
  await aligned(page, project, viewport);
  await page.getByRole('button', { name: 'Read Delivery risks' }).click();
  await aligned(page, risks, viewport);
  await page.getByRole('button', { name: 'kapitel-4', exact: true }).click();
  await aligned(page, '#kapitel-4', viewport);
});

test('Back uses the public anchor when disabled or when the saved project is gone', async ({
  page,
}) => {
  await page.goto('/document');
  await enter(page, 'Compare with reading history off');
  await expect(status(page)).toContainText('Reading history is off');
  await axe(page);
  await readableFeedback(status(page));
  await page.getByRole('button', { name: 'Read Delivery risks' }).click();
  await aligned(page, risks, viewport);
  await enter(page, 'Open delivery details');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Delivery risks · Details');
  await page.goBack();
  await aligned(page, project, viewport);

  await enter(page, 'Try a missing project');
  await aligned(page, '#kapitel-3', viewport);
  await axe(page);
  await readableFeedback(status(page));
  await page.getByRole('button', { name: 'Read Budget assumptions' }).click();
  await aligned(page, budget, viewport);
  await enter(page, 'Open budget details');
  const remove = page.getByRole('button', { name: 'Remove project from this view' });
  await remove.focus();
  await page.keyboard.press('Space');
  await expect(page.getByRole('status').filter({ hasText: 'Removal confirmed' })).toBeVisible();
  await expect(remove).toBeFocused();
  await axe(page);
  await readableFeedback(page.getByRole('status').filter({ hasText: 'Removal confirmed' }));
  await page.goBack();
  await expect(status(page)).toContainText('Project unavailable');
  await expect(page.locator(project)).toHaveCount(0);
  await aligned(page, '#kapitel-3', viewport);
  await expect(page.locator('body')).toBeFocused();
  await axe(page);
  await readableFeedback(status(page));
  await enter(page, 'Reset reading demo');
  await expect(status(page)).toHaveCount(0);
});

test('Back waits for data with a measurable cached project and all corrections off', async ({
  page,
  browserName,
}) => {
  await page.goto('/document');
  await enter(page, 'Try a pending refresh');
  await aligned(page, project, viewport);
  await page.getByRole('button', { name: 'Read Budget assumptions' }).click();
  await aligned(page, budget, viewport);
  await enter(page, 'Open budget details');
  await page.getByRole('button', { name: 'Start refresh' }).click();
  await expect(page.getByText('Refresh pending.', { exact: false })).toBeVisible();

  // Start before Back. Firefox can natively restore the nested port without a script
  // call. Keep browser defaults and record commands separately from visible positions.
  const trace = await page.evaluateHandle(
    ({ viewport, project }) => {
      const before: number[] = [];
      const after: number[] = [];
      const commands: string[] = [];
      let released = false;
      const original = Element.prototype.scrollTo;
      Element.prototype.scrollTo = new Proxy(original, {
        apply(scrollTo, port: Element, args: unknown[]) {
          if (port.matches(viewport)) commands.push(released ? 'released' : 'waiting');
          return Reflect.apply(scrollTo, port, args);
        },
      });
      let frame: number;
      const sample = () => {
        const port = document.querySelector(viewport);
        if (port && port.querySelector(project)?.getClientRects().length)
          (commands.length ? after : before).push(port.scrollTop);
      };
      const tick = () => {
        sample();
        frame = requestAnimationFrame(tick);
      };
      document.addEventListener('scroll', sample, true);
      tick();
      return {
        before,
        after,
        commands,
        release() {
          released = true;
        },
        stop() {
          cancelAnimationFrame(frame);
          document.removeEventListener('scroll', sample, true);
          Element.prototype.scrollTo = original;
          return { before, after, commands };
        },
      };
    },
    { viewport, project },
  );
  await page.goBack();
  await expect(status(page)).toContainText('Cached project visible');
  await expect
    .poll(() => trace.evaluate((t) => t.before.length + t.after.length))
    .toBeGreaterThan(5);
  const targetTop = () =>
    page.locator(budget).evaluate((el) => {
      const port = el.closest('.viewport')!;
      return (
        el.getBoundingClientRect().top -
        port.getBoundingClientRect().top -
        port.clientTop +
        port.scrollTop
      );
    });
  const cachedTop = await targetTop();
  expect(cachedTop).toBeGreaterThan(0);
  expect(await trace.evaluate((t) => t.commands)).toEqual([]);
  const apply = page.getByRole('button', { name: 'Apply updated data' });
  await apply.evaluate((button, t) => {
    button.addEventListener('click', t.release, { capture: true, once: true });
  }, trace);
  await apply.click();
  await aligned(page, budget, viewport);
  const updatedTop = await targetTop();
  expect(updatedTop).toBeGreaterThan(cachedTop + 1);
  await expect.poll(() => trace.evaluate((t) => t.after.length)).toBeGreaterThan(5);
  const { before, after, commands } = await trace.evaluate((t) => t.stop());
  expect(commands).toEqual(['released']);
  expect(
    before.every(
      (top) => top === 0 || (browserName === 'firefox' && Math.abs(top - cachedTop) < 2),
    ),
  ).toBe(true);
  expect(after.every((top) => Math.abs(top - updatedTop) < 2)).toBe(true);
});

test('adjacent equal URLs keep the latest scroll even when Back beats the write timer', async ({
  page,
}) => {
  await page.goto(`/#${publicUrl}`);
  await aligned(page, project, viewport);
  await page.getByRole('button', { name: 'Read Budget assumptions' }).click();
  await aligned(page, budget, viewport);
  // Angular normally replaces an equal URL. Insert a distinct, empty browser entry, then let
  // Angular complete an explicit navigation into it; no snapshots are supplied by the fixture.
  await page.getByRole('link', { name: 'Open budget details' }).evaluate(async (link) => {
    type DebugWindow = Window & { ng: { getDirectives(element: Element): unknown[] } };
    const { ng } = window as unknown as DebugWindow;
    const routerLink = ng
      .getDirectives(link)
      .find(
        (directive) => typeof directive === 'object' && directive !== null && 'router' in directive,
      ) as {
      router: {
        navigateByUrl(
          url: string,
          options: { onSameUrlNavigation: 'reload'; replaceUrl: true },
        ): Promise<boolean>;
      };
    };
    const url = location.hash.slice(1);
    history.pushState(
      { navigationId: history.state.navigationId, adjacentVisit: true },
      '',
      location.href,
    );
    await routerLink.router.navigateByUrl(url, { onSameUrlNavigation: 'reload', replaceUrl: true });
  });
  // The unchanged fragment on this reused view is not a new scroll command.
  await aligned(page, budget, viewport);

  const before = await page.evaluate(() => ({ length: history.length, url: location.href }));
  const control = page.getByRole('button', { name: 'Read Delivery risks' });
  await control.focus();
  await page.locator(viewport).evaluate(
    (port) =>
      new Promise<void>((resolve) => {
        const paragraph = port.querySelector('[data-reading-paragraph="risks"]')!;
        port.addEventListener(
          'scroll',
          () => {
            history.back();
            resolve();
          },
          { once: true },
        );
        port.scrollBy({
          top:
            paragraph.getBoundingClientRect().top -
            port.getBoundingClientRect().top -
            port.clientTop,
          behavior: 'instant',
        });
      }),
  );
  await aligned(page, budget, viewport);
  await expect(control).toBeFocused();
  await page.goForward();
  await aligned(page, risks, viewport);
  await expect(control).toBeFocused();
  expect(await page.evaluate(() => ({ length: history.length, url: location.href }))).toEqual(
    before,
  );
});
