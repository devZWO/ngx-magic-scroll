import { expect, type Page } from '@playwright/test';
import { test } from './fixtures';

test.use({ baseURL: 'http://127.0.0.1:4211' });

const state = (page: Page) =>
  page.evaluate(() => ({
    entry: history.state?.__ngx_magic_scroll_position?.id,
    position: history.state?.__ngx_magic_scroll_position?.positions.book,
    marker: history.state?.marker,
    concurrent: history.state?.concurrent,
    length: history.length,
    top: document.querySelector('.port')!.scrollTop,
  }));

async function read(page: Page, top: number, marker: string) {
  await page.locator('.port').evaluate(
    (port, value) => {
      history.replaceState({ ...history.state, marker: value.marker }, '');
      port.scrollTop = value.top;
    },
    { top, marker },
  );
  await expect
    .poll(async () => (await state(page)).position)
    .toEqual({
      anchor: top >= 600 ? 'part-c' : 'part-b',
      displacement: -(top % 300),
    });
}

async function start(page: Page, policy: string) {
  // This fixture owns native scrolling so a browser fragment jump cannot mask
  // a library movement during a blocked traversal. The package changes no global setting.
  await page.addInitScript(() => {
    history.scrollRestoration = 'manual';
  });
  await page.goto('/reader/one?policy=' + policy + '#part-b');
  await expect.poll(async () => (await state(page)).top).toBe(300);
  await read(page, 340, 'one');
}

const second = (page: Page) => page.getByRole('link', { name: 'Second visit' });
const block = (page: Page) => page.getByRole('button', { name: 'Block next departure' }).click();

test('Back restores the passage relative to the current reading header', async ({ page }) => {
  await start(page, 'replace');
  await second(page).click();
  await expect(page.locator('#visit')).toHaveText('two');
  await read(page, 420, 'two');
  await page.addStyleTag({ content: '.reading-header { height: 28px; }' });
  await page.goBack();
  await expect(page.locator('#visit')).toHaveText('one');
  await expect
    .poll(async () =>
      page.locator('#part-b').evaluate((chapter) => {
        const header = document.querySelector('.reading-header')!.getBoundingClientRect();
        return {
          height: header.height,
          displacement: chapter.getBoundingClientRect().top - header.bottom,
        };
      }),
    )
    .toEqual({ height: 28, displacement: -40 });
  expect((await state(page)).top).toBe(312);
});

async function reject(
  page: Page,
  expected: 'other cancel' | 'publication cancel',
  { compensation = false, nativeBlur = false } = {},
) {
  const button = page.getByRole('button', { name: 'Reject' });
  await expect(button).toBeEnabled();
  const focus = page.getByRole('textbox');
  await focus.focus();
  // Observe from the guard decision through settlement, including intermediate movement.
  const trace = await page.locator('.port').evaluateHandle((port) => {
    const positions = [port.scrollTop];
    const record = () => positions.push(port.scrollTop);
    port.addEventListener('scroll', record);
    const focus = HTMLElement.prototype.focus;
    const calls: string[] = [];
    const scrollTo = port.scrollTo;
    port.scrollTo = new Proxy(scrollTo, {
      apply(method, target, args) {
        calls.push('scrollTo');
        return Reflect.apply(method, target, args);
      },
    });
    HTMLElement.prototype.focus = function (options) {
      calls.push(this.tagName);
      focus.call(this, options);
    };
    return () => {
      port.removeEventListener('scroll', record);
      port.scrollTo = scrollTo;
      HTMLElement.prototype.focus = focus;
      return { positions: [...new Set(positions)], calls, active: document.activeElement?.tagName };
    };
  });
  await button.evaluate((button) => (button as HTMLButtonElement).click());
  const results = page.locator('#events li');
  await expect(results.filter({ hasText: expected })).toHaveCount(1);
  if (compensation) {
    // Computed rollback finishes asynchronously. Keep both probes active until the return settles.
    await expect(results.filter({ hasText: 'not classified at start skip' })).toHaveCount(1);
    await expect(results.last()).toContainText('not classified at start skip');
  }
  const result = await trace.evaluate(async (finish) => {
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    return finish();
  });
  expect(result.calls).toEqual([]);
  expect(result.positions).toHaveLength(1);
  // Firefox may clear the active element during the Router's compensating traversal.
  // An application focus call or a focus transfer to the destination always fails.
  expect(nativeBlur ? ['INPUT', 'BODY'] : ['INPUT']).toContain(result.active);
}

test('a push with copied state after publication keeps Back and Forward independent', async ({
  page,
}) => {
  await start(page, 'replace');
  await read(page, 655, 'one');
  await expect(page).toHaveURL(/#part-c$/);
  const source = await state(page);
  await page.getByRole('button', { name: 'Visit with copied state' }).click();
  await expect(page.locator('#visit')).toHaveText('two');
  await expect.poll(async () => (await state(page)).top).toBe(300);
  await read(page, 420, 'two');
  const destination = await state(page);
  expect(destination.entry).not.toBe(source.entry);
  expect(destination.length).toBe(source.length + 1);
  await expect(page.locator('#events li').last()).toContainText('other end');
  await page.goBack();
  await expect
    .poll(() => state(page))
    .toMatchObject({ entry: source.entry, top: 655, marker: 'one' });
  await expect(page.locator('#events li').last()).toContainText('other end');
  await page.goForward();
  await expect
    .poll(() => state(page))
    .toMatchObject({ entry: destination.entry, top: 420, marker: 'two' });
  await expect(page.locator('#events li').last()).toContainText('other end');
});

test('rejecting a publication preserves the visit and later reading progress', async ({ page }) => {
  await start(page, 'replace');
  const source = await state(page);
  await block(page);
  await page.locator('.port').evaluate((port) => (port.scrollTop = 655));
  await reject(page, 'publication cancel');
  await expect(page).toHaveURL(/#part-b$/);
  expect(await state(page)).toMatchObject({
    entry: source.entry,
    top: 655,
    length: source.length,
    concurrent: 'kept',
  });
  await read(page, 685, 'later');
  await second(page).click();
  await expect(page.locator('#visit')).toHaveText('two');
  await page.goBack();
  await expect
    .poll(() => state(page))
    .toMatchObject({
      entry: source.entry,
      top: 685,
      marker: 'later',
      concurrent: 'kept',
    });
});

for (const policy of ['replace', 'computed']) {
  for (const direction of ['back', 'forward'] as const) {
    test(
      policy + ' continues a rejected ' + direction + ' without replay or cross-entry writes',
      async ({ page, browserName }) => {
        await start(page, policy);
        const one = await state(page);
        await second(page).click();
        await expect(page.locator('#visit')).toHaveText('two');
        await read(page, 420, 'two');
        const two = await state(page);
        expect(two.entry).not.toBe(one.entry);
        const back = direction === 'back';
        if (!back) {
          await page.goBack();
          await expect.poll(async () => (await state(page)).top).toBe(340);
        }
        const source = back ? two : one;
        const destination = back ? one : two;
        await block(page);
        expect((await state(page)).top).toBe(source.top);
        await page.getByRole('textbox').focus();
        await page.evaluate((delta) => history.go(delta), back ? -1 : 1);
        await expect(page.getByRole('button', { name: 'Reject' })).toBeEnabled();
        expect(await state(page)).toMatchObject({
          entry: destination.entry,
          marker: destination.marker,
          position: destination.position,
          top: source.top,
        });
        const computed = policy === 'computed';
        await reject(page, 'other cancel', {
          compensation: computed,
          nativeBlur: computed && browserName === 'firefox',
        });
        await expect(page.locator('#visit')).toHaveText(source.marker);
        await expect(page.locator('#events')).not.toContainText('publication');
        expect((await state(page)).top).toBe(source.top);
        await read(page, 365, 'resumed');
        const resumed = await state(page);
        expect(resumed.length).toBe(two.length);
        if (computed) {
          expect(resumed.entry).toBe(source.entry);
        } else {
          expect(resumed.entry).not.toBe(destination.entry);
          expect(resumed.entry).not.toBe(source.entry);
          expect(resumed.concurrent).toBe('kept');
        }
        // Replace overwrites the attempted slot. Computed returns to the original slot.
        await page.evaluate((delta) => history.go(delta), back === computed ? -1 : 1);
        const retained = computed ? destination : source;
        await expect
          .poll(() => state(page))
          .toMatchObject({
            entry: retained.entry,
            marker: retained.marker,
            position: retained.position,
            top: retained.top,
            ...(computed && { concurrent: 'kept' }),
          });
      },
    );
  }

  test(
    policy + ' keeps the reader and records a later chapter after rejected imperative departure',
    async ({ page }) => {
      await start(page, policy);
      await block(page);
      const before = await state(page);
      // Begin navigation from the actual scroll event, before its debounce can expire.
      await page.locator('.port').evaluate((port) => {
        port.addEventListener(
          'scroll',
          () => document.querySelector<HTMLAnchorElement>('a[href*="/reader/two"]')!.click(),
          { once: true },
        );
        port.scrollTop = 370;
      });
      await reject(page, 'other cancel');
      expect(await state(page)).toMatchObject({
        entry: before.entry,
        top: 370,
        length: before.length,
        concurrent: 'kept',
      });
      await expect(page.locator('#events')).not.toContainText('publication');
      await read(page, 655, 'later');
      await expect(page).toHaveURL(/#part-c$/);
      await second(page).click();
      await expect(page.locator('#visit')).toHaveText('two');
      await page.goBack();
      await expect
        .poll(() => state(page))
        .toMatchObject({ top: 655, marker: 'later', entry: before.entry });
    },
  );
}

test('opting out in place prevents progress repair after a rejected departure', async ({
  page,
}) => {
  await start(page, 'replace');
  const before = await state(page);
  await page.getByRole('button', { name: 'Disable history' }).click();
  await expect(page.getByRole('button', { name: 'Enable history' })).toBeVisible();
  expect(await state(page)).toEqual(before);
  await block(page);
  await second(page).click();
  await reject(page, 'other cancel');
  const after = await state(page);
  expect(after.entry).toBeUndefined();
  expect(after).toMatchObject({ top: before.top, length: before.length, concurrent: 'kept' });
  await expect(page).toHaveURL(/\/reader\/one\?policy=replace#part-b$/);
  await page.getByRole('button', { name: 'Enable history' }).click();
  await read(page, 385, 'resumed');
});

test('reused path destination falls back to the public fragment on opt-out', async ({ page }) => {
  await page.goto('/reader/off#part-a');
  await second(page).click();
  await expect.poll(async () => (await state(page)).top).toBe(300);
  await page.goBack();
  await expect(page.locator('#visit')).toHaveText('off');
  await expect.poll(async () => (await state(page)).top).toBe(0);
  expect((await state(page)).entry).toBeUndefined();
});
