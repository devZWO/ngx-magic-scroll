import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { pausePageClock, test } from './fixtures';

const SETTLE = 900;
const revealSpyDebounce = 500;
const missingUrl = '/#/reveal?journey=missing&keep=yes#projekt-99';
const returnUrl = '/#/reveal?journey=return&target=visible&keep=yes#skills';
const headerReturnUrl = '/#/reveal?journey=return&target=header&keep=yes#skills';

async function openReturnJourney(page: Page) {
  await page.goto(returnUrl);
  await expect(page.getByLabel('Restoration state')).toHaveText('restored');
  await expect(page.getByLabel('Restoration destination')).toHaveText('skills');
}

async function chooseScenarioFromMenu(page: Page, scenario: string) {
  await page.goto('/');
  await page.getByRole('link', { name: 'Reveal', exact: true }).click();
  await page.getByRole('link', { name: scenario, exact: true }).click();
}

interface ReturnCorrectionMeasurement {
  focused: boolean;
  wasVisible: boolean;
  visibleAfter: boolean;
  regionMoved: boolean;
  documentMoved: boolean;
  revealStarted: boolean;
  regionScrollBefore: number;
  regionScrollAfter: number;
  documentScrollBefore: number;
  documentScrollAfter: number;
}

function contrastRatio(firstColor: string, secondColor: string) {
  const luminance = (color: string) => {
    const channels = color.match(/\d+/g)?.slice(0, 3).map(Number);
    if (!channels || channels.length !== 3) {
      throw new Error(`Unsupported computed color: ${color}`);
    }
    const [red, green, blue] = channels.map((channel) => {
      const normalized = channel / 255;
      return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };

  const [lighter, darker] = [luminance(firstColor), luminance(secondColor)].sort(
    (first, second) => second - first,
  );
  return (lighter + 0.05) / (darker + 0.05);
}

async function readReturnCorrectionMeasurement(page: Page) {
  const text = await page.getByTestId('return-correction-measurement').textContent();
  return JSON.parse(text ?? 'null') as ReturnCorrectionMeasurement;
}

test('missing project fallback retains its pending URL, query, history entry, and status', async ({
  page,
}) => {
  await page.goto(missingUrl);
  await expect(page.getByLabel('Restoration state')).toHaveText('pending');
  await expect(page.getByLabel('Restoration destination')).toHaveText('projekt-99');
  await page.evaluate(() =>
    history.replaceState({ ...history.state, revealSource: 'missing-project' }, ''),
  );
  const { state: historyState, length: historyLength } = await page.evaluate(() => ({
    state: history.state as unknown,
    length: history.length,
  }));
  await pausePageClock(page);
  const documentPosition = await page.evaluate(() => window.scrollY);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        document.addEventListener('scrollend', () => resolve(), { once: true });
        window.scrollBy({ top: 80, behavior: 'instant' });
      }),
  );
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(documentPosition);
  await expect(page.getByLabel('Restoration state')).toHaveText('pending');
  await expect(page.getByLabel('Restoration destination')).toHaveText('projekt-99');

  const highlights = page.locator('#project-highlights');
  const lookup = page.getByRole('button', { name: 'Finish project lookup' });
  await expect(highlights).not.toBeInViewport();
  await lookup.evaluate((button) => {
    button.addEventListener(
      'click',
      () => {
        const before = window.scrollY;
        const onScrollEnd = () => {
          if (window.scrollY === before) return;
          document.removeEventListener('scrollend', onScrollEnd);
          button.setAttribute('data-reveal-scroll-end', 'true');
        };
        document.addEventListener('scrollend', onScrollEnd);
      },
      { capture: true, once: true },
    );
  });
  await lookup.click();
  await expect(highlights).toBeInViewport();
  await expect(lookup).toHaveAttribute('data-reveal-scroll-end', 'true');
  await page.clock.runFor(revealSpyDebounce + 32);
  await expect(page).toHaveURL(/keep=yes#projekt-99$/);
  await expect(page.getByLabel('Restoration state')).toHaveText('pending');
  await expect(page.getByLabel('Restoration destination')).toHaveText('projekt-99');
  await expect(page.getByLabel('Project data state')).toHaveText('fallback shown once');
  const stateBeforeCorrection = await page
    .getByTestId('history-state-before-correction')
    .textContent();
  expect(JSON.parse(stateBeforeCorrection ?? 'null')).toEqual(historyState);
  expect(await page.evaluate(() => history.state)).toEqual(historyState);
  expect(await page.evaluate(() => history.length)).toBe(historyLength);

  await page.clock.resume();
  const routeAfterReveal = page.url();
  await lookup.click();
  await expect(page.getByLabel('Project data state')).toHaveText('fallback shown once');
  await expect(page).toHaveURL(routeAfterReveal);
  expect(await page.evaluate(() => history.state)).toEqual(historyState);

  const accessibility = await new AxeBuilder({ page }).analyze();
  expect(accessibility.violations).toEqual([]);
});

test('missing project fallback succeeds when Project Highlights are already visible', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 2000 });
  await page.goto(missingUrl);
  await expect(page.getByLabel('Restoration state')).toHaveText('pending');
  const highlights = page.locator('#project-highlights');
  await expect(highlights).toBeInViewport({ ratio: 1 });

  await page.getByRole('button', { name: 'Finish project lookup' }).click();

  await expect(page.getByLabel('Project data state')).toHaveText('fallback shown once');
  await expect(page.getByLabel('Reveal result')).toHaveText(
    'Project 99 was not found. Project Highlights are shown while the original address remains unchanged.',
  );
  await expect(page).toHaveURL(/keep=yes#projekt-99$/);
});

test('a changed first reveal scroll event preserves the history entry and the next wheel publishes', async ({
  page,
}) => {
  await page.goto(missingUrl);
  const status = page.getByLabel('Restoration state');
  const revision = page.getByLabel('Restoration revision');
  await expect(status).toHaveText('pending');
  const originalRevision = await revision.textContent();
  const originalUrl = page.url();
  const lookup = page.getByRole('button', { name: 'Finish project lookup' });
  await lookup.focus();

  const sample = await lookup.evaluate((button: HTMLButtonElement) => {
    const scroller = document.scrollingElement;
    if (!scroller) throw new Error('Missing document scroll container');
    history.replaceState({ ...history.state, revealSource: 'offset-regression' }, '');
    const state: unknown = history.state;
    const historyLength = history.length;
    const scrollTo: (options: ScrollToOptions) => void = scroller.scrollTo;
    return new Promise<{
      state: unknown;
      historyLength: number;
      revealedTop: number;
      eventTop: number;
    }>((resolve) => {
      Object.defineProperty(scroller, 'scrollTo', {
        configurable: true,
        value(options: ScrollToOptions) {
          Reflect.deleteProperty(scroller, 'scrollTo');
          scrollTo.call(scroller, options);
          const revealedTop = scroller.scrollTop;
          document.addEventListener(
            'scroll',
            () => resolve({ state, historyLength, revealedTop, eventTop: scroller.scrollTop }),
            { once: true },
          );
          // Model a position change after reveal() measured its result, before native delivery.
          queueMicrotask(() => (scroller.scrollTop = revealedTop - 7));
        },
      });
      button.click();
    });
  });
  expect(sample.eventTop).toBe(sample.revealedTop - 7);
  await expect(page.locator('#project-highlights')).toBeInViewport();
  await expect(lookup).toBeFocused();
  await page.waitForTimeout(SETTLE);
  await expect(page).toHaveURL(originalUrl);
  await expect(status).toHaveText('pending');
  expect(await revision.textContent()).toBe(originalRevision);
  expect(
    await page.evaluate(() => ({ state: history.state, historyLength: history.length })),
  ).toEqual({ state: sample.state, historyLength: sample.historyLength });

  await page.mouse.move(700, 500);
  await page.mouse.wheel(0, 240);
  await expect(page).toHaveURL(/keep=yes#project-(highlights|1|2)$/);
});

test('a real wheel immediately after fallback can publish the next scroll normally', async ({
  page,
}) => {
  await page.goto(missingUrl);
  await expect(page.getByLabel('Restoration state')).toHaveText('pending');
  await page.getByRole('button', { name: 'Finish project lookup' }).click();
  await expect(page.locator('#project-highlights')).toBeInViewport();
  await expect(page).toHaveURL(/#projekt-99$/);

  await page.mouse.move(700, 500);
  await page.mouse.wheel(0, 240);
  await expect.poll(() => page.evaluate(() => location.href)).not.toMatch(/#projekt-99$/);
  await expect(page).toHaveURL(/keep=yes#project-(highlights|1|2)$/);
});

test('visible ID-less trigger is focused on Back without changing nested or document position', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 560 });
  await openReturnJourney(page);
  const trigger = page.getByTestId('skill-trigger');
  expect(await trigger.getAttribute('id')).toBeNull();
  await page.evaluate(() =>
    history.replaceState({ ...history.state, revealSource: 'skills-return' }, ''),
  );
  const historyState = await page.evaluate(() => history.state);
  const revision = await page.getByLabel('Restoration revision').textContent();
  const nestedPosition = await page.locator('.reveal-viewport').evaluate((el) => el.scrollTop);
  // A wrapped navigation bar can put the button below the document viewport. Complete
  // Playwright's click preparation before measuring the position Back must preserve.
  await trigger.scrollIntoViewIfNeeded();
  await expect(trigger).toBeInViewport({ ratio: 1 });
  const documentPosition = await page.evaluate(() => window.scrollY);

  await trigger.click();
  await expect(page).toHaveURL(/inspector=skills/);
  expect(await page.evaluate(() => window.scrollY)).toBe(documentPosition);
  await page.goBack();
  await expect(page).toHaveURL(/keep=yes#skills$/);
  await expect(page.getByLabel('Restoration state')).toHaveText('restored');
  await expect(page.getByLabel('Reveal result')).toHaveText(
    'The Skills button regained focus, and the list stayed still because it was already visible.',
  );
  await expect(trigger).toBeFocused();
  const restoredRevision = Number(await page.getByLabel('Restoration revision').textContent());
  expect(restoredRevision).toBeGreaterThan(Number(revision));
  await page.waitForTimeout(SETTLE);
  await expect(page.getByLabel('Restoration revision')).toHaveText(String(restoredRevision));
  expect(await page.locator('.reveal-viewport').evaluate((el) => el.scrollTop)).toBe(
    nestedPosition,
  );
  expect(await page.evaluate(() => window.scrollY)).toBe(documentPosition);
  const stateBeforeCorrection = await page
    .getByTestId('history-state-before-correction')
    .textContent();
  expect(JSON.parse(stateBeforeCorrection ?? 'null')).toEqual(
    await page.evaluate(() => history.state),
  );
  expect((await page.evaluate(() => history.state)).revealSource).toBe(historyState.revealSource);
  const correction = await readReturnCorrectionMeasurement(page);
  expect(correction.wasVisible).toBe(true);
  expect(correction.visibleAfter).toBe(true);
  expect(correction.focused).toBe(true);
  expect(correction.regionMoved).toBe(false);
  expect(correction.documentMoved).toBe(false);
  expect(correction.revealStarted).toBe(false);

  const accessibility = await new AxeBuilder({ page }).analyze();
  expect(accessibility.violations).toEqual([]);
});

test('the visible return scenario from the menu focuses its button without moving the list', async ({
  page,
}) => {
  await chooseScenarioFromMenu(page, 'Return to a button that is already visible');
  await expect(page).toHaveURL(/journey=return&target=visible#skills$/);
  await expect(page.getByLabel('Restoration state')).toHaveText('restored');
  const trigger = page.getByTestId('skill-trigger');
  expect(await trigger.getAttribute('id')).toBeNull();
  await expect
    .poll(() =>
      trigger.evaluate((button) => {
        const viewport = document.querySelector('.reveal-viewport')!.getBoundingClientRect();
        const header = document.querySelector('.reveal-sticky-header')!.getBoundingClientRect();
        const target = button.getBoundingClientRect();
        return target.top >= header.bottom + 12 && target.bottom <= viewport.bottom;
      }),
    )
    .toBe(true);

  const listPosition = await page
    .locator('.reveal-viewport')
    .evaluate((element) => element.scrollTop);
  const documentPosition = await page.evaluate(() => window.scrollY);
  await trigger.click();
  await expect(page).toHaveURL(/inspector=skills/);
  await page.goBack();

  await expect(page).toHaveURL(/journey=return&target=visible#skills$/);
  await expect(page.getByLabel('Reveal result')).toHaveText(
    'The Skills button regained focus, and the list stayed still because it was already visible.',
  );
  await expect(page.locator('main').getByRole('status')).toHaveCount(1);
  await expect(trigger).toBeFocused();
  expect(await trigger.evaluate((button) => getComputedStyle(button).outlineStyle)).toBe('solid');
  expect(await trigger.evaluate((button) => getComputedStyle(button).outlineWidth)).toBe('3px');
  const focusColors = await trigger.evaluate((button) => {
    const viewport = button.closest<HTMLElement>('.reveal-viewport');
    if (!viewport) throw new Error('Skills trigger has no scroll region');
    return {
      outline: getComputedStyle(button).outlineColor,
      background: getComputedStyle(viewport).backgroundColor,
    };
  });
  expect(contrastRatio(focusColors.outline, focusColors.background)).toBeGreaterThanOrEqual(3);
  await page.waitForTimeout(SETTLE);
  expect(await page.locator('.reveal-viewport').evaluate((element) => element.scrollTop)).toBe(
    listPosition,
  );
  expect(await page.evaluate(() => window.scrollY)).toBe(documentPosition);
});

test('a prepared header URL reveals its trigger after the Skills restoration', async ({ page }) => {
  await page.goto(headerReturnUrl);
  await expect(page.getByLabel('Restoration state')).toHaveText('restored');
  await expect(page.getByLabel('Restoration destination')).toHaveText('skills');
  await expect
    .poll(() =>
      page.getByTestId('skill-trigger').evaluate((button) => {
        const viewport = document.querySelector('.reveal-viewport')!.getBoundingClientRect();
        const header = document.querySelector('.reveal-sticky-header')!.getBoundingClientRect();
        const target = button.getBoundingClientRect();
        return target.top >= header.bottom + 10 && target.bottom <= viewport.bottom;
      }),
    )
    .toBe(true);
});

test('trigger hidden by the sticky header is revealed without moving the document', async ({
  page,
}) => {
  await chooseScenarioFromMenu(page, 'Return to a button hidden by the header');
  await expect(page).toHaveURL(/journey=return&target=header#skills$/);
  await expect(page.getByLabel('Restoration state')).toHaveText('restored');
  await expect(page.getByLabel('Restoration destination')).toHaveText('skills');
  const trigger = page.getByTestId('skill-trigger');
  await expect
    .poll(() =>
      trigger.evaluate((button) => {
        const viewport = document.querySelector('.reveal-viewport')!.getBoundingClientRect();
        const header = document.querySelector('.reveal-sticky-header')!.getBoundingClientRect();
        const target = button.getBoundingClientRect();
        return target.top >= header.bottom + 10 && target.bottom <= viewport.bottom;
      }),
    )
    .toBe(true);
  const initialRevision = Number(await page.getByLabel('Restoration revision').textContent());
  await trigger.click();
  await expect(page).toHaveURL(/inspector=skills/);
  const documentPosition = await page.evaluate(() => window.scrollY);

  await page.goBack();
  await expect(trigger).toBeFocused();
  await expect(page.getByLabel('Reveal result')).toHaveText(
    'The Skills button regained focus and the list moved to reveal it below the header.',
  );
  await expect(page.locator('main').getByRole('status')).toHaveCount(1);
  expect(await trigger.evaluate((button) => getComputedStyle(button).outlineStyle)).toBe('solid');
  expect(await trigger.evaluate((button) => getComputedStyle(button).outlineWidth)).toBe('3px');
  const correction = await readReturnCorrectionMeasurement(page);
  expect(correction.focused).toBe(true);
  expect(correction.wasVisible).toBe(false);
  expect(correction.visibleAfter).toBe(true);
  expect(correction.regionMoved).toBe(true);
  expect(correction.documentMoved).toBe(false);
  expect(correction.revealStarted).toBe(true);
  expect(correction.regionScrollAfter).not.toBe(correction.regionScrollBefore);
  expect(correction.documentScrollAfter).toBe(correction.documentScrollBefore);
  await expect
    .poll(() =>
      trigger.evaluate((button) => {
        const header = document.querySelector('.reveal-sticky-header')!.getBoundingClientRect();
        return button.getBoundingClientRect().top - header.bottom;
      }),
    )
    .toBeGreaterThanOrEqual(10);
  await expect
    .poll(() =>
      trigger.evaluate((button) => {
        const viewport = document.querySelector('.reveal-viewport')!.getBoundingClientRect();
        return button.getBoundingClientRect().bottom <= viewport.bottom;
      }),
    )
    .toBe(true);
  expect(await page.evaluate(() => window.scrollY)).toBe(documentPosition);
  const restoredRevision = Number(await page.getByLabel('Restoration revision').textContent());
  expect(restoredRevision).toBeGreaterThan(initialRevision);
  await page.waitForTimeout(SETTLE);
  await expect(page).toHaveURL(/journey=return&target=header#skills$/);
});

test('a superseded Skills attempt with the same fragment cannot focus or move the trigger', async ({
  page,
}) => {
  await openReturnJourney(page);
  const trigger = page.getByTestId('skill-trigger');
  const initialRevision = Number(await page.getByLabel('Restoration revision').textContent());
  await trigger.click();
  await expect(page).toHaveURL(/inspector=skills/);
  await page.getByRole('button', { name: 'Open another Skills view' }).click();
  await expect(page.getByLabel('Reveal result')).toHaveText(
    'The Skills list opened again. Back returns to the more recent view.',
  );
  const newerRevision = Number(await page.getByLabel('Restoration revision').textContent());
  expect(newerRevision).toBeGreaterThan(initialRevision);
  await expect(page.getByLabel('Restoration state')).toHaveText('restored');

  const documentPosition = await page.evaluate(() => window.scrollY);
  await page.goBack();
  await expect(page).toHaveURL(/keep=yes#skills$/);
  await expect(page.getByLabel('Restoration state')).toHaveText('restored');
  const returnedRevision = Number(await page.getByLabel('Restoration revision').textContent());
  expect(returnedRevision).toBeGreaterThan(newerRevision);
  await expect(trigger).not.toBeFocused();
  const nestedPosition = await page.locator('.reveal-viewport').evaluate((el) => el.scrollTop);
  await page.waitForTimeout(SETTLE);
  expect(await page.locator('.reveal-viewport').evaluate((el) => el.scrollTop)).toBe(
    nestedPosition,
  );
  expect(await page.evaluate(() => window.scrollY)).toBe(documentPosition);
});

test('a visitor can repeat the unavailable-project fallback from the scenario chooser', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Reveal', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Reveal an element without changing the link' }),
  ).toBeVisible();

  const unavailableProject = page.getByRole('link', { name: 'Open an unavailable project' });
  await unavailableProject.click();
  await expect(page).toHaveURL(/#projekt-99$/);
  await expect(page.getByLabel('Restoration state')).toHaveText('pending');
  await expect(page.getByLabel('Restoration destination')).toHaveText('projekt-99');
  await page.getByRole('button', { name: 'Finish project lookup' }).click();
  await expect(page.locator('#project-highlights')).toBeInViewport();
  await expect(
    page.getByText(
      'Project 99 was requested but not found. The address still points to #projekt-99.',
    ),
  ).toBeInViewport();
  await page.waitForTimeout(SETTLE);
  await expect(page).toHaveURL(/#projekt-99$/);

  await page.getByRole('link', { name: 'Choose a scenario' }).click();
  await expect(page).toHaveURL(/#\/reveal$/);
  await page.getByRole('link', { name: 'Return to a button that is already visible' }).click();
  await expect(page.getByLabel('Restoration state')).toHaveText('restored');
  await expect(page.getByLabel('Restoration destination')).toHaveText('skills');

  await page.getByRole('link', { name: 'Choose a scenario' }).click();
  await expect(page).toHaveURL(/#\/reveal$/);
  await unavailableProject.click();
  await expect(page).toHaveURL(/#projekt-99$/);
  await expect(page.getByLabel('Restoration state')).toHaveText('pending');
  await page.getByRole('button', { name: 'Finish project lookup' }).click();
  await expect(page.locator('#project-highlights')).toBeInViewport();
  await page.waitForTimeout(SETTLE);
  await expect(page).toHaveURL(/#projekt-99$/);

  await page.mouse.move(700, 500);
  await page.mouse.wheel(0, 240);
  await expect(page).toHaveURL(/#project-(highlights|1|2)$/);
});

test('Space activates the lookup button without canceling its pending project attempt', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Reveal', exact: true }).click();
  await page.getByRole('link', { name: 'Open an unavailable project' }).click();
  await expect(page.getByLabel('Restoration state')).toHaveText('pending');

  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Choose a scenario' })).toBeFocused();
  await page.keyboard.press('Tab');
  const howItWorks = page.getByText('How it works', { exact: true });
  await expect(howItWorks).toBeFocused();
  await page.keyboard.press('Tab');
  const lookupButton = page.getByRole('button', { name: 'Finish project lookup' });
  await expect(lookupButton).toBeFocused();
  await page.keyboard.press('Space');

  await expect(page.locator('#project-highlights')).toBeInViewport();
  await expect(page.getByLabel('Restoration state')).toHaveText('pending');
  await page.waitForTimeout(SETTLE);
  await expect(page).toHaveURL(/#projekt-99$/);
});

test('the scenario flow supports Tab and Enter from the main menu', async ({ page }) => {
  await page.goto('/');
  const revealLink = page.getByRole('link', { name: 'Reveal', exact: true });
  for (let index = 0; index < 8; index += 1) {
    await page.keyboard.press('Tab');
  }
  await expect(revealLink).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('heading', { name: 'Reveal an element without changing the link' }),
  ).toBeVisible();

  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  const unavailableProject = page.getByRole('link', { name: 'Open an unavailable project' });
  await expect(unavailableProject).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#projekt-99$/);
  await expect(page.getByRole('button', { name: 'Finish project lookup' })).toBeVisible();
});

test('the overview and each visitor scenario pass axe checks', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Reveal', exact: true }).click();
  const checkAccessibility = async () => {
    const accessibility = await new AxeBuilder({ page }).analyze();
    expect(accessibility.violations).toEqual([]);
  };

  await checkAccessibility();
  await page.getByRole('link', { name: 'Open an unavailable project' }).click();
  await checkAccessibility();
  await page.getByRole('link', { name: 'Choose a scenario' }).click();
  await page.getByRole('link', { name: 'Return to a button that is already visible' }).click();
  await checkAccessibility();
  await page.getByRole('link', { name: 'Choose a scenario' }).click();
  await page.getByRole('link', { name: 'Return to a button hidden by the header' }).click();
  await checkAccessibility();
});
