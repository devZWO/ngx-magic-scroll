import { Component, Injector, signal, viewChild, viewChildren } from '@angular/core';
import { DOCUMENT, Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import {
  ActivatedRoute,
  DefaultUrlSerializer,
  NavigationCancel,
  NavigationEnd,
  NavigationSkipped,
  NavigationSkippedCode,
  NavigationStart,
  Router,
  type Navigation,
  type RouterEvent,
  type UrlTree,
} from '@angular/router';
import { BehaviorSubject, Subject } from 'rxjs';
import { onTestFinished } from 'vitest';
import {
  MagicScrollDirective,
  isMagicScrollPublication,
  ScrollAnchorDirective,
  type MagicScrollPosition,
  type ScrollAnchorVisibility,
} from 'ngx-magic-scroll';
import {
  MAGIC_SCROLL_OPTIONS,
  MagicScrollOptions,
  provideMagicScroll,
  resolveMagicScrollOptions,
} from './magic-scroll-options';
import { NO_SCROLL_SOURCE, readScrollSource, ScrollSource } from './scroll-source';
import { ScrollService, type ScrollOptions } from '../navigation/scroll-service';
import { HISTORY_POSITION_COORDINATOR } from '../navigation/history-position-coordinator';
import { NearestAnchorProvider } from '../navigation/nearest-anchor.provider';
import { createWaitForAnchorTask } from './wait-for-anchor';
import {
  MAGIC_SCROLL_ORIGIN_KEY,
  MAGIC_SCROLL_ORIGIN_SCROLL_SPY,
} from '../navigation/linked-route-fragment';

const publicationExtras = {
  replaceUrl: true,
  info: { [MAGIC_SCROLL_ORIGIN_KEY]: MAGIC_SCROLL_ORIGIN_SCROLL_SPY },
  state: { [MAGIC_SCROLL_ORIGIN_KEY]: MAGIC_SCROLL_ORIGIN_SCROLL_SPY },
};

const rect = (top: number, height = 30) => ({
  top,
  bottom: top + height,
  height,
  left: 0,
  right: 100,
  width: 100,
  x: 0,
  y: top,
  toJSON: () => ({}),
});
class Observer {
  static instances: Observer[] = [];
  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();
  constructor(readonly callback: (entries?: unknown[]) => void) {
    Observer.instances.push(this);
  }
}

class MutationObserverStub {
  static instances: MutationObserverStub[] = [];
  observe = vi.fn();
  disconnect = vi.fn();
  takeRecords = vi.fn(() => []);
  constructor(private readonly callback: MutationCallback) {
    MutationObserverStub.instances.push(this);
  }
  trigger() {
    this.callback([], this as unknown as MutationObserver);
  }
}

function prepareWaitObservers() {
  MutationObserverStub.instances = [];
  Observer.instances = [];
  vi.stubGlobal('MutationObserver', MutationObserverStub);
}

function setLayoutBox(element: HTMLElement, present = true) {
  element.getClientRects = () =>
    (present ? [element.getBoundingClientRect()] : []) as unknown as DOMRectList;
}

function deferredCommit() {
  let resolve!: (value: boolean) => void;
  const promise = new Promise<boolean>((settle) => (resolve = settle));
  return { promise, resolve };
}

interface RevealElementResult {
  readonly scrollable: HTMLElement;
  readonly scrollTop: number;
  readonly moved: boolean;
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', Observer);
  Observer.instances = [];
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  for (const property of ['clientWidth', 'clientHeight', 'scrollHeight', 'scrollTop'] as const) {
    Reflect.deleteProperty(document.documentElement, property);
  }
  Reflect.deleteProperty(window, 'CSS');
});

it('merges provider defaults hierarchically and preserves explicit false, zero and empty overrides', () => {
  const defaults = TestBed.inject(MAGIC_SCROLL_OPTIONS);
  expect(defaults.behavior).toEqual({ restoration: 'instant', interaction: 'smooth' });
  expect(defaults.historyPosition).toBe(false);
  const historyPosition = { regionKey: 'parent', isAnchorAbsent: () => false };
  const root = Injector.create({ providers: [provideMagicScroll()], parent: Injector.NULL });
  expect(root.get(MAGIC_SCROLL_OPTIONS)).toEqual(defaults);
  const parent = Injector.create({
    providers: [
      provideMagicScroll({
        anchorPrefixes: ['parent-'],
        headerSelector: '.header',
        headerOffset: 64,
        bottomOffset: 32,
        activationThreshold: 0.3,
        debounceTime: 1000,
        ignoreWhenInView: 'full',
        behavior: { restoration: 'auto', interaction: 'instant' },
        historyPosition,
      }),
    ],
    parent: root,
  });
  const child = Injector.create({
    providers: [provideMagicScroll({ anchorPrefixes: ['child-'] })],
    parent,
  });
  expect(child.get(MAGIC_SCROLL_OPTIONS)).toEqual({
    ...parent.get(MAGIC_SCROLL_OPTIONS),
    anchorPrefixes: ['child-'],
    anchorSelection: 'all',
  });
  expect(child.get(MAGIC_SCROLL_OPTIONS).historyPosition).toBe(historyPosition);
  expect(
    resolveMagicScrollOptions(child.get(MAGIC_SCROLL_OPTIONS), {
      historyPosition: { regionKey: 'child' },
    }).historyPosition,
  ).toEqual({ regionKey: 'child' });
  expect(
    resolveMagicScrollOptions(child.get(MAGIC_SCROLL_OPTIONS), {
      anchorPrefixes: [''],
      headerSelector: '',
      headerOffset: 0,
      bottomOffset: 0,
      activationThreshold: 0,
      debounceTime: 0,
      ignoreWhenInView: 'none',
      restoreOnDataChange: false,
      preserveOnResize: false,
      preserveOnLayoutChange: false,
      behavior: { restoration: 'smooth' },
      historyPosition: false,
    }),
  ).toEqual({
    anchorPrefixes: [''],
    anchorSelection: 'all',
    headerSelector: '',
    headerOffset: 0,
    bottomOffset: 0,
    activationThreshold: 0,
    debounceTime: 0,
    ignoreWhenInView: 'none',
    restoreOnDataChange: false,
    preserveOnResize: false,
    preserveOnLayoutChange: false,
    behavior: { restoration: 'smooth', interaction: 'instant' },
    historyPosition: false,
  });
});

it('resolves multiple anchor prefixes, empty prefix arrays, and explicit-only anchor selection strategies', () => {
  const rootDefaults = TestBed.inject(MAGIC_SCROLL_OPTIONS);

  // 1. Multiple prefixes resolution
  const multiPrefixInjector = Injector.create({
    providers: [provideMagicScroll({ anchorPrefixes: ['profile-', 'project_'] })],
  });
  expect(multiPrefixInjector.get(MAGIC_SCROLL_OPTIONS)).toEqual({
    ...rootDefaults,
    anchorPrefixes: ['profile-', 'project_'],
    anchorSelection: 'all',
  });

  // 2. Explicit-only selection strategy
  const explicitInjector = Injector.create({
    providers: [
      provideMagicScroll({
        anchorSelection: 'explicit',
        anchorPrefixes: ['ignored-prefix-'],
      }),
    ],
  });
  expect(explicitInjector.get(MAGIC_SCROLL_OPTIONS)).toEqual({
    ...rootDefaults,
    anchorPrefixes: ['ignored-prefix-'],
    anchorSelection: 'explicit',
  });

  // 3. Child overriding with empty prefix array (disables prefix matching)
  const emptyPrefixes = resolveMagicScrollOptions(multiPrefixInjector.get(MAGIC_SCROLL_OPTIONS), {
    anchorPrefixes: [],
  });
  expect(emptyPrefixes.anchorPrefixes).toEqual([]);
  expect(emptyPrefixes.anchorSelection).toBe('all');

  // 4. Overriding explicit mode back to all mode with new prefix
  const restoredAll = resolveMagicScrollOptions(explicitInjector.get(MAGIC_SCROLL_OPTIONS), {
    anchorSelection: 'all',
    anchorPrefixes: ['item-'],
  });
  expect(restoredAll.anchorSelection).toBe('all');
  expect(restoredAll.anchorPrefixes).toEqual(['item-']);
});

it('adapts omitted, plain, nested signal, resource and query sources without truthiness errors', () => {
  expect(readScrollSource(NO_SCROLL_SOURCE).ready).toBe(true);
  for (const value of [undefined, null]) {
    expect(readScrollSource(value).ready).toBe(false);
    expect(readScrollSource(signal(value)).ready).toBe(false);
  }
  for (const value of [
    [],
    0,
    false,
    '',
    {},
    { isLoading: 1 },
    { isLoading: () => false },
    { isLoading: () => false, value: 1, data: 1 },
  ]) {
    expect(readScrollSource(value)).toEqual({ ready: true, data: value });
  }
  const data = signal<unknown>(undefined);
  expect(readScrollSource(signal(data)).ready).toBe(false);
  data.set([]);
  expect(readScrollSource(signal(data))).toEqual({ ready: true, data: [] });
  const loading = signal(true);
  const query = { data, isLoading: loading };
  expect(readScrollSource(query).ready).toBe(false);
  loading.set(false);
  expect(readScrollSource(query)).toEqual({ ready: true, data: [] });
  const resource = { value: data, isLoading: loading };
  expect(readScrollSource(signal(resource))).toEqual({ ready: true, data: [] });
  const value = vi.fn(() => {
    throw new Error('Resource has no value');
  });
  const guarded = { value, isLoading: loading, hasValue: () => false };
  expect(readScrollSource(guarded).ready).toBe(false);
  expect(value).not.toHaveBeenCalled();
  expect(readScrollSource({ ...resource, hasValue: () => true })).toEqual({
    ready: true,
    data: [],
  });
});

@Component({
  imports: [MagicScrollDirective, ScrollAnchorDirective],
  template: `<div class="container" [style.overflow-y]="overflow()">
      <div magicScroll [scrollSource]="source()" [scrollOptions]="options()">
        <section id="item-1">
          @if (showLocal()) {
            <textarea id="note" scrollAnchor scrollAnchorVisibility="local"></textarea>
          }
        </section>
        <section id="item-2"></section>
        <section id="other" scrollAnchor></section>
        <section [scrollAnchor]="explicitId()"></section>
        <section id="excluded"></section>
        <section id=""></section>
      </div>
    </div>
    @if (showSecondRegion()) {
      <div magicScroll [scrollOptions]="secondOptions() ?? options()">
        @if (secondOptions()) {
          <section id="item-1"></section>
        }
        <section id="item-2"></section>
      </div>
    }`,
})
class Host {
  readonly source = signal<ScrollSource>(undefined);
  readonly options = signal<MagicScrollOptions>({ anchorPrefixes: ['item-'] });
  readonly overflow = signal('auto');
  readonly showLocal = signal(false);
  readonly showSecondRegion = signal(false);
  readonly secondOptions = signal<MagicScrollOptions | undefined>(undefined);
  readonly explicitId = signal('explicit');
  readonly scroll = viewChild.required(MagicScrollDirective);
  readonly scrolls = viewChildren(MagicScrollDirective);
}

@Component({
  imports: [ScrollAnchorDirective],
  template: `<div id="public" scrollAnchor></div>
    <textarea [scrollAnchor]="anchorId()" [scrollAnchorVisibility]="visibility()"></textarea>`,
})
class AnchorVisibilityHost {
  readonly anchorId = signal('note');
  readonly visibility = signal<ScrollAnchorVisibility>('local');
}

it('keeps public visibility by default and reflects bound IDs and visibility changes', () => {
  const fixture = TestBed.createComponent(AnchorVisibilityHost);
  fixture.detectChanges();

  const publicElement = fixture.nativeElement.querySelector('#public') as HTMLElement;
  const localElement = fixture.nativeElement.querySelector('#note') as HTMLElement;
  expect(publicElement.hasAttribute('data-scroll-anchor')).toBe(true);
  expect(publicElement.hasAttribute('data-scroll-anchor-visibility')).toBe(false);
  expect(localElement.id).toBe('note');
  expect(localElement.getAttribute('data-scroll-anchor-visibility')).toBe('local');

  fixture.componentInstance.anchorId.set('updated-note');
  fixture.componentInstance.visibility.set('public');
  fixture.detectChanges();

  const updatedElement = fixture.nativeElement.querySelector('#updated-note') as HTMLElement;
  expect(updatedElement.hasAttribute('data-scroll-anchor')).toBe(true);
  expect(updatedElement.hasAttribute('data-scroll-anchor-visibility')).toBe(false);
});

function setup(fragment: string | null = 'item-1', initialId?: number, initialOverflow = 'auto') {
  const routeFragment = new BehaviorSubject(fragment);
  const browser = new Subject<Parameters<Parameters<Location['subscribe']>[0]>[0]>();
  const scroll = {
    scroll: vi.fn(() => true),
    revealElement: vi.fn(
      (_target: HTMLElement, options?: ScrollOptions): RevealElementResult | undefined => ({
        scrollable: options?.scrollable ?? document.documentElement,
        scrollTop: options?.scrollable?.scrollTop ?? document.documentElement.scrollTop,
        moved: true,
      }),
    ),
  };
  const serializer = new DefaultUrlSerializer();
  let currentNav: {
    id?: number;
    extras?: { state?: unknown; info?: unknown };
    trigger?: string;
  } | null = initialId === undefined ? null : { id: initialId, trigger: 'popstate' };
  const router = {
    url: '/test?query=1',
    currentNavigation: () => currentNav,
    events: new Subject<RouterEvent>(),
    parseUrl: (url: string) => serializer.parse(url),
    serializeUrl: (tree: UrlTree) => serializer.serialize(tree),
    createUrlTree: vi.fn(),
    navigateByUrl: vi.fn((_tree: unknown, extras?: Navigation['extras']) => {
      currentNav = { extras, trigger: 'imperative' };
      return Promise.resolve(true);
    }),
    getCurrentNavigation: () => currentNav,
    get lastSuccessfulNavigation() {
      return currentNav;
    },
    setNavigation(extras?: Navigation['extras'], trigger = 'imperative', id?: number) {
      currentNav = { extras, trigger, id };
    },
    finishNavigation() {
      currentNav = null;
    },
  };
  TestBed.configureTestingModule({
    imports: [Host],
    providers: [
      { provide: DOCUMENT, useValue: document },
      { provide: ScrollService, useValue: scroll },
      { provide: ActivatedRoute, useValue: { fragment: routeFragment, snapshot: { fragment } } },
      { provide: Router, useValue: router },
      {
        provide: Location,
        useValue: { subscribe: (callback) => browser.subscribe(callback) } satisfies Pick<
          Location,
          'subscribe'
        >,
      },
    ],
  });
  const fixture = TestBed.createComponent(Host);
  const host = fixture.componentInstance;
  host.overflow.set(initialOverflow);
  fixture.detectChanges();
  const container = fixture.nativeElement.querySelector('.container') as HTMLElement;
  const region = fixture.nativeElement.querySelector('[magicScroll]') as HTMLElement;
  container.getBoundingClientRect = () => rect(100, 500);
  Object.defineProperty(container, 'clientHeight', { configurable: true, value: 500 });
  region.querySelector<HTMLElement>('#item-1')!.getBoundingClientRect = () => rect(110);
  region.querySelector<HTMLElement>('#item-2')!.getBoundingClientRect = () => rect(200);
  const render = () => {
    fixture.detectChanges();
    TestBed.tick();
  };
  return { fixture, host, container, region, render, scroll, routeFragment, router, browser };
}

function createNavigation(extras: Navigation['extras'] = {}): Navigation {
  const tree = new DefaultUrlSerializer().parse('/test?query=1#item-1');
  return {
    id: 1,
    initialUrl: tree,
    extractedUrl: tree,
    trigger: 'imperative',
    extras,
    previousNavigation: null,
    abort: () => undefined,
  };
}

describe('capturePosition', () => {
  function captureRow() {
    const env = setup(null);
    const first = env.region.querySelector<HTMLElement>('#item-1')!;
    const second = env.region.querySelector<HTMLElement>('#item-2')!;
    first.getBoundingClientRect = () => new DOMRect(0, 100, 100, 80);
    second.getBoundingClientRect = () => new DOMRect(110, 100, 100, 80);
    setLayoutBox(first);
    setLayoutBox(second);
    return { ...env, second, directive: env.host.scroll() };
  }

  it('keeps a deliberately selected second card and reads its fresh fractional displacement', () => {
    const { directive, second, container, region, scroll, router } = captureRow();
    const focus = document.createElement('button');
    region.append(focus);
    focus.focus();
    expect(directive.capturePosition()).toEqual({ anchor: 'item-1', displacement: 0 });
    expect(directive.scrollTo('item-2', { behavior: 'instant' })).toBe(true);
    const status = directive.restorationStatus();
    const top = container.scrollTop;
    scroll.scroll.mockClear();
    router.navigateByUrl.mockClear();

    let y = 100.75;
    second.getBoundingClientRect = () => new DOMRect(110, y, 100, 80);
    expect(directive.capturePosition()).toEqual({ anchor: 'item-2', displacement: 0.75 });
    y = 99.25;
    expect(directive.capturePosition()).toEqual({ anchor: 'item-2', displacement: -0.75 });
    expect(document.activeElement).toBe(focus);
    expect(container.scrollTop).toBe(top);
    expect(directive.liveAnchor()).toBe('item-2');
    expect(directive.restorationStatus()).toBe(status);
    expect(scroll.scroll).not.toHaveBeenCalled();
    expect(router.navigateByUrl).not.toHaveBeenCalled();
  });

  it.each(['shifted', 'removed', 'hidden', 'not overlapping'] as const)(
    'falls back to geometry without releasing a %s destination during capture',
    (change) => {
      const { directive, second, region } = captureRow();
      const originalRect = second.getBoundingClientRect;
      expect(directive.scrollTo('item-2', { behavior: 'instant' })).toBe(true);
      switch (change) {
        case 'shifted':
          second.getBoundingClientRect = () => new DOMRect(110, 103, 100, 80);
          break;
        case 'removed':
          second.remove();
          break;
        case 'hidden':
          second.style.visibility = 'hidden';
          break;
        case 'not overlapping':
          second.getBoundingClientRect = () => new DOMRect(110, 100, 100, 0);
          break;
      }
      expect(directive.capturePosition()).toEqual({ anchor: 'item-1', displacement: 0 });
      expect(directive.liveAnchor()).toBe('item-2');

      if (change === 'removed') region.append(second);
      second.style.visibility = '';
      second.getBoundingClientRect = originalRect;
      expect(directive.capturePosition()).toEqual({ anchor: 'item-2', displacement: 0 });
    },
  );

  it('does not establish a hold for an unsettled smooth destination during capture', () => {
    const { directive, second } = captureRow();
    const originalRect = second.getBoundingClientRect;
    second.getBoundingClientRect = () => new DOMRect(110, 1500, 100, 80);
    expect(directive.scrollTo('item-2', { behavior: 'smooth' })).toBe(true);
    second.getBoundingClientRect = originalRect;

    expect(directive.capturePosition()).toEqual({ anchor: 'item-1', displacement: 0 });
    expect(directive.capturePosition()).toEqual({ anchor: 'item-1', displacement: 0 });
    expect(directive.liveAnchor()).toBe('item-2');
  });

  it.each([-12.75, 0, 4.25])('captures a fresh, signed displacement of %s CSS pixels', (delta) => {
    const { host, container, region, scroll, router } = setup();
    const directive = host.scroll();
    const previous = directive.liveAnchor();
    const previousStatus = directive.restorationStatus();
    Object.defineProperty(container, 'clientTop', { value: 5 });
    region.querySelector<HTMLElement>('#item-1')!.getBoundingClientRect = () => rect(-500);
    region.querySelector<HTMLElement>('#item-2')!.getBoundingClientRect = () => rect(105 + delta);
    setLayoutBox(region.querySelector<HTMLElement>('#item-2')!);
    scroll.scroll.mockClear();

    expect(JSON.stringify(directive.capturePosition())).toBe(
      JSON.stringify({ anchor: 'item-2', displacement: delta }),
    );
    expect(directive.liveAnchor()).toBe(previous);
    expect(directive.restorationStatus()).toBe(previousStatus);
    expect(scroll.scroll).not.toHaveBeenCalled();
    expect(router.navigateByUrl).not.toHaveBeenCalled();
  });

  it.each(['no layout box', 'CSS-hidden'] as const)(
    'skips the nearest anchor with %s before choosing a measurable candidate',
    (kind) => {
      const { host, region } = setup(null);
      const first = region.querySelector<HTMLElement>('#item-1')!;
      const second = region.querySelector<HTMLElement>('#item-2')!;
      setLayoutBox(first, kind !== 'no layout box');
      if (kind === 'CSS-hidden') first.style.visibility = 'hidden';
      setLayoutBox(second);

      expect(host.scroll().capturePosition()).toEqual({ anchor: 'item-2', displacement: 100 });
      setLayoutBox(second, false);
      expect(host.scroll().capturePosition()).toBeNull();
    },
  );

  it('uses one synchronous header measurement with the configured gap for both reads', () => {
    const { host, region, render } = setup(null);
    const header = document.createElement('div');
    header.id = 'capture-header';
    let height = 0;
    const measureHeader = vi.fn(() => rect(0, height));
    header.getBoundingClientRect = measureHeader;
    region.append(header);
    host.options.set({
      anchorPrefixes: ['item-'],
      headerSelector: '#capture-header',
      headerOffset: 6.5,
    });
    const first = region.querySelector<HTMLElement>('#item-1')!;
    const second = region.querySelector<HTMLElement>('#item-2')!;
    first.getBoundingClientRect = () => rect(110, 110);
    second.getBoundingClientRect = () => rect(170.25, 500);
    setLayoutBox(first);
    setLayoutBox(second);
    render();
    expect(host.scroll().capturePosition()).toEqual({ anchor: 'item-1', displacement: 3.5 });

    height = 75;
    measureHeader.mockClear();
    expect(host.scroll().capturePosition()).toEqual({ anchor: 'item-2', displacement: -11.25 });
    expect(measureHeader).toHaveBeenCalledOnce();
  });

  it('measures the public ancestor rather than the geometrically active local target', () => {
    const { host, region, render } = setup(null);
    host.showLocal.set(true);
    render();
    const local = region.querySelector<HTMLElement>('#note')!;
    local.getBoundingClientRect = () => rect(110);
    setLayoutBox(local);
    const ancestor = region.querySelector<HTMLElement>('#item-1')!;
    ancestor.getBoundingClientRect = () => rect(50, 650);
    setLayoutBox(ancestor);
    setLayoutBox(region.querySelector<HTMLElement>('#item-2')!);
    expect(host.scroll().capturePosition()).toEqual({ anchor: 'item-1', displacement: -50 });
    setLayoutBox(ancestor, false);
    expect(host.scroll().capturePosition()).toBeNull();
    region.prepend(local);
    expect(host.scroll().capturePosition()).toBeNull();
  });

  it('returns null without eligible anchors, finite geometry or a browser view', () => {
    const { host, region, render } = setup(null);
    const directive = host.scroll();
    const originalView = document.defaultView;
    Object.defineProperty(document, 'defaultView', { value: null, configurable: true });
    try {
      expect(directive.capturePosition()).toBeNull();
    } finally {
      Object.defineProperty(document, 'defaultView', { value: originalView, configurable: true });
    }
    const target = region.querySelector<HTMLElement>('#item-1')!;
    setLayoutBox(target);
    target.getBoundingClientRect = () => rect(100);
    region.replaceChildren(target);
    const header = document.createElement('div');
    header.id = 'capture-test-header';
    header.getBoundingClientRect = () => rect(0, 0);
    region.append(header);
    host.options.set({ headerSelector: '#capture-test-header' });
    render();
    header.getBoundingClientRect = () => rect(0, Infinity);
    expect(directive.capturePosition()).toBeNull();
    host.options.set({ headerSelector: '#unrendered-header' });
    render();
    expect(directive.capturePosition()).toEqual({ anchor: 'item-1', displacement: 0 });
    host.options.set({ anchorPrefixes: [''], headerOffset: 0 });
    render();
    target.id = '#invalid-snapshot-id';
    expect(directive.capturePosition()).toBeNull();
    target.id = 'item-1';
    setLayoutBox(target, false);
    expect(directive.capturePosition()).toBeNull();
    region.replaceChildren();
    expect(directive.capturePosition()).toBeNull();
  });
});

describe('restorePosition', () => {
  function configurePort(
    container: HTMLElement,
    target: HTMLElement,
    layout: () => number,
    top = 50,
  ) {
    Object.defineProperties(container, {
      clientTop: { configurable: true, value: 4 },
      clientHeight: { configurable: true, value: 200 },
      scrollHeight: { configurable: true, value: 600 },
    });
    container.scrollTop = top;
    container.scrollTo = vi.fn((options: ScrollToOptions) => {
      container.scrollTop = options.top ?? container.scrollTop;
    }) as typeof container.scrollTo;
    target.getBoundingClientRect = () =>
      rect(container.getBoundingClientRect().top + 4 + layout() - container.scrollTop, 100);
    setLayoutBox(target);
  }

  function restoreFixture(fragment: string | null = null) {
    vi.useFakeTimers();
    prepareWaitObservers();
    const env = setup(fragment);
    env.host.source.set([]);
    env.host.options.set({
      anchorPrefixes: ['item-'],
      debounceTime: 10,
      preserveOnLayoutChange: false,
    });
    env.render();
    const geometry = TestBed.runInInjectionContext(() => new ScrollService());
    Object.assign(env.scroll, { measureAlignment: geometry.measureAlignment.bind(geometry) });
    const target = env.region.querySelector<HTMLElement>('#item-2')!;
    let layout = 150;
    configurePort(env.container, target, () => layout);
    return { ...env, target, shift: (amount: number) => (layout += amount) };
  }

  const frames = async (count = 5) => {
    await Promise.resolve();
    for (let index = 0; index < count; index++) vi.advanceTimersToNextFrame();
  };

  describe('browser history position opt-in', () => {
    const privateStateKey = '__ngx_magic_scroll_position';
    const url = '/test?query=1#item-1';
    const initial = { navigationId: 1, application: { custom: true } };

    function historyFixture(optIn = true) {
      history.replaceState(initial, '', url);
      onTestFinished(() => history.replaceState(null, '', '/'));
      const env = restoreFixture('item-1');
      const { host, target, router, render, container, browser, scroll, region } = env;
      const absent = signal(false);
      const line = document.createElement('div');
      line.id = 'history-test-header';
      region.prepend(line);
      let headerHeight = 0;
      line.getBoundingClientRect = () => rect(0, headerHeight);
      host.options.update((options) => ({
        ...options,
        debounceTime: 1200,
        headerSelector: '#history-test-header',
        preserveOnResize: false,
        restoreOnDataChange: false,
        ...(optIn && {
          historyPosition: { regionKey: 'document', isAnchorAbsent: () => absent() },
        }),
      }));
      render();
      scroll.scroll.mockClear();
      container.scrollTop = 180;
      container.dispatchEvent(new Event('scroll'));
      const release = host.scroll().suspendPublication();
      const pop = (
        state: Record<string, unknown>,
        id = 3,
        skipped = true,
        hooks: { beforeRouter?: () => void; beforeActivation?: () => void } = {},
      ) => {
        history.replaceState(state, '', url);
        browser.next({ pop: true, type: 'popstate', state, url });
        hooks.beforeRouter?.();
        router.setNavigation({ state }, 'popstate', id);
        hooks.beforeActivation?.();
        if (skipped)
          router.events.next(
            new NavigationSkipped(id, url, '', NavigationSkippedCode.IgnoredSameUrlNavigation),
          );
        else {
          router.events.next(
            new NavigationStart(id, url, 'popstate', { ...state, navigationId: id }),
          );
          router.events.next(new NavigationEnd(id, url, url));
        }
        router.finishNavigation();
        render();
      };
      const depart = (id: number) => {
        router.setNavigation({}, 'imperative', id);
        router.events.next(new NavigationStart(id, url, 'imperative'));
        const source: Record<string, unknown> = history.state;
        history.replaceState({ navigationId: id }, '', url);
        router.events.next(new NavigationEnd(id, url, url));
        router.finishNavigation();
        render();
        return source;
      };
      return {
        ...env,
        absent,
        pop,
        depart,
        release,
        setHeader: (height: number) => {
          headerHeight = height;
        },
        hide: () => setLayoutBox(target, false),
      };
    }

    it.each(['replacement', 'hidden', 'confirmed absent'])(
      'only falls back on confirmed absence after history movement (%s)',
      async (change) => {
        const { depart, pop, target, container, hide, absent, render, scroll } = historyFixture();
        const entry = depart(2);
        container.scrollTop = 0;
        pop(entry, 3, false);
        await frames(1);
        expect(container.scrollTop).toBe(180);
        if (change === 'replacement') {
          const replacement = document.createElement('section');
          replacement.id = target.id;
          target.replaceWith(replacement);
          setLayoutBox(replacement);
          replacement.getBoundingClientRect = () => rect(104 + 280 - container.scrollTop, 100);
        } else {
          hide();
          if (change === 'confirmed absent') absent.set(true);
        }
        render();
        await frames();
        render();
        await frames();
        render();
        expect(container.scrollTo).toHaveBeenCalledOnce();
        if (change === 'confirmed absent') {
          expect(scroll.scroll).toHaveBeenCalledExactlyOnceWith(
            'item-1',
            expect.objectContaining({ behavior: 'instant' }),
          );
        } else {
          expect(scroll.scroll).not.toHaveBeenCalled();
          expect(container.scrollTop).toBe(180);
        }
      },
    );

    it.each(['before activation', 'while waiting'])(
      'keeps the return pending when scrollTo misses its target %s',
      async (phase) => {
        const { depart, pop, host, target, container, hide, render, scroll } = historyFixture();
        const entry = depart(2);
        container.scrollTop = 0;
        hide();
        const miss = () => expect(host.scroll().scrollTo('missing-target')).toBe(false);
        pop(entry, 3, false, {
          beforeRouter: () => {
            if (phase === 'before activation') miss();
          },
        });
        if (phase === 'while waiting') miss();
        setLayoutBox(target);
        MutationObserverStub.instances.forEach((observer) => observer.trigger());
        render();
        await frames();
        expect(container.scrollTop).toBe(180);
        expect(scroll.scroll).not.toHaveBeenCalled();
      },
    );

    it('honours an eligible scrollTo even when the target is already in view', async () => {
      const { depart, pop, host, container, scroll } = historyFixture();
      const entry = depart(2);
      container.scrollTop = 0;
      pop(entry, 3, true, {
        beforeRouter: () => {
          scroll.scroll.mockReturnValueOnce(false);
          expect(host.scroll().scrollTo('item-2', { ignoreWhenInView: 'full' })).toBe(false);
        },
      });
      await frames();
      expect(scroll.scroll).toHaveBeenCalledOnce();
      expect(container.scrollTo).not.toHaveBeenCalled();
    });

    it.each([
      { skipped: false, press: 'drag' },
      { skipped: true, press: 'drag' },
      { skipped: false, press: 'stationary' },
      { skipped: true, press: 'content' },
    ])(
      'distinguishes scrollbar input from content before Router activation ($press, skipped: $skipped)',
      async ({ skipped, press }) => {
        const { depart, pop, container, scroll, render, target, hide } = historyFixture();
        const entry = depart(2);
        container.scrollTop = 0;
        mockScrollbar(container);
        hide();
        pop(entry, 3, skipped, {
          beforeRouter: () => {
            pressScrollbar(container, { clientX: press === 'content' ? 40 : 95 });
            if (press === 'drag') {
              container.scrollTop = 71;
              container.dispatchEvent(new Event('scroll'));
            }
          },
        });
        setLayoutBox(target);
        MutationObserverStub.instances.forEach((observer) => observer.trigger());
        render();
        await frames();
        expect(container.scrollTop).toBe(press === 'content' ? 180 : press === 'drag' ? 71 : 0);
        expect(scroll.scroll).not.toHaveBeenCalled();
      },
    );

    it('does not create private state without opt-in', () => {
      const { release } = historyFixture(false);
      vi.advanceTimersByTime(600);
      expect(history.state).toEqual(initial);
      release();
    });

    it('replays the deferred fragment once when a reused destination opts out', async () => {
      const { host, depart, pop, render, scroll, container } = historyFixture();
      const entry = depart(2);
      container.scrollTop = 0;
      const loading = signal(true);
      pop(entry, 3, false, {
        beforeActivation: () => {
          host.options.update((options) => ({ ...options, historyPosition: false }));
          host.source.set({ data: () => [], isLoading: loading });
        },
      });
      await frames();
      expect(scroll.scroll).not.toHaveBeenCalled();
      loading.set(false);
      render();
      await frames();
      render();
      expect(scroll.scroll).toHaveBeenCalledExactlyOnceWith(
        'item-1',
        expect.objectContaining({ behavior: 'instant' }),
      );
      expect(container.scrollTo).not.toHaveBeenCalled();
      expect(history.state).toEqual(entry);
    });

    it.each(['ready', 'loading', 'interrupted'])(
      'resumes capture after guard rejection when %s',
      async (mode) => {
        const { container, host, render, router, scroll, region, depart, pop, hide } =
          historyFixture();
        if (mode === 'interrupted') {
          const saved = depart(2);
          hide();
          pop(saved);
          region.dispatchEvent(new Event('wheel', { bubbles: true }));
          await frames();
        }
        if (mode === 'loading') host.source.set(undefined);
        render();
        router.setNavigation({}, 'imperative', 4);
        router.events.next(new NavigationStart(4, '/other', 'imperative'));
        container.scrollTop = 168;
        router.events.next(new NavigationCancel(4, '/other', 'guard rejected'));
        router.finishNavigation();
        render();
        await frames();
        vi.advanceTimersByTime(400);
        expect(scroll.scroll).not.toHaveBeenCalled();
        expect(container.scrollTo).not.toHaveBeenCalled();
        expect(history.state[privateStateKey].positions.document.displacement).toBe(
          mode === 'ready' ? -18 : -30,
        );
      },
    );

    it.each(['unchanged', 'superseded'])(
      'revalidates a %s spy update when a guard rejects departure',
      async (mode) => {
        const { release, router, render, container, host, region } = historyFixture();
        region.querySelector<HTMLElement>('#item-1')!.getBoundingClientRect = () =>
          rect(110 - container.scrollTop);
        release();
        router.setNavigation({}, 'imperative', 2);
        router.events.next(new NavigationStart(2, '/other', 'imperative'));
        container.dispatchEvent(new Event('scroll'));
        vi.advanceTimersByTime(1200);
        render();
        expect(host.scroll().liveAnchor()).toBe('item-2');
        expect(router.navigateByUrl).not.toHaveBeenCalled();
        if (mode === 'superseded') {
          // The new reading position has not passed debounce yet.
          container.scrollTop = 0;
          container.dispatchEvent(new Event('scroll'));
          expect(host.scroll().liveAnchor()).toBe('item-1');
        }
        router.events.next(new NavigationCancel(2, '/other', 'guard rejected'));
        router.finishNavigation();
        await Promise.resolve();
        render();
        vi.advanceTimersByTime(1200);
        render();
        expect(router.navigateByUrl).toHaveBeenCalledTimes(mode === 'unchanged' ? 1 : 0);
        expect(container.scrollTo).not.toHaveBeenCalled();
      },
    );

    it('uses fragment navigation for blank keys and missing snapshots', () => {
      const { host, render, scroll, pop, release } = historyFixture();
      pop({ navigationId: 9 });
      expect(scroll.scroll).toHaveBeenCalledExactlyOnceWith(
        'item-1',
        expect.objectContaining({ behavior: 'instant' }),
      );
      host.options.set({ historyPosition: { regionKey: '   ' } });
      render();
      const state = { navigationId: 10 };
      pop(state, 10);
      expect(history.state).toEqual(state);
      release();
    });

    it('keeps the existing fragment path when the coordinator is unavailable', () => {
      TestBed.overrideProvider(HISTORY_POSITION_COORDINATOR, { useValue: null });
      const { release } = historyFixture();
      vi.advanceTimersByTime(600);
      expect(history.state).toEqual(initial);
      release();
    });

    it('does not start restoring after scroll intent during the pending traversal', async () => {
      const { depart, pop, hide, container, region, render, target, scroll, release } =
        historyFixture();
      const entry = depart(2);
      hide();
      release();
      pop(entry, 3, false, {
        beforeActivation: () => {
          region.dispatchEvent(new Event('wheel', { bubbles: true }));
          container.dispatchEvent(new Event('scroll'));
          render();
        },
      });
      setLayoutBox(target);
      await frames();
      expect(container.scrollTo).not.toHaveBeenCalled();
      expect(scroll.scroll).not.toHaveBeenCalled();
    });

    it.each([
      { action: 'wheel', skipped: true },
      { action: 'wheel', skipped: false },
      { action: 'scrollTo', skipped: true },
      { action: 'scrollTo', skipped: false },
    ])(
      'respects $action before the Router starts (same URL skipped: $skipped)',
      async ({ action, skipped }) => {
        const { depart, pop, host, router, render, release, container, region, browser, scroll } =
          historyFixture();
        const entry = depart(2);
        container.scrollTop = 0;
        release();
        const button = document.createElement('button');
        region.append(button);
        button.focus();
        pop(entry, 3, skipped, {
          beforeRouter: () => {
            expect(router.currentNavigation()).toBeNull();
            if (action === 'wheel') {
              region.dispatchEvent(new Event('wheel', { bubbles: true }));
            } else {
              expect(host.scroll().scrollTo('item-2', { behavior: 'instant' })).toBe(true);
            }
            render();
            if (!skipped) browser.next({ pop: true, type: 'hashchange', url });
          },
        });
        await frames();
        vi.advanceTimersByTime(1300);
        render();
        expect(container.scrollTo).not.toHaveBeenCalled();
        expect(scroll.scroll).toHaveBeenCalledTimes(action === 'wheel' ? 0 : 1);
        expect(router.navigateByUrl).not.toHaveBeenCalled();
        expect(document.activeElement).toBe(button);
        expect(history.state).toEqual(entry);

        // Returning to the very same entry again is a different traversal.
        depart(4);
        pop(entry, 5);
        await frames();
        expect(container.scrollTop).toBe(180);
      },
    );

    it('does not replay the fragment when input precedes activation without a saved position', async () => {
      const { pop, region, container, scroll, render } = historyFixture();
      pop({ navigationId: 9 }, 3, false, {
        beforeRouter: () => region.dispatchEvent(new Event('wheel', { bubbles: true })),
      });
      await frames();
      render();
      expect(scroll.scroll).not.toHaveBeenCalled();
      expect(container.scrollTo).not.toHaveBeenCalled();
    });

    it.each([
      { replacement: 'malformed', status: 'unavailable' },
      { replacement: 'pre-aborted', status: 'cancelled' },
    ])(
      'keeps waiting for the saved position after a $replacement replacement',
      async ({ replacement, status }) => {
        const { depart, pop, host, hide, container, target, render, scroll } = historyFixture();
        const entry = depart(2);
        container.scrollTop = 0;
        hide();
        pop(entry);
        await frames();
        const controller = new AbortController();
        if (replacement === 'pre-aborted') controller.abort();
        const result = await host
          .scroll()
          .restorePosition(
            { anchor: target.id, displacement: replacement === 'malformed' ? NaN : 0 },
            controller,
          );
        expect(result.status).toBe(status);
        expect(container.scrollTo).not.toHaveBeenCalled();
        setLayoutBox(target);
        for (const observer of Observer.instances) observer.callback();
        render();
        await frames();
        expect(container.scrollTop).toBe(180);
        expect(scroll.scroll).not.toHaveBeenCalled();
      },
    );

    it('lets an admitted explicit restore replace a waiting history restore', async () => {
      const { depart, pop, host, hide, container, target, render, scroll } = historyFixture();
      const entry = depart(2);
      container.scrollTop = 0;
      hide();
      pop(entry);
      await frames();
      const explicit = host
        .scroll()
        .restorePosition({ anchor: target.id, displacement: 10 }, new AbortController());
      setLayoutBox(target);
      for (const observer of Observer.instances) observer.callback();
      render();
      await frames();
      expect((await explicit).status).toBe('completed');
      expect(container.scrollTop).toBe(140);
      expect(container.scrollTo).toHaveBeenCalledOnce();
      expect(scroll.scroll).not.toHaveBeenCalled();
    });

    it('stops a partial history movement and records the next independent scroll', async () => {
      const { host, region, depart, pop, render, container, scroll } = historyFixture();
      host.options.update((options) => ({ ...options, behavior: { restoration: 'smooth' } }));
      render();
      const entry = depart(2);
      container.scrollTop = 0;
      pop(entry);
      await frames(4);
      const partial = container.scrollTop;
      expect(partial).toBeGreaterThan(0);
      expect(partial).toBeLessThan(180);
      region.dispatchEvent(new Event('wheel', { bubbles: true }));
      container.dispatchEvent(new Event('scroll'));
      await frames(40);
      render();
      expect(container.scrollTop).toBe(partial);
      expect(scroll.scroll).not.toHaveBeenCalled();
      expect(history.state).toEqual(entry);
      container.scrollTop = 165;
      container.dispatchEvent(new Event('scroll'));
      vi.advanceTimersByTime(400);
      expect(history.state[privateStateKey].positions.document).toEqual({
        anchor: 'item-2',
        displacement: -15,
      });
    });

    function twoReadingPorts() {
      const env = historyFixture();
      const { host, render, container, scroll, depart } = env;
      host.secondOptions.set({ ...host.options(), historyPosition: { regionKey: 'preview' } });
      host.showSecondRegion.set(true);
      render();
      const preview = document.querySelectorAll<HTMLElement>('[magicScroll]')[1];
      preview.style.overflowY = 'auto';
      const other = preview.querySelector<HTMLElement>('#item-2')!;
      configurePort(preview, other, () => 210, 265);
      window.dispatchEvent(new Event('resize'));
      render();
      const entry = depart(2);
      expect(entry[privateStateKey]).toMatchObject({
        positions: {
          document: { anchor: 'item-2', displacement: -30 },
          preview: { anchor: 'item-2', displacement: -55 },
        },
      });
      preview.scrollTop = container.scrollTop = 0;
      scroll.scroll.mockClear();
      return { ...env, entry, preview, other };
    }

    it('restores independent opted-in ports as each becomes measurable', async () => {
      const { container, preview, entry, hide, target, pop, render, scroll } = twoReadingPorts();
      hide();
      pop(entry);
      await frames();
      expect([container.scrollTop, preview.scrollTop]).toEqual([0, 265]);
      setLayoutBox(target);
      render();
      await frames();
      expect([container.scrollTop, preview.scrollTop]).toEqual([180, 265]);
      expect(scroll.scroll).not.toHaveBeenCalled();
    });

    it.each(['document', 'preview'])(
      'withholds both snapshots on a shared physical port when %s becomes ready first',
      async (first) => {
        const { container, preview, other, target, entry, pop, render, scroll } = twoReadingPorts();
        const late = first === 'document' ? other : target;
        setLayoutBox(late, false);
        pop(entry);
        // Both keys were unique and both ports independent at registration and traversal.
        // Merge them before the queued frame, then let the other anchor appear.
        container.append(preview);
        preview.style.overflowY = 'visible';
        other.getBoundingClientRect = () => rect(314 - container.scrollTop, 100);
        await frames();
        setLayoutBox(late);
        render();
        await frames();
        render();
        expect(container.scrollTo).not.toHaveBeenCalled();
        expect(preview.scrollTo).not.toHaveBeenCalled();
        expect(scroll.scroll).not.toHaveBeenCalled();
        expect(history.state).toEqual(entry);
      },
    );

    it.each(['native', 'fallback'])(
      'withholds both snapshots on a shared %s document scrollport',
      async (kind) => {
        const { host, container, preview, entry, pop, render, scroll } = twoReadingPorts();
        const root = document.documentElement;
        const previous = Object.getOwnPropertyDescriptor(document, 'scrollingElement');
        const originalScroll = Object.getOwnPropertyDescriptor(root, 'scrollTo');
        const move = vi.fn();
        Object.defineProperty(document, 'scrollingElement', {
          configurable: true,
          value: kind === 'native' ? root : null,
        });
        Object.defineProperty(root, 'scrollTo', { configurable: true, value: move });
        onTestFinished(() => {
          if (previous) Object.defineProperty(document, 'scrollingElement', previous);
          else Reflect.deleteProperty(document, 'scrollingElement');
          if (originalScroll) Object.defineProperty(root, 'scrollTo', originalScroll);
          else Reflect.deleteProperty(root, 'scrollTo');
        });
        host.overflow.set('visible');
        preview.style.overflowY = 'visible';
        render();
        pop(entry);
        await frames();
        render();
        expect(move).not.toHaveBeenCalled();
        expect(container.scrollTo).not.toHaveBeenCalled();
        expect(preview.scrollTo).not.toHaveBeenCalled();
        expect(scroll.scroll).not.toHaveBeenCalled();
      },
    );

    it('uses the newly bound port when the application leaves one owner during the wait', async () => {
      const { host, container, preview, other, entry, pop, render, scroll, hide } =
        twoReadingPorts();
      hide();
      setLayoutBox(other, false);
      pop(entry);
      container.append(preview);
      preview.style.overflowY = 'visible';
      host.options.update((options) => ({ ...options, historyPosition: false }));
      other.getBoundingClientRect = () => rect(314 - container.scrollTop, 100);
      setLayoutBox(other);
      render();
      await frames();
      expect(preview.scrollTo).not.toHaveBeenCalled();
      expect(container.scrollTo).toHaveBeenCalledOnce();
      expect(container.scrollTop).toBe(265);
      expect(scroll.scroll).not.toHaveBeenCalled();
    });

    it('cancels without fragment fallback when the bound port changes after movement', async () => {
      const { container, region, target, entry, pop, render, scroll } = twoReadingPorts();
      pop(entry);
      await frames(1);
      expect(container.scrollTop).toBe(180);
      region.style.overflowY = 'auto';
      configurePort(region, target, () => 320);
      await frames();
      render();
      await frames();
      expect(container.scrollTo).toHaveBeenCalledOnce();
      expect(region.scrollTo).not.toHaveBeenCalled();
      expect(scroll.scroll).not.toHaveBeenCalled();
      region.scrollTop = 340;
      region.dispatchEvent(new Event('scroll'));
      vi.advanceTimersByTime(400);
      expect(history.state[privateStateKey].positions.document.displacement).toBe(-20);
    });

    it('cancels a smooth history restore when its region key becomes ambiguous', async () => {
      const { depart, pop, hide, host, render, target, absent, container, scroll } =
        historyFixture();
      host.options.update((options) => ({ ...options, behavior: { restoration: 'smooth' } }));
      render();
      const entry = depart(2);
      hide();
      pop(entry);
      const duplicate = TestBed.inject(HISTORY_POSITION_COORDINATOR)!.register(
        'document',
        () => null,
      );
      render();
      duplicate.unregister();
      setLayoutBox(target);
      absent.set(true);
      render();
      await frames();
      expect(container.scrollTo).not.toHaveBeenCalled();
      expect(scroll.scroll).not.toHaveBeenCalled();
    });

    it('records before the spy debounce, independent of publication, and restores into the new layout', async () => {
      const {
        target,
        scroll,
        container,
        region,
        render,
        router,
        depart,
        pop,
        setHeader,
        hide,
        release,
      } = historyFixture();
      vi.advanceTimersByTime(400);
      expect(history.state).toMatchObject({
        ...initial,
        [privateStateKey]: { positions: { document: { anchor: 'item-2', displacement: -30 } } },
      });
      expect(router.navigateByUrl).not.toHaveBeenCalled();
      const entry = depart(2);
      hide();
      container.scrollTop = 0;
      const button = document.createElement('button');
      region.append(button);
      button.focus();
      pop(entry, 3, false);
      await frames();
      expect(container.scrollTo).not.toHaveBeenCalled();
      expect(scroll.scroll).not.toHaveBeenCalled();
      setHeader(25);
      setLayoutBox(target);
      for (const observer of Observer.instances) observer.callback();
      render();
      await frames();
      expect(container.scrollTop).toBe(155);
      expect(document.activeElement).toBe(button);
      expect(router.navigateByUrl).not.toHaveBeenCalled();
      release();
    });

    describe('automatic history readiness', () => {
      function returningView() {
        const env = historyFixture();
        const { depart, host, container } = env;
        const entry = depart(2);
        container.scrollTop = 0;
        const loading = signal(true);
        const data = signal<unknown>(['cached']);
        host.source.set({ data, isLoading: loading });
        return { ...env, entry, loading, data };
      }

      it('does not move to a measurable cache even after a long wait and uses fresh geometry', async () => {
        const { entry, pop, loading, render, container, shift, scroll } = returningView();
        pop(entry);
        await frames();
        vi.advanceTimersByTime(60_000);
        expect(container.scrollTo).not.toHaveBeenCalled();
        expect(scroll.scroll).not.toHaveBeenCalled();
        shift(80);
        loading.set(false);
        render();
        await frames();
        expect(container.scrollTop).toBe(260);
        expect(container.scrollTo).toHaveBeenCalledOnce();
        expect(scroll.scroll).not.toHaveBeenCalled();
      });

      it('measures a replacement with the same id and the current header at the first frame', async () => {
        const { entry, pop, loading, render, target, container, setHeader, scroll } =
          returningView();
        pop(entry);
        loading.set(false);
        render();
        await Promise.resolve();
        const replacement = document.createElement('section');
        replacement.id = target.id;
        target.replaceWith(replacement);
        setLayoutBox(replacement);
        replacement.getBoundingClientRect = () => rect(104 + 280 - container.scrollTop, 100);
        setHeader(20);
        // The first frame invalidates the old element. Let the new wait settle.
        await frames(1);
        await frames();
        render();
        expect(container.scrollTop).toBe(290);
        expect(scroll.scroll).not.toHaveBeenCalled();
      });

      it('waits again when the DOM disappears between readiness and the first frame', async () => {
        const { entry, pop, loading, render, target, hide, container, scroll } = returningView();
        loading.set(false);
        pop(entry);
        await Promise.resolve();
        hide();
        await frames();
        render();
        expect(container.scrollTo).not.toHaveBeenCalled();
        expect(scroll.scroll).not.toHaveBeenCalled();
        setLayoutBox(target);
        for (const observer of Observer.instances) observer.callback();
        render();
        await frames();
        expect(container.scrollTop).toBe(180);
      });

      it.each(['waiting for DOM', 'queued frame', 'smooth start'])(
        'respects withdrawn data readiness while %s',
        async (phase) => {
          const { entry, pop, loading, render, host, target, hide, container, shift, scroll } =
            returningView();
          if (phase === 'smooth start')
            host.options.update((opts) => ({ ...opts, behavior: { restoration: 'smooth' } }));
          if (phase === 'waiting for DOM') hide();
          loading.set(false);
          pop(entry);
          if (phase === 'smooth start') await frames(1);
          else await Promise.resolve();
          loading.set(true);
          setLayoutBox(target);
          render();
          await frames(40);
          expect(container.scrollTop).toBe(0);
          expect(scroll.scroll).not.toHaveBeenCalled();
          shift(55);
          loading.set(false);
          render();
          await frames(45);
          expect(container.scrollTop).toBeCloseTo(235, 1);
        },
      );

      it.each(['gesture', 'navigation', 'teardown'])(
        'retires the loading visit on %s without delayed effects',
        async (cause) => {
          const {
            entry,
            pop,
            depart,
            loading,
            render,
            container,
            scroll,
            router,
            fixture,
            region,
            release,
            absent,
            target,
          } = returningView();
          release();
          pop(entry);
          await frames();
          const control = document.createElement('button');
          document.body.append(control);
          onTestFinished(() => control.remove());
          control.focus();
          if (cause === 'gesture') region.dispatchEvent(new Event('wheel', { bubbles: true }));
          else if (cause === 'navigation') depart(4);
          else fixture.destroy();
          const state: unknown = history.state;
          if (cause === 'gesture') {
            target.remove();
            absent.set(true);
          }
          loading.set(false);
          if (cause !== 'teardown') render();
          await frames();
          vi.advanceTimersByTime(1500);
          if (cause !== 'teardown') render();
          expect(container.scrollTo).not.toHaveBeenCalled();
          expect(scroll.scroll).not.toHaveBeenCalled();
          expect(router.navigateByUrl).not.toHaveBeenCalled();
          expect(history.state).toEqual(state);
          expect(document.activeElement).toBe(control);
        },
      );

      it('requires confirmed absence after a refresh before falling back once', async () => {
        const { entry, pop, loading, data, host, render, target, absent, container, scroll } =
          returningView();
        pop(entry);
        await frames();
        target.remove();
        const value = vi.fn();
        host.source.set({ isLoading: () => false, hasValue: () => false, value });
        render();
        await frames();
        expect(value).not.toHaveBeenCalled();
        host.source.set({ data, isLoading: loading });
        loading.set(false);
        for (const result of [undefined, ['partial'], []]) {
          data.set(result);
          render();
          await frames();
          expect(container.scrollTo).not.toHaveBeenCalled();
          expect(scroll.scroll).not.toHaveBeenCalled();
        }
        absent.set(true);
        render();
        await frames();
        render();
        await frames();
        render();
        expect(scroll.scroll).toHaveBeenCalledExactlyOnceWith(
          'item-1',
          expect.objectContaining({ behavior: 'instant' }),
        );
        expect(container.scrollTo).not.toHaveBeenCalled();
      });

      it('accepts a usable cache during refresh and does not replay a completed visit', async () => {
        const { entry, pop, host, loading, data, render, shift, container, scroll } =
          returningView();
        const usable = signal(true);
        host.source.set({ data, isLoading: () => loading() && !usable() });
        pop(entry);
        await frames();
        expect(container.scrollTop).toBe(180);
        render();
        usable.set(false);
        render();
        shift(80);
        data.set(['fresh']);
        loading.set(false);
        render();
        await frames();
        expect(container.scrollTo).toHaveBeenCalledOnce();
        expect(scroll.scroll).not.toHaveBeenCalled();
      });

      it('restores static content with no source binding', async () => {
        TestBed.overrideComponent(Host, {
          set: {
            template:
              '<div class="container" style="overflow-y:auto"><div magicScroll [scrollOptions]="options()"><section id="item-1"></section><section id="item-2"></section></div></div>',
          },
        });
        const { entry, pop, container } = returningView();
        pop(entry);
        await frames();
        expect(container.scrollTop).toBe(180);
      });

      it('admits explicit restoration during a refresh without resuming history afterwards', async () => {
        const { entry, pop, host, loading, render, container, scroll } = returningView();
        pop(entry);
        const done = host
          .scroll()
          .restorePosition({ anchor: 'item-2', displacement: 20 }, new AbortController());
        await frames();
        expect((await done).status).toBe('completed');
        expect(container.scrollTop).toBe(130);
        loading.set(false);
        render();
        await frames();
        expect(container.scrollTo).toHaveBeenCalledOnce();
        expect(scroll.scroll).not.toHaveBeenCalled();
      });
    });

    it('settles clamping without fragment fallback', async () => {
      const { depart, pop, container, scroll, shift } = historyFixture();
      const entry = depart(2);
      shift(1000);
      pop(entry);
      await frames();
      expect(container.scrollTop).toBe(400);
      expect(scroll.scroll).not.toHaveBeenCalled();
    });

    it.each(['removed', 'hidden', 'ineligible'])(
      'uses the fragment once for a confirmed %s target',
      async (kind) => {
        const { absent, depart, pop, target, scroll, render, hide, host } = historyFixture();
        const entry = depart(2);
        if (kind === 'removed') target.remove();
        else hide();
        pop(entry);
        await frames();
        expect(scroll.scroll).not.toHaveBeenCalled();
        if (kind === 'ineligible')
          host.options.update((options) => ({ ...options, anchorPrefixes: ['item-1'] }));
        absent.set(true);
        render();
        await frames();
        render();
        expect(scroll.scroll).toHaveBeenCalledExactlyOnceWith(
          'item-1',
          expect.objectContaining({ behavior: 'instant' }),
        );
        render();
        expect(scroll.scroll).toHaveBeenCalledOnce();
      },
    );

    it.each(['gesture', 'explicit scroll', 'new visit', 'destroy', 'disable'] as const)(
      'does not fall back or write a stale target after %s',
      async (override) => {
        const {
          depart,
          pop,
          hide,
          target,
          absent,
          region,
          fixture,
          host,
          container,
          scroll,
          render,
        } = historyFixture();
        const entry = depart(2);
        hide();
        pop(entry);
        switch (override) {
          case 'gesture':
            region.dispatchEvent(new Event('wheel', { bubbles: true }));
            break;
          case 'explicit scroll':
            host.scroll().scrollTo('item-1', { behavior: 'instant' });
            break;
          case 'new visit':
            depart(4);
            break;
          case 'destroy':
            fixture.destroy();
            break;
          case 'disable':
            host.options.set({ historyPosition: false });
            render();
            break;
        }
        scroll.scroll.mockClear();
        const state: unknown = history.state;
        absent.set(true);
        setLayoutBox(target);
        if (override !== 'destroy') render();
        await frames();
        vi.advanceTimersByTime(400);
        expect(scroll.scroll).not.toHaveBeenCalled();
        expect(container.scrollTo).not.toHaveBeenCalled();
        expect(history.state).toEqual(state);
      },
    );
  });

  function preservationFixture() {
    const env = restoreFixture();
    const { host, region, container, render, scroll } = env;
    host.options.update((options) => ({ ...options, restoreOnDataChange: true }));
    render();
    const rectAt = (top: number) => rect(104 + top - container.scrollTop, 80);
    const first = region.querySelector<HTMLElement>('#item-1')!;
    let firstTop = 54;
    first.getBoundingClientRect = () => rectAt(firstTop);
    setLayoutBox(first);
    const next = region.querySelector<HTMLElement>('#other')!;
    let nextTop = 174.25;
    next.getBoundingClientRect = () => rectAt(nextTop);
    setLayoutBox(next);
    const directive = host.scroll();
    container.dispatchEvent(new Event('scroll'));
    expect(directive.liveAnchor()).toBe('item-1');
    scroll.scroll.mockClear();
    return {
      ...env,
      directive,
      first,
      next,
      shiftFirst: (amount: number) => (firstTop += amount),
      shiftNext: (amount: number) => (nextTop += amount),
    };
  }

  it.each(['abort', 'target loss', 'supersession'] as const)(
    'rebases preservation after %s following actual movement',
    async (outcome) => {
      const { host, directive, target, container, render, router, scroll, shift, shiftNext } =
        preservationFixture();
      const controller = new AbortController();
      const focus = document.createElement('button');
      container.append(focus);
      focus.focus();
      const done = directive.restorePosition({ anchor: target.id, displacement: 0 }, controller);
      await frames(1);
      expect(container.scrollTop).toBe(150);
      // The viewport has moved, but the restore has not settled. A reflow takes the old
      // destination out of the reading area if it survives the interruption.
      shift(300);
      if (outcome === 'abort') {
        controller.abort();
      } else if (outcome === 'target loss') {
        target.remove();
        await frames(1);
      } else {
        const laterController = new AbortController();
        const later = directive.restorePosition(
          { anchor: 'item-missing', displacement: 0 },
          laterController,
        );
        await frames();
        expect(container.scrollTop).toBe(150);
        laterController.abort();
        await expect(later).resolves.toEqual({ status: 'cancelled' });
      }
      await expect(done).resolves.toEqual({
        status: outcome === 'target loss' ? 'unavailable' : 'cancelled',
      });
      expect(directive.liveAnchor()).toBe('other');
      expect(container.scrollTop).toBe(150);
      expect(container.scrollTo).toHaveBeenCalledOnce();
      expect(scroll.scroll).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(focus);
      container.dispatchEvent(new Event('scroll'));
      vi.advanceTimersByTime(10);
      render();
      expect(router.navigateByUrl).not.toHaveBeenCalled();

      shiftNext(25);
      scroll.scroll.mockImplementationOnce(() => {
        container.scrollTop += 25;
        return true;
      });
      window.dispatchEvent(new Event('resize'));
      await frames();
      expect(scroll.scroll).toHaveBeenLastCalledWith(
        'other',
        expect.objectContaining({ displacement: 24.25 }),
      );
      scroll.scroll.mockClear();
      shiftNext(20);
      host.source.set(['later data']);
      render();
      expect(scroll.scroll).toHaveBeenCalledWith(
        'other',
        expect.objectContaining({ displacement: 24.25 }),
      );
      expect(router.navigateByUrl).not.toHaveBeenCalled();
    },
  );

  it('keeps the previous baseline when an attempted restore scroll does not move', async () => {
    const { directive, container, target, scroll, shiftFirst } = preservationFixture();
    vi.mocked(container.scrollTo).mockImplementation(() => undefined);
    const controller = new AbortController();
    const done = directive.restorePosition({ anchor: target.id, displacement: 0 }, controller);
    await frames(1);
    expect(container.scrollTo).toHaveBeenCalledOnce();
    expect(container.scrollTop).toBe(50);
    shiftFirst(25);
    controller.abort();
    await expect(done).resolves.toEqual({ status: 'cancelled' });
    expect(directive.liveAnchor()).toBe('item-1');

    window.dispatchEvent(new Event('resize'));
    await frames();
    expect(scroll.scroll).toHaveBeenCalledWith(
      'item-1',
      expect.objectContaining({ displacement: 4 }),
    );
  });

  it.each(['no layout boxes', 'non-finite displacement'])(
    'invalidates the previous baseline after movement with %s',
    async (geometry) => {
      const { directive, target, first, next, container, scroll } = preservationFixture();
      const controller = new AbortController();
      const done = directive.restorePosition({ anchor: target.id, displacement: 0 }, controller);
      await frames(1);
      expect(container.scrollTop).toBe(150);
      if (geometry === 'no layout boxes') {
        setLayoutBox(first, false);
        setLayoutBox(next, false);
        setLayoutBox(target, false);
      } else {
        Object.defineProperty(container, 'clientTop', { configurable: true, value: Infinity });
      }
      controller.abort();
      await expect(done).resolves.toEqual({ status: 'cancelled' });
      expect(directive.liveAnchor()).toBeNull();

      window.dispatchEvent(new Event('resize'));
      await frames();
      expect(scroll.scroll).not.toHaveBeenCalled();
    },
  );

  it('does not let a queued passive refresh replace a newer smooth destination', async () => {
    const { host, directive, container, region, router, render } = preservationFixture();
    host.options.update((options) => ({ ...options, restoreOnDataChange: false }));
    render();
    router.setNavigation({}, 'imperative', 1);
    router.url = '/test?query=2';
    router.events.next(new NavigationEnd(1, router.url, router.url));
    router.finishNavigation();
    render();
    const refresh = MutationObserverStub.instances.find((observer) =>
      observer.observe.mock.calls.some(([element]) => element === region),
    );
    expect(refresh).toBeDefined();
    const restored = directive.restorePosition(
      { anchor: 'item-2', displacement: 0 },
      new AbortController(),
    );
    await frames();
    await expect(restored).resolves.toEqual({ status: 'completed' });
    expect(directive.scrollTo('item-1', { behavior: 'smooth' })).toBe(true);
    expect(container.scrollTop).toBe(150);

    refresh!.trigger();
    expect(directive.liveAnchor()).toBe('item-1');
  });

  it('recovers after a restored anchor is removed without publishing until independent scrolling', async () => {
    const { host, directive, target, container, router, scroll, render, shiftNext } =
      preservationFixture();
    const focus = document.createElement('button');
    container.append(focus);
    focus.focus();
    const done = directive.restorePosition(
      { anchor: target.id, displacement: 0 },
      new AbortController(),
    );
    await frames();
    await expect(done).resolves.toEqual({ status: 'completed' });
    expect(directive.liveAnchor()).toBe('item-2');
    expect(container.scrollTop).toBe(150);

    target.remove();
    host.source.set(['after removal']);
    render();
    expect(directive.liveAnchor()).toBe('other');
    expect(container.scrollTop).toBe(150);
    expect(document.activeElement).toBe(focus);
    expect(container.scrollTo).toHaveBeenCalledOnce();
    expect(scroll.scroll).not.toHaveBeenCalled();
    container.dispatchEvent(new Event('scroll'));
    vi.advanceTimersByTime(10);
    render();
    expect(router.navigateByUrl).not.toHaveBeenCalled();

    shiftNext(30);
    scroll.scroll.mockImplementationOnce(() => {
      container.scrollTop += 30;
      return true;
    });
    window.dispatchEvent(new Event('resize'));
    await frames();
    expect(scroll.scroll).toHaveBeenCalledOnce();
    expect(scroll.scroll).toHaveBeenCalledWith(
      'other',
      expect.objectContaining({ displacement: 24.25 }),
    );
    expect(container.scrollTop).toBe(180);
    container.dispatchEvent(new Event('scroll'));
    vi.advanceTimersByTime(10);
    render();
    expect(router.navigateByUrl).not.toHaveBeenCalled();

    container.scrollTop = 54;
    container.dispatchEvent(new Event('scroll'));
    expect(directive.liveAnchor()).toBe('item-1');
    vi.advanceTimersByTime(9);
    render();
    expect(router.navigateByUrl).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    render();
    expect(router.navigateByUrl).toHaveBeenCalledOnce();
    expect(router.createUrlTree).toHaveBeenCalledWith(
      [],
      expect.objectContaining({ fragment: 'item-1' }),
    );
  });

  it('repeatedly captures a restored second card rather than the row leader', async () => {
    const { host, target, region, container, router, shift } = restoreFixture();
    const directive = host.scroll();
    const first = region.querySelector<HTMLElement>('#item-1')!;
    first.getBoundingClientRect = () =>
      new DOMRect(-100, target.getBoundingClientRect().top, 100, 100);
    setLayoutBox(first);
    expect(directive.capturePosition()?.anchor).toBe('item-1');
    const done = directive.restorePosition(
      { anchor: 'item-2', displacement: -8 },
      { signal: new AbortController().signal },
    );
    await frames();
    await expect(done).resolves.toEqual({ status: 'completed' });
    const status = directive.restorationStatus();
    const top = container.scrollTop;

    expect(directive.capturePosition()).toEqual({ anchor: 'item-2', displacement: -8 });
    shift(0.5);
    expect(directive.capturePosition()).toEqual({ anchor: 'item-2', displacement: -7.5 });
    window.dispatchEvent(new Event('resize'));
    await frames();
    expect(container.scrollTop).toBe(top);
    expect(directive.liveAnchor()).toBe('item-2');
    expect(directive.restorationStatus()).toBe(status);
    expect(router.navigateByUrl).not.toHaveBeenCalled();
  });

  it.each([-15.25, 0, 12.5])(
    'round-trips %s CSS pixels after a layout and offset change',
    async (displacement) => {
      const { host, container, target, region, render, shift, router, scroll } = restoreFixture();
      const directive = host.scroll();
      region.querySelector<HTMLElement>('#item-1')!.getBoundingClientRect = () => rect(-1000);
      container.scrollTop = 150 - displacement;
      const focus = document.createElement('button');
      region.append(focus);
      focus.focus();
      const before = directive.restorationStatus();
      const snapshot = JSON.parse(
        JSON.stringify(directive.capturePosition()),
      ) as MagicScrollPosition;
      expect(snapshot).toEqual({ anchor: 'item-2', displacement });
      shift(60);
      const done = directive.restorePosition(snapshot, { signal: new AbortController().signal });
      await frames(1);
      container.dispatchEvent(new Event('scroll'));
      shift(20);
      host.options.update((options) => ({ ...options, headerOffset: 17 }));
      render();
      window.dispatchEvent(new Event('resize'));
      await frames();
      await expect(done).resolves.toEqual({ status: 'completed' });
      expect(target.getBoundingClientRect().top - 121).toBeCloseTo(displacement);
      expect(document.activeElement).toBe(focus);
      expect(directive.restorationStatus()).toBe(before);
      expect(directive.liveAnchor()).toBe('item-2');
      expect(scroll.scroll).not.toHaveBeenCalled();
      container.dispatchEvent(new Event('scroll'));
      vi.advanceTimersByTime(50);
      render();
      expect(router.navigateByUrl).not.toHaveBeenCalled();
      container.scrollTop += 20;
      container.dispatchEvent(new Event('scroll'));
      vi.advanceTimersByTime(50);
      render();
      expect(router.navigateByUrl).toHaveBeenCalledOnce();
    },
  );

  it('resumes live tracking and debounced publication on the first scroll after rebinding', async () => {
    const { host, region, container, target, render, router } = restoreFixture();
    const directive = host.scroll();
    const done = directive.restorePosition(
      { anchor: 'item-2', displacement: 0 },
      { signal: new AbortController().signal },
    );
    await frames();
    await expect(done).resolves.toEqual({ status: 'completed' });
    const restoredTop = container.scrollTop;

    window.dispatchEvent(new Event('resize'));
    await frames();
    container.dispatchEvent(new Event('scroll'));
    vi.advanceTimersByTime(10);
    render();
    expect(directive.liveAnchor()).toBe('item-2');
    expect(router.navigateByUrl).not.toHaveBeenCalled();

    host.overflow.set('visible');
    host.options.update((options) => ({ ...options, preserveOnResize: false }));
    render();
    window.dispatchEvent(new Event('resize'));
    const root = document.documentElement;
    region.querySelector<HTMLElement>('#item-1')!.getBoundingClientRect = () =>
      rect(150 - root.scrollTop);
    target.getBoundingClientRect = () => rect(1100 - root.scrollTop);
    root.scrollTop = 150;
    container.dispatchEvent(new Event('scroll'));
    expect(directive.liveAnchor()).toBe('item-2');
    document.dispatchEvent(new Event('scroll'));
    expect(container.scrollTop).toBe(restoredTop);
    expect(directive.liveAnchor()).toBe('item-1');
    vi.advanceTimersByTime(9);
    render();
    expect(router.navigateByUrl).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    render();
    expect(router.navigateByUrl).toHaveBeenCalledOnce();
    expect(router.createUrlTree).toHaveBeenCalledWith(
      [],
      expect.objectContaining({ fragment: 'item-1' }),
    );
  });

  it.each(['explicit', 'fallback', 'replacement', 'different event target'] as const)(
    'tracks document notifications with %s',
    async (context) => {
      const { host, target, render, router } = restoreFixture();
      host.overflow.set('visible');
      host.options.update((options) => ({ ...options, preserveOnResize: false }));
      render();
      const root = document.documentElement;
      const scrollingElement = context === 'fallback' ? root : document.body;
      let documentScroller = context === 'fallback' ? null : scrollingElement;
      const previous = Object.getOwnPropertyDescriptor(document, 'scrollingElement');
      Object.defineProperty(document, 'scrollingElement', {
        configurable: true,
        get: () => documentScroller,
      });
      onTestFinished(() => {
        if (previous) Object.defineProperty(document, 'scrollingElement', previous);
        else Reflect.deleteProperty(document, 'scrollingElement');
        scrollingElement.scrollTop = 0;
        scrollingElement.scrollLeft = 0;
      });
      Object.defineProperty(root, 'clientHeight', { configurable: true, value: 200 });
      if (typeof scrollingElement.scrollTo === 'function') {
        vi.spyOn(scrollingElement, 'scrollTo').mockImplementation(
          (options: number | ScrollToOptions, y?: number) => {
            const top = typeof options === 'number' ? y : options.top;
            scrollingElement.scrollTop = top ?? scrollingElement.scrollTop;
          },
        );
      }
      target.getBoundingClientRect = () => rect(150 - scrollingElement.scrollTop);
      setLayoutBox(target);
      const done = host
        .scroll()
        .restorePosition(
          { anchor: 'item-2', displacement: 0 },
          { signal: new AbortController().signal },
        );
      await frames();
      await expect(done).resolves.toEqual({ status: 'completed' });
      expect(scrollingElement.scrollTop).toBe(150);

      document.dispatchEvent(new Event('scroll'));
      vi.advanceTimersByTime(10);
      render();
      expect(router.navigateByUrl).not.toHaveBeenCalled();
      if (context === 'replacement') {
        documentScroller = root;
        root.scrollTop = 10;
      } else if (context !== 'different event target') {
        scrollingElement.scrollLeft += 10;
      }
      if (context === 'different event target') {
        scrollingElement.dispatchEvent(new Event('scroll', { bubbles: true }));
      } else {
        document.dispatchEvent(new Event('scroll'));
      }
      vi.advanceTimersByTime(10);
      render();
      expect(router.navigateByUrl).toHaveBeenCalledOnce();
    },
  );

  it.each([
    [1000, 0],
    [-1000, 400],
  ])('clamps displacement %s at %s', async (displacement, limit) => {
    const { host, container } = restoreFixture();
    const done = host
      .scroll()
      .restorePosition(
        { anchor: 'item-2', displacement },
        { signal: new AbortController().signal },
      );
    await frames();
    await expect(done).resolves.toEqual({ status: 'clamped' });
    expect(container.scrollTop).toBe(limit);
  });

  it('settles as clamped when the physical limit is 399.25 instead of 400', async () => {
    const { directive, container, router, render, shift } = preservationFixture();
    shift(250);
    const move = vi.fn((options?: ScrollToOptions | number) => {
      if (typeof options !== 'object' || options.top === undefined) {
        throw new Error('Expected a scrollTo options object with a top coordinate');
      }
      container.scrollTop = Math.min(options.top, 399.25);
    });
    container.scrollTo = move;
    const requestFrame = vi.spyOn(window, 'requestAnimationFrame');
    const settled = vi.fn();
    const done = directive.restorePosition(
      { anchor: 'item-2', displacement: -1000 },
      new AbortController(),
    );
    void done.then(settled);

    await frames(2);
    expect(container.scrollTop).toBe(399.25);
    expect(settled).not.toHaveBeenCalled();
    await frames(1);
    await Promise.resolve();
    expect(settled).toHaveBeenCalledExactlyOnceWith({ status: 'clamped' });
    expect(directive.capturePosition()).toEqual({ anchor: 'item-2', displacement: 0.75 });
    expect(move).toHaveBeenCalledExactlyOnceWith({ top: 400, behavior: 'instant' });
    requestFrame.mockClear();
    await frames(10);
    expect(requestFrame).not.toHaveBeenCalled();

    container.dispatchEvent(new Event('scroll'));
    vi.advanceTimersByTime(10);
    render();
    expect(router.navigateByUrl).not.toHaveBeenCalled();

    container.scrollTop = 54;
    container.dispatchEvent(new Event('scroll'));
    expect(directive.liveAnchor()).toBe('item-1');
    vi.advanceTimersByTime(10);
    render();
    expect(router.navigateByUrl).toHaveBeenCalledOnce();
    expect(router.createUrlTree).toHaveBeenCalledWith(
      [],
      expect.objectContaining({ fragment: 'item-1' }),
    );
  });

  it('does not displace a waiting restore with invalid snapshots or pre-aborted calls', async () => {
    const { host, target, container } = restoreFixture();
    const directive = host.scroll();
    const controller = new AbortController();
    const done = directive.restorePosition({ anchor: 'item-later', displacement: 0 }, controller);
    for (const input of [
      null,
      2,
      {},
      { anchor: 3 },
      { anchor: '' },
      { anchor: '#x' },
      { anchor: 'x' },
      ...[NaN, Infinity, '2', null].map((displacement) => ({ anchor: 'x', displacement })),
    ]) {
      await expect(
        directive.restorePosition(input as MagicScrollPosition, controller),
      ).resolves.toEqual({ status: 'unavailable' });
    }
    const aborted = new AbortController();
    aborted.abort();
    await expect(
      directive.restorePosition({ anchor: 'item-2', displacement: 0 }, aborted),
    ).resolves.toEqual({ status: 'cancelled' });
    await frames();
    expect(container.scrollTo).not.toHaveBeenCalled();
    target.id = 'item-later';
    MutationObserverStub.instances.at(-1)!.trigger();
    await frames();
    await expect(done).resolves.toEqual({ status: 'completed' });
  });

  it('rejects owned local and excluded targets, including ones that appear while waiting', async () => {
    const { host, region, target, container, render } = restoreFixture();
    host.showLocal.set(true);
    render();
    const controller = new AbortController();
    for (const anchor of ['note', 'excluded']) {
      await expect(
        host.scroll().restorePosition({ anchor, displacement: 0 }, controller),
      ).resolves.toEqual({ status: 'unavailable' });
    }
    const later = host
      .scroll()
      .restorePosition({ anchor: 'item-later', displacement: 0 }, controller);
    target.id = 'item-later';
    target.setAttribute('data-scroll-anchor-visibility', 'local');
    MutationObserverStub.instances.at(-1)!.trigger();
    await expect(later).resolves.toEqual({ status: 'unavailable' });
    expect(container.scrollTo).not.toHaveBeenCalled();
    expect(region.querySelector('#note')).not.toBeNull();
  });

  it('uses each region’s own target even when IDs coincide and leaves independent waits intact', async () => {
    const { host, target, container, render } = restoreFixture();
    host.showSecondRegion.set(true);
    render();
    const [first, second] = host.scrolls();
    const secondPort = document.querySelectorAll<HTMLElement>('[magicScroll]')[1];
    secondPort.style.overflowY = 'auto';
    configurePort(secondPort, secondPort.querySelector<HTMLElement>('#item-2')!, () => 210);
    const controller = new AbortController();
    setLayoutBox(target, false);
    const wait = first.waitForAnchor('item-2', controller);
    const firstRestore = first.restorePosition({ anchor: 'item-2', displacement: 5 }, controller);
    const secondRestore = second.restorePosition(
      { anchor: 'item-2', displacement: 10 },
      controller,
    );
    await frames();
    expect(container.scrollTo).not.toHaveBeenCalled();
    await expect(secondRestore).resolves.toEqual({ status: 'completed' });
    setLayoutBox(target);
    MutationObserverStub.instances.forEach((observer) => observer.trigger());
    await frames();
    await expect(wait).resolves.toEqual({ status: 'ready' });
    await expect(firstRestore).resolves.toEqual({ status: 'completed' });
    expect([container.scrollTop, secondPort.scrollTop]).toEqual([145, 200]);
  });

  it.each(['wait', 'smooth', 'correction'] as const)(
    'abort during %s prevents any late movement or publication',
    async (phase) => {
      const { host, target, container, render, router } = restoreFixture();
      const controller = new AbortController();
      const directive = host.scroll();
      const before = directive.liveAnchor();
      const focused = document.activeElement;
      const done = directive.restorePosition(
        { anchor: phase === 'wait' ? 'item-late' : target.id, displacement: 0 },
        { signal: controller.signal, behavior: phase === 'smooth' ? 'smooth' : 'instant' },
      );
      await frames(phase === 'smooth' ? 3 : 1);
      const calls = vi.mocked(container.scrollTo).mock.calls.length;
      expect(calls > 0).toBe(phase !== 'wait');
      controller.abort();
      expect(directive.liveAnchor()).toBe(phase === 'wait' ? before : 'item-2');
      target.id = 'item-late';
      render();
      MutationObserverStub.instances.forEach((observer) => observer.trigger());
      if (phase !== 'wait') container.dispatchEvent(new Event('scroll'));
      window.dispatchEvent(new Event('resize'));
      await frames(30);
      render();
      expect(container.scrollTo).toHaveBeenCalledTimes(calls);
      await expect(done).resolves.toEqual({ status: 'cancelled' });
      expect(directive.liveAnchor()).toBe(phase === 'wait' ? before : 'item-late');
      expect(router.navigateByUrl).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(focused);
    },
  );

  it('ends without a fallback when the target is replaced after the first movement', async () => {
    const { host, target, container } = restoreFixture();
    const done = host
      .scroll()
      .restorePosition({ anchor: target.id, displacement: 0 }, new AbortController());
    await frames(1);
    target.replaceWith(target.cloneNode());
    await frames();
    await expect(done).resolves.toEqual({ status: 'unavailable' });
    expect(container.scrollTo).toHaveBeenCalledOnce();
  });

  it('respects reduced motion and lets a later route win without changing its lifecycle', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    const { host, container, router, render, scroll } = restoreFixture();
    const directive = host.scroll();
    const controller = new AbortController();
    const first = directive.restorePosition(
      { anchor: 'item-2', displacement: 12 },
      { signal: controller.signal, behavior: 'smooth' },
    );
    await frames(1);
    expect(container.scrollTop).toBe(138);
    router.setNavigation({}, 'imperative', 2);
    const url = '/test#item-1';
    router.events.next(new NavigationStart(2, url));
    router.events.next(new NavigationEnd(2, url, url));
    render();
    await frames();
    await expect(first).resolves.toEqual({ status: 'cancelled' });
    expect(scroll.scroll).toHaveBeenCalledWith('item-1', expect.anything());
    expect(directive.restorationStatus()).toMatchObject({
      state: 'restored',
      destination: 'item-1',
    });
    expect(container.scrollTo).toHaveBeenCalledOnce();
  });

  it('lets the latest request win and cancels on a regional gesture or destruction', async () => {
    const { host, region, fixture, container } = restoreFixture();
    const directive = host.scroll();
    const controller = new AbortController();
    const restore = () =>
      directive.restorePosition({ anchor: 'item-later', displacement: 0 }, controller);
    const first = restore();
    const second = restore();
    await expect(first).resolves.toEqual({ status: 'cancelled' });
    region.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 10 }));
    await expect(second).resolves.toEqual({ status: 'cancelled' });
    const third = restore();
    fixture.destroy();
    await expect(third).resolves.toEqual({ status: 'cancelled' });
    await expect(restore()).resolves.toEqual({ status: 'cancelled' });
    expect(container.scrollTo).not.toHaveBeenCalled();
  });

  it('routes data readiness and layout signals to the pending restore and cancels it for a reset', async () => {
    const { host, render, container, scroll } = restoreFixture();
    host.options.update((options) => ({ ...options, restoreOnDataChange: true }));
    render();
    const done = host
      .scroll()
      .restorePosition({ anchor: 'item-late', displacement: 0 }, new AbortController());
    host.source.set(['new']);
    render();
    expect(scroll.scroll).not.toHaveBeenCalled();
    await host.scroll().resetToStartAfter(() => true);
    render();
    await expect(done).resolves.toEqual({ status: 'cancelled' });
    expect(container.scrollTop).toBe(0);
  });
});

// Exercise the public directive API and keep resolution aligned with fragment publication.
describe('resolvePublicAnchor', () => {
  it.each([
    { id: 'item-1', expected: 'item-1' },
    { id: '#item-1', expected: 'item-1' },
    { id: '##item-1', expected: null },
    { id: '', expected: null },
    { id: 'missing', expected: null },
    { id: 'excluded', expected: null },
    { id: 'note', expected: null },
  ])('resolves $id to $expected', ({ id, expected }) => {
    const { host, render } = setup(null);
    host.source.set([]);
    render();

    expect(host.scroll().resolvePublicAnchor(id)).toBe(expected);
  });

  it('resolves the nearest eligible public ancestor in the current DOM using current options', () => {
    const { host, region, render } = setup(null);
    host.source.set([]);
    host.showLocal.set(true);
    render();
    const localField = region.querySelector<HTMLElement>('#note')!;
    const firstSection = region.querySelector<HTMLElement>('#item-1')!;
    const secondSection = region.querySelector<HTMLElement>('#item-2')!;

    expect(host.scroll().resolvePublicAnchor('note')).toBe('item-1');

    secondSection.append(localField);
    expect(host.scroll().resolvePublicAnchor('note')).toBe('item-2');

    host.options.set({ anchorSelection: 'explicit' });
    render();
    expect(host.scroll().resolvePublicAnchor('note')).toBeNull();

    secondSection.setAttribute('data-scroll-anchor', '');
    expect(host.scroll().resolvePublicAnchor('note')).toBe('item-2');
    expect(firstSection.contains(localField)).toBe(false);
  });

  it('skips local and excluded ancestors and never crosses a nested region boundary', () => {
    const { host, region, render } = setup(null);
    host.source.set([]);
    host.showLocal.set(true);
    render();

    const localField = region.querySelector<HTMLElement>('#note')!;
    const section = region.querySelector<HTMLElement>('#item-1')!;
    section.setAttribute('data-scroll-anchor-visibility', 'local');
    const excludedAncestor = document.createElement('div');
    excludedAncestor.id = 'excluded-parent';
    const publicAncestor = document.createElement('article');
    publicAncestor.id = 'public-ancestor';
    publicAncestor.setAttribute('data-scroll-anchor', '');
    section.replaceWith(publicAncestor);
    publicAncestor.append(excludedAncestor, section);
    excludedAncestor.append(localField);

    expect(host.scroll().resolvePublicAnchor('note')).toBe('public-ancestor');

    const nestedRegion = document.createElement('div');
    nestedRegion.setAttribute('magicScroll', '');
    const nestedPublic = document.createElement('section');
    nestedPublic.id = 'nested-public';
    nestedPublic.setAttribute('data-scroll-anchor', '');
    const nestedLocal = document.createElement('textarea');
    nestedLocal.id = 'nested-local';
    nestedLocal.setAttribute('data-scroll-anchor', '');
    nestedLocal.setAttribute('data-scroll-anchor-visibility', 'local');
    nestedPublic.append(nestedLocal);
    nestedRegion.append(nestedPublic);
    region.append(nestedRegion);

    expect(host.scroll().resolvePublicAnchor('nested-public')).toBeNull();
    expect(host.scroll().resolvePublicAnchor('nested-local')).toBeNull();
  });

  it('returns null for a rendered local target without a public ancestor and does not write the URL', () => {
    const { host, region, render, router } = setup(null);
    host.source.set([]);
    host.showLocal.set(true);
    render();
    region.append(region.querySelector<HTMLElement>('#note')!);

    expect(host.scroll().resolvePublicAnchor('note')).toBeNull();
    expect(router.createUrlTree).not.toHaveBeenCalled();
    expect(router.navigateByUrl).not.toHaveBeenCalled();
  });

  it('rejects removed, foreign, unrendered, and disconnected-region targets', () => {
    const { host, container, region, render } = setup(null);
    host.source.set([]);
    render();

    const removed = region.querySelector<HTMLElement>('#item-1')!;
    removed.remove();
    expect(host.scroll().resolvePublicAnchor('item-1')).toBeNull();

    const foreign = document.createElement('section');
    foreign.id = 'foreign';
    foreign.setAttribute('data-scroll-anchor', '');
    container.append(foreign);
    expect(host.scroll().resolvePublicAnchor('foreign')).toBeNull();

    region.remove();
    expect(host.scroll().resolvePublicAnchor('item-2')).toBeNull();
  });

  it('matches scrollTo fragment publication and does not change state when queried repeatedly', () => {
    const { host, container, region, render, router } = setup(null);
    host.source.set([]);
    host.showLocal.set(true);
    render();
    const scroll = host.scroll();
    const localField = region.querySelector<HTMLElement>('#note')!;
    const initialActive = scroll.activeAnchor();
    const initialLive = scroll.liveAnchor();
    const initialRestoration = scroll.restorationStatus();
    const initialFocus = document.activeElement;
    const initialHash = window.location.hash;
    container.scrollTop = 42;
    const historyLength = window.history.length;
    const createUrlTreeCalls = router.createUrlTree.mock.calls.length;
    const navigationCalls = router.navigateByUrl.mock.calls.length;

    expect(scroll.resolvePublicAnchor('note')).toBe('item-1');
    expect(scroll.resolvePublicAnchor('#note')).toBe('item-1');
    expect(scroll.resolvePublicAnchor('note')).toBe('item-1');

    expect(router.createUrlTree).toHaveBeenCalledTimes(createUrlTreeCalls);
    expect(router.navigateByUrl).toHaveBeenCalledTimes(navigationCalls);
    expect(container.scrollTop).toBe(42);
    expect(document.activeElement).toBe(initialFocus);
    expect(window.location.hash).toBe(initialHash);
    expect(window.history.length).toBe(historyLength);
    expect(scroll.activeAnchor()).toBe(initialActive);
    expect(scroll.liveAnchor()).toBe(initialLive);
    expect(scroll.restorationStatus()).toEqual(initialRestoration);

    expect(scroll.scrollTo('note', { behavior: 'instant' })).toBe(true);
    TestBed.tick();
    expect(router.navigateByUrl).toHaveBeenCalledOnce();
    expect(isMagicScrollPublication(createNavigation(router.navigateByUrl.mock.calls[0][1]))).toBe(
      true,
    );

    expect(router.createUrlTree).toHaveBeenCalledWith(
      [],
      expect.objectContaining({ fragment: 'item-1' }),
    );
    expect(localField.id).toBe('note');
    expect(scroll.activeAnchor()).not.toBe(initialActive);
    expect(scroll.liveAnchor()).not.toBe(initialLive);
    expect(scroll.restorationStatus()).not.toEqual(initialRestoration);
  });

  it('classifies explicit scrollTo publication through the public predicate', () => {
    const { host, render, router } = setup(null);
    host.source.set([]);
    render();

    expect(host.scroll().scrollTo('item-2', { behavior: 'instant' })).toBe(true);
    TestBed.tick();

    expect(router.navigateByUrl).toHaveBeenCalledOnce();
    expect(isMagicScrollPublication(createNavigation(router.navigateByUrl.mock.calls[0][1]))).toBe(
      true,
    );
  });

  it('leaves ongoing restoration untouched and lets it complete normally', () => {
    const { host, render, scroll } = setup('item-2');
    const directive = host.scroll();
    const pending = directive.restorationStatus();

    expect(pending.state).toBe('pending');
    expect(directive.resolvePublicAnchor('item-1')).toBe('item-1');
    expect(directive.restorationStatus()).toEqual(pending);

    host.source.set([]);
    render();
    expect(directive.restorationStatus()).toEqual({
      state: 'restored',
      revision: 0,
      destination: 'item-2',
    });
    expect(scroll.scroll).toHaveBeenCalledOnce();
  });
});

function createDirectWaitForAnchor(
  host: HTMLElement,
  target: HTMLElement,
  signal: AbortSignal,
  documentRef: Document = document,
) {
  return createWaitForAnchorTask({
    document: documentRef,
    host,
    injector: TestBed.inject(Injector),
    signal,
    isCurrent: () => true,
    findTarget: () => target,
  });
}

async function expectImmediateWaitCancellation(
  waiting: Promise<{ readonly status: 'ready' | 'cancelled' | 'superseded' }>,
  controller: AbortController,
) {
  const result = await Promise.race([waiting, Promise.resolve({ status: 'pending' as const })]);
  if (result.status === 'pending') controller.abort();
  expect(result).toEqual({ status: 'cancelled' });
}

it('exposes generation-scoped restoration state and records a user-cancelled destination', () => {
  const { host, container, render, routeFragment } = setup('item-2');

  expect(host.scroll().restorationStatus()).toEqual({
    state: 'pending',
    revision: 0,
    destination: 'item-2',
  });

  host.source.set([1]);
  render();
  expect(host.scroll().restorationStatus()).toEqual({
    state: 'restored',
    revision: 0,
    destination: 'item-2',
  });

  host.source.set(undefined);
  routeFragment.next('item-1');
  render();
  expect(host.scroll().restorationStatus()).toEqual({
    state: 'pending',
    revision: 1,
    destination: 'item-1',
  });

  container.dispatchEvent(new Event('wheel'));
  expect(host.scroll().restorationStatus()).toEqual({
    state: 'cancelled',
    revision: 1,
    destination: 'item-1',
    reason: 'user-interaction',
  });

  routeFragment.next('item-2');
  render();
  expect(host.scroll().restorationStatus()).toEqual({
    state: 'pending',
    revision: 2,
    destination: 'item-2',
  });
});

it('starts idle when the initial route has no fragment', () => {
  const { host } = setup(null);

  expect(host.scroll().restorationStatus()).toEqual({
    state: 'idle',
    revision: 0,
  });
});

it('waits for a measurable local anchor without scrolling or publishing navigation state', async () => {
  const { host, region, scroll, router } = setup(null);
  prepareWaitObservers();
  const target = region.querySelector<HTMLElement>('#item-1')!;
  target.getBoundingClientRect = () => rect(5000) as DOMRect;
  setLayoutBox(target);
  const before = {
    activeAnchor: host.scroll().activeAnchor(),
    liveAnchor: host.scroll().liveAnchor(),
    restoration: host.scroll().restorationStatus(),
    scrollCalls: scroll.scroll.mock.calls.length,
  };

  await expect(
    host.scroll().waitForAnchor('#item-1', { signal: new AbortController().signal }),
  ).resolves.toEqual({ status: 'ready' });

  expect(host.scroll().activeAnchor()).toBe(before.activeAnchor);
  expect(host.scroll().liveAnchor()).toBe(before.liveAnchor);
  expect(host.scroll().restorationStatus()).toEqual(before.restoration);
  expect(scroll.scroll).toHaveBeenCalledTimes(before.scrollCalls);
  expect(router.navigateByUrl).not.toHaveBeenCalled();
  expect(
    MutationObserverStub.instances.every((observer) => observer.disconnect.mock.calls.length > 0),
  ).toBe(true);
});

it('observes a missing anchor until it is rendered and measurable', async () => {
  vi.useFakeTimers();
  const { host, region } = setup(null);
  prepareWaitObservers();
  const target = region.querySelector<HTMLElement>('#item-2')!;
  target.remove();
  const result = host.scroll().waitForAnchor('item-2', {
    signal: new AbortController().signal,
  });
  expect(MutationObserverStub.instances.length).toBeGreaterThan(0);
  vi.advanceTimersByTime(2000);

  const replacement = document.createElement('section');
  replacement.id = 'item-2';
  region.append(replacement);
  setLayoutBox(replacement);
  for (const observer of MutationObserverStub.instances) observer.trigger();

  await expect(result).resolves.toEqual({ status: 'ready' });
  expect(
    MutationObserverStub.instances.every((observer) => observer.disconnect.mock.calls.length > 0),
  ).toBe(true);
});

it('rechecks measurement when a ResizeObserver reports a newly available layout box', async () => {
  const { host, region } = setup(null);
  prepareWaitObservers();
  const target = region.querySelector<HTMLElement>('#item-2')!;
  target.getClientRects = () => [] as unknown as DOMRectList;
  const waiting = host.scroll().waitForAnchor('item-2', {
    signal: new AbortController().signal,
  });
  const observer = Observer.instances.at(-1)!;
  setLayoutBox(target);
  observer.callback();

  await expect(waiting).resolves.toEqual({ status: 'ready' });
  expect(observer.disconnect).toHaveBeenCalledOnce();
});

it('retargets ResizeObserver after the candidate node is replaced', async () => {
  const { host, region } = setup(null);
  prepareWaitObservers();
  const oldTarget = region.querySelector<HTMLElement>('#item-2')!;
  oldTarget.getClientRects = () => [] as unknown as DOMRectList;
  const waiting = host.scroll().waitForAnchor('item-2', {
    signal: new AbortController().signal,
  });
  const resizeObserver = Observer.instances.at(-1)!;
  const replacement = document.createElement('section');
  replacement.id = 'item-2';
  oldTarget.replaceWith(replacement);
  setLayoutBox(replacement);
  for (const observer of MutationObserverStub.instances) observer.trigger();

  await expect(waiting).resolves.toEqual({ status: 'ready' });
  expect(resizeObserver.unobserve).toHaveBeenCalledWith(oldTarget);
  expect(resizeObserver.disconnect).toHaveBeenCalledOnce();
});

it('rejects non-finite target coordinates until a finite layout box is reported', async () => {
  const { host, region } = setup(null);
  prepareWaitObservers();
  const target = region.querySelector<HTMLElement>('#item-2')!;
  target.getBoundingClientRect = () => ({ ...rect(200), x: Number.NaN });
  setLayoutBox(target);
  const waiting = host.scroll().waitForAnchor('item-2', {
    signal: new AbortController().signal,
  });
  let settled = false;
  void waiting.then(() => (settled = true));
  await Promise.resolve();
  expect(settled).toBe(false);

  target.getBoundingClientRect = () => rect(200) as DOMRect;
  Observer.instances.at(-1)!.callback();
  await expect(waiting).resolves.toEqual({ status: 'ready' });
});

it('does not resolve disconnected or nested-region candidates', async () => {
  const { region } = setup(null);
  prepareWaitObservers();
  const disconnectedTarget = region.querySelector<HTMLElement>('#item-2')!;
  disconnectedTarget.remove();
  setLayoutBox(disconnectedTarget);
  const disconnected = createDirectWaitForAnchor(
    region,
    disconnectedTarget,
    new AbortController().signal,
  );
  disconnected.start();
  disconnected.cancel('cancelled');
  await expect(disconnected.promise).resolves.toEqual({ status: 'cancelled' });

  const nestedRegion = document.createElement('div');
  nestedRegion.setAttribute('magicScroll', '');
  const nestedTarget = document.createElement('section');
  nestedRegion.append(nestedTarget);
  region.append(nestedRegion);
  setLayoutBox(nestedTarget);
  const nested = createDirectWaitForAnchor(region, nestedTarget, new AbortController().signal);
  nested.start();
  nested.cancel('cancelled');
  await expect(nested.promise).resolves.toEqual({ status: 'cancelled' });
});

it('makes task startup and completion idempotent and cleans up observer resources', async () => {
  const { region } = setup(null);
  prepareWaitObservers();
  const target = region.querySelector<HTMLElement>('#item-2')!;
  target.getClientRects = () => [] as unknown as DOMRectList;
  const task = createDirectWaitForAnchor(region, target, new AbortController().signal);
  task.start();
  const mutationObserverCount = MutationObserverStub.instances.length;
  const resizeObserverCount = Observer.instances.length;
  task.start();
  expect(MutationObserverStub.instances).toHaveLength(mutationObserverCount);
  expect(Observer.instances).toHaveLength(resizeObserverCount);

  task.cancel('cancelled');
  task.start();
  task.cancel('superseded');
  await expect(task.promise).resolves.toEqual({ status: 'cancelled' });
  expect(
    MutationObserverStub.instances.every((observer) => observer.disconnect.mock.calls.length > 0),
  ).toBe(true);
  expect(Observer.instances.every((observer) => observer.disconnect.mock.calls.length > 0)).toBe(
    true,
  );
});

it('returns cancelled for a pre-aborted task and when no browser window exists', async () => {
  const { region } = setup(null);
  prepareWaitObservers();
  const target = region.querySelector<HTMLElement>('#item-2')!;
  const abortedController = new AbortController();
  abortedController.abort();
  const preAborted = createDirectWaitForAnchor(region, target, abortedController.signal);
  preAborted.start();
  await expect(preAborted.promise).resolves.toEqual({ status: 'cancelled' });

  const originalView = document.defaultView;
  Object.defineProperty(document, 'defaultView', { value: null, configurable: true });
  const noWindow = createDirectWaitForAnchor(region, target, new AbortController().signal);
  noWindow.start();
  Object.defineProperty(document, 'defaultView', { value: originalView, configurable: true });
  await expect(noWindow.promise).resolves.toEqual({ status: 'cancelled' });
});

it('uses render checks when MutationObserver and ResizeObserver are unavailable', async () => {
  const { region, render } = setup(null);
  vi.stubGlobal('MutationObserver', undefined);
  vi.stubGlobal('ResizeObserver', undefined);
  const target = region.querySelector<HTMLElement>('#item-2')!;
  target.getClientRects = () => [] as unknown as DOMRectList;
  const task = createDirectWaitForAnchor(region, target, new AbortController().signal);
  task.start();

  setLayoutBox(target);
  render();
  await expect(task.promise).resolves.toEqual({ status: 'ready' });
});

it('cancels if the signal becomes aborted during observer registration', async () => {
  const { region } = setup(null);
  prepareWaitObservers();
  const target = region.querySelector<HTMLElement>('#item-2')!;
  target.getClientRects = () => [] as unknown as DOMRectList;
  const signalAbortedAtRead = (abortAt: number): AbortSignal => {
    let reads = 0;
    return {
      get aborted() {
        reads += 1;
        return reads >= abortAt;
      },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    } as unknown as AbortSignal;
  };

  for (const abortAt of [1, 2, 3]) {
    const task = createDirectWaitForAnchor(region, target, signalAbortedAtRead(abortAt));
    task.start();
    await expect(task.promise).resolves.toEqual({ status: 'cancelled' });
  }
  expect(
    MutationObserverStub.instances.every((observer) => observer.disconnect.mock.calls.length > 0),
  ).toBe(true);
  expect(Observer.instances.every((observer) => observer.disconnect.mock.calls.length > 0)).toBe(
    true,
  );
});

it('supersedes a same-ID request and ignores its stale observer callbacks', async () => {
  const { host, region } = setup(null);
  prepareWaitObservers();
  const target = region.querySelector<HTMLElement>('#item-2')!;
  target.getClientRects = () => [] as unknown as DOMRectList;
  const first = host.scroll().waitForAnchor('item-2', {
    signal: new AbortController().signal,
  });
  const oldMutationObservers = [...MutationObserverStub.instances];
  const oldResizeObserver = Observer.instances.at(-1)!;
  const second = host.scroll().waitForAnchor('#item-2', {
    signal: new AbortController().signal,
  });

  await expect(first).resolves.toEqual({ status: 'superseded' });
  expect(oldMutationObservers.every((observer) => observer.disconnect.mock.calls.length > 0)).toBe(
    true,
  );
  oldResizeObserver.callback();
  for (const observer of oldMutationObservers) observer.trigger();
  let secondSettled = false;
  void second.then(() => (secondSettled = true));
  await Promise.resolve();
  expect(secondSettled).toBe(false);

  setLayoutBox(target);
  for (const observer of MutationObserverStub.instances.slice(oldMutationObservers.length)) {
    observer.trigger();
  }
  await expect(second).resolves.toEqual({ status: 'ready' });
});

it('cancels through AbortSignal and does not replace a request for an already-aborted signal', async () => {
  const { host, region } = setup(null);
  prepareWaitObservers();
  const target = region.querySelector<HTMLElement>('#item-2')!;
  target.getClientRects = () => [] as unknown as DOMRectList;
  const runningController = new AbortController();
  const running = host.scroll().waitForAnchor('item-2', { signal: runningController.signal });
  const abortedController = new AbortController();
  abortedController.abort();

  await expect(
    host.scroll().waitForAnchor('item-2', { signal: abortedController.signal }),
  ).resolves.toEqual({ status: 'cancelled' });
  setLayoutBox(target);
  for (const observer of MutationObserverStub.instances) observer.trigger();
  await expect(running).resolves.toEqual({ status: 'ready' });

  const pendingController = new AbortController();
  target.getClientRects = () => [] as unknown as DOMRectList;
  const pending = host.scroll().waitForAnchor('item-2', { signal: pendingController.signal });
  pendingController.abort();
  await expect(pending).resolves.toEqual({ status: 'cancelled' });
});

it('cancels only opted-in waits on scroll input and tears down waits on destruction', async () => {
  const { host, container, region, render, fixture } = setup(null, undefined, 'visible');
  prepareWaitObservers();
  host.showLocal.set(true);
  render();
  const target = region.querySelector<HTMLElement>('#item-2')!;
  target.getClientRects = () => [] as unknown as DOMRectList;
  const controller = new AbortController();
  const defaultWait = host.scroll().waitForAnchor('item-2', { signal: controller.signal });
  container.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 20 }));
  let defaultSettled = false;
  void defaultWait.then(() => (defaultSettled = true));
  await Promise.resolve();
  expect(defaultSettled).toBe(false);
  controller.abort();
  await expect(defaultWait).resolves.toEqual({ status: 'cancelled' });

  const interactionController = new AbortController();
  const interactionWait = host.scroll().waitForAnchor('item-2', {
    signal: interactionController.signal,
    cancelOnUserInteraction: true,
  });
  region.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 20 }));
  await expectImmediateWaitCancellation(interactionWait, interactionController);

  const keyboardController = new AbortController();
  const keyboardWait = host.scroll().waitForAnchor('item-2', {
    signal: keyboardController.signal,
    cancelOnUserInteraction: true,
  });
  container.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowDown' }));
  await expectImmediateWaitCancellation(keyboardWait, keyboardController);

  const regionController = new AbortController();
  const regionWait = host.scroll().waitForAnchor('item-2', {
    signal: regionController.signal,
    cancelOnUserInteraction: true,
  });
  region.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 20 }));
  await expectImmediateWaitCancellation(regionWait, regionController);

  const bodyController = new AbortController();
  const bodyWait = host.scroll().waitForAnchor('item-2', {
    signal: bodyController.signal,
    cancelOnUserInteraction: true,
  });
  document.body.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 20 }));
  await expectImmediateWaitCancellation(bodyWait, bodyController);

  const documentElementController = new AbortController();
  const documentElementWait = host.scroll().waitForAnchor('item-2', {
    signal: documentElementController.signal,
    cancelOnUserInteraction: true,
  });
  document.documentElement.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 20 }));
  await expectImmediateWaitCancellation(documentElementWait, documentElementController);

  const destroyController = new AbortController();
  const destroyWait = host.scroll().waitForAnchor('item-2', {
    signal: destroyController.signal,
  });
  fixture.destroy();
  await expectImmediateWaitCancellation(destroyWait, destroyController);
  expect(
    MutationObserverStub.instances.every((observer) => observer.disconnect.mock.calls.length > 0),
  ).toBe(true);
});

it('accepts a dimensionless local marker but keeps anchors in nested regions out of scope', async () => {
  const { host, region, render } = setup(null);
  prepareWaitObservers();
  host.showLocal.set(true);
  render();
  const localTarget = region.querySelector<HTMLElement>('#note')!;
  localTarget.getBoundingClientRect = () => ({
    top: 200,
    bottom: 200,
    height: 0,
    left: 0,
    right: 0,
    width: 0,
    x: 0,
    y: 200,
    toJSON: () => ({}),
  });
  setLayoutBox(localTarget);
  await expect(
    host.scroll().waitForAnchor('note', { signal: new AbortController().signal }),
  ).resolves.toEqual({ status: 'ready' });

  region.querySelector('#item-2')!.remove();
  const nestedRegion = document.createElement('div');
  nestedRegion.setAttribute('magicScroll', '');
  const nestedTarget = document.createElement('section');
  nestedTarget.id = 'item-2';
  nestedRegion.append(nestedTarget);
  region.append(nestedRegion);
  const controller = new AbortController();
  const nestedWait = host.scroll().waitForAnchor('item-2', { signal: controller.signal });
  setLayoutBox(nestedTarget);
  for (const observer of MutationObserverStub.instances) observer.trigger();
  let nestedSettled = false;
  void nestedWait.then(() => (nestedSettled = true));
  await Promise.resolve();
  expect(nestedSettled).toBe(false);
  controller.abort();
  await expect(nestedWait).resolves.toEqual({ status: 'cancelled' });
});

it('waits through a hidden ancestor and resolves a zero-sized finite layout box when revealed', async () => {
  const { host, container, region } = setup(null);
  prepareWaitObservers();
  container.style.visibility = 'hidden';
  const target = region.querySelector<HTMLElement>('#item-2')!;
  target.getBoundingClientRect = () => ({
    top: 200,
    bottom: 200,
    height: 0,
    left: 0,
    right: 0,
    width: 0,
    x: 0,
    y: 200,
    toJSON: () => ({}),
  });
  setLayoutBox(target);
  const waiting = host.scroll().waitForAnchor('item-2', {
    signal: new AbortController().signal,
  });
  let settled = false;
  void waiting.then(() => (settled = true));
  await Promise.resolve();
  expect(settled).toBe(false);

  container.style.visibility = 'visible';
  for (const observer of MutationObserverStub.instances) observer.trigger();
  await expect(waiting).resolves.toEqual({ status: 'ready' });
});

it('accepts a visible anchor beneath an ancestor with hidden visibility', async () => {
  const { host, container, region } = setup(null);
  prepareWaitObservers();
  container.style.visibility = 'hidden';
  const target = region.querySelector<HTMLElement>('#item-2')!;
  target.style.visibility = 'visible';
  setLayoutBox(target);

  await expect(
    host.scroll().waitForAnchor('item-2', { signal: new AbortController().signal }),
  ).resolves.toEqual({ status: 'ready' });
});

it('keeps a visible anchor pending when an ancestor removes its layout', async () => {
  const { host, container, region } = setup(null);
  prepareWaitObservers();
  container.style.display = 'none';
  const target = region.querySelector<HTMLElement>('#item-2')!;
  target.style.visibility = 'visible';
  setLayoutBox(target);
  const controller = new AbortController();
  const waiting = host.scroll().waitForAnchor('item-2', { signal: controller.signal });
  let settled = false;
  void waiting.then(() => (settled = true));
  await Promise.resolve();
  expect(settled).toBe(false);

  controller.abort();
  await expect(waiting).resolves.toEqual({ status: 'cancelled' });
});

it('returns cancelled during SSR without displacing a pending browser wait', async () => {
  const { host, region } = setup(null);
  prepareWaitObservers();
  const target = region.querySelector<HTMLElement>('#item-2')!;
  target.getClientRects = () => [] as unknown as DOMRectList;
  const browserWait = host.scroll().waitForAnchor('item-2', {
    signal: new AbortController().signal,
  });
  const originalView = document.defaultView;
  Object.defineProperty(document, 'defaultView', { value: null, configurable: true });
  const ssrWait = host.scroll().waitForAnchor('item-2', {
    signal: new AbortController().signal,
  });
  Object.defineProperty(document, 'defaultView', { value: originalView, configurable: true });

  await expect(ssrWait).resolves.toEqual({ status: 'cancelled' });
  setLayoutBox(target);
  for (const observer of MutationObserverStub.instances) observer.trigger();
  await expect(browserWait).resolves.toEqual({ status: 'ready' });
});

it('keeps waits in separate directive regions independent', async () => {
  const { host, region, render, fixture } = setup(null);
  prepareWaitObservers();
  host.showSecondRegion.set(true);
  render();
  const otherHost = host.scrolls()[1];
  const otherRegion = fixture.nativeElement.querySelectorAll('[magicScroll]')[1] as HTMLElement;
  const target = region.querySelector<HTMLElement>('#item-2')!;
  const otherTarget = otherRegion.querySelector('#item-2') as HTMLElement;
  target.getClientRects = () => [] as unknown as DOMRectList;
  setLayoutBox(otherTarget);

  const firstRegionWait = host.scroll().waitForAnchor('item-2', {
    signal: new AbortController().signal,
  });
  const independent = otherHost.waitForAnchor('item-2', {
    signal: new AbortController().signal,
  });
  await expect(independent).resolves.toEqual({ status: 'ready' });
  let firstRegionSettled = false;
  void firstRegionWait.then(() => (firstRegionSettled = true));
  await Promise.resolve();
  expect(firstRegionSettled).toBe(false);

  setLayoutBox(target);
  for (const observer of MutationObserverStub.instances) observer.trigger();
  await expect(firstRegionWait).resolves.toEqual({ status: 'ready' });
});

it('cancels a wait when an external route navigation takes over its region', async () => {
  const { host, region, router, render } = setup(null);
  prepareWaitObservers();
  region.querySelector<HTMLElement>('#item-2')!.getClientRects = () => [] as unknown as DOMRectList;
  const waiting = host.scroll().waitForAnchor('item-2', {
    signal: new AbortController().signal,
  });

  const url = '/test?query=1#item-1';
  router.setNavigation({}, 'imperative', 2);
  router.events.next(new NavigationEnd(2, url, url));
  render();

  await expect(waiting).resolves.toEqual({ status: 'cancelled' });
});

it('does not cancel on editable or foreign-region gestures but cancels on an opted-in touch gesture', async () => {
  const { host, container, region, render } = setup(null);
  prepareWaitObservers();
  host.showLocal.set(true);
  render();
  const editable = region.querySelector<HTMLElement>('#note')!;
  const foreignRegion = document.createElement('div');
  foreignRegion.setAttribute('magicScroll', '');
  region.append(foreignRegion);
  const waiting = host.scroll().waitForAnchor('item-2', {
    signal: new AbortController().signal,
    cancelOnUserInteraction: true,
  });

  editable.dispatchEvent(new WheelEvent('wheel', { bubbles: true }));
  foreignRegion.dispatchEvent(new WheelEvent('wheel', { bubbles: true }));
  let settled = false;
  void waiting.then(() => (settled = true));
  await Promise.resolve();
  expect(settled).toBe(false);

  container.dispatchEvent(new Event('touchmove', { bubbles: true }));
  await expect(waiting).resolves.toEqual({ status: 'cancelled' });
});

it('does not cancel an opted-in wait for keyboard input from a foreign region', async () => {
  const { host, region, render } = setup(null);
  prepareWaitObservers();
  host.showLocal.set(true);
  render();
  region.querySelector<HTMLElement>('#item-2')!.getClientRects = () => [] as unknown as DOMRectList;
  const editable = region.querySelector<HTMLElement>('#note')!;
  const foreignRegion = document.createElement('div');
  foreignRegion.setAttribute('magicScroll', '');
  region.append(foreignRegion);
  const controller = new AbortController();
  const waiting = host.scroll().waitForAnchor('item-2', {
    signal: controller.signal,
    cancelOnUserInteraction: true,
  });

  foreignRegion.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowDown' }));
  editable.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowDown' }));
  let settled = false;
  void waiting.then(() => (settled = true));
  await Promise.resolve();
  expect(settled).toBe(false);

  region.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowDown' }));
  await expect(waiting).resolves.toEqual({ status: 'cancelled' });
});

it('cancels on an opted-in gesture in sibling content owned by the same scroll container', async () => {
  const { host, container, region } = setup(null);
  prepareWaitObservers();
  region.querySelector<HTMLElement>('#item-2')!.getClientRects = () => [] as unknown as DOMRectList;
  const sibling = document.createElement('div');
  container.append(sibling);
  const controller = new AbortController();
  const waiting = host.scroll().waitForAnchor('item-2', {
    signal: controller.signal,
    cancelOnUserInteraction: true,
  });

  sibling.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 20 }));
  await expectImmediateWaitCancellation(waiting, controller);
});

it('returns to idle when a completed navigation removes the route fragment', () => {
  const { host, render, router } = setup('item-1', 1);
  const url = '/test?query=2';
  router.setNavigation({}, 'imperative', 2);
  router.events.next(new NavigationEnd(2, url, url));
  render();

  expect(host.scroll().restorationStatus()).toEqual({
    state: 'idle',
    revision: 1,
  });
});

it('redirects a delayed incoming local fragment to its public ancestor', async () => {
  const { host, render, scroll, router } = setup('note');
  host.source.set([]);
  render();
  expect(scroll.scroll).not.toHaveBeenCalled();

  host.showLocal.set(true);
  render();
  await Promise.resolve();
  render();

  expect(scroll.scroll).toHaveBeenCalledExactlyOnceWith('item-1', expect.anything());
  expect(host.scroll().liveAnchor()).toBe('item-1');
  expect(host.scroll().activeAnchor()).toBe('item-1');
  expect(host.scroll().restorationStatus()).toEqual({
    state: 'restored',
    revision: 0,
    destination: 'item-1',
  });
  expect(router.createUrlTree).toHaveBeenCalledWith(
    [],
    expect.objectContaining({ fragment: 'item-1', queryParamsHandling: 'preserve' }),
  );
});

it('finishes a local incoming fragment without scrolling when it has no public ancestor', async () => {
  vi.useFakeTimers();
  const { host, region, render, scroll, router } = setup('note');
  host.source.set([]);
  render();

  const localField = document.createElement('textarea');
  localField.id = 'note';
  localField.setAttribute('data-scroll-anchor', '');
  localField.setAttribute('data-scroll-anchor-visibility', 'local');
  region.append(localField);
  await Promise.resolve();
  render();

  expect(scroll.scroll).not.toHaveBeenCalled();
  expect(router.createUrlTree).not.toHaveBeenCalled();
  expect(router.navigateByUrl).not.toHaveBeenCalled();
  expect(host.scroll().restorationStatus()).toEqual({ state: 'idle', revision: 0 });

  const laterPublicSection = document.createElement('section');
  laterPublicSection.id = 'article';
  laterPublicSection.setAttribute('data-scroll-anchor', '');
  region.append(laterPublicSection);
  laterPublicSection.append(localField);
  await Promise.resolve();
  render();
  host.source.set([1]);
  render();
  window.dispatchEvent(new Event('resize'));
  vi.advanceTimersToNextFrame();
  expect(scroll.scroll).not.toHaveBeenCalled();
  expect(host.scroll().liveAnchor()).toBeNull();
  expect(router.navigateByUrl).not.toHaveBeenCalled();
});

it('redirects a local fragment restored by Back navigation using the same public ancestor rule', () => {
  const { host, render, scroll, router, routeFragment } = setup('item-2', 1);
  host.source.set([]);
  host.showLocal.set(true);
  render();
  scroll.scroll.mockClear();
  router.createUrlTree.mockClear();

  const url = '/test?query=1#note';
  router.setNavigation({}, 'popstate', 2);
  routeFragment.next('note');
  router.events.next(new NavigationEnd(2, url, url));
  router.finishNavigation();
  render();

  expect(scroll.scroll).toHaveBeenCalledExactlyOnceWith('item-1', expect.anything());
  expect(host.scroll().restorationStatus()).toEqual({
    state: 'restored',
    revision: 1,
    destination: 'item-1',
  });
  expect(router.createUrlTree).toHaveBeenCalledWith(
    [],
    expect.objectContaining({ fragment: 'item-1' }),
  );
});

it('does not redirect a local fragment after the user cancels restoration', () => {
  const { host, container, render, scroll, router, routeFragment } = setup('item-2');
  const loading = signal(true);
  const data = signal<unknown[] | undefined>(undefined);
  host.source.set({ data, isLoading: loading });
  host.showLocal.set(true);
  render();

  routeFragment.next('note');
  render();
  container.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 100 }));
  data.set([]);
  loading.set(false);
  render();

  expect(scroll.scroll).not.toHaveBeenCalled();
  expect(router.createUrlTree).not.toHaveBeenCalled();
  expect(router.navigateByUrl).not.toHaveBeenCalled();
  expect(host.scroll().restorationStatus()).toMatchObject({
    state: 'cancelled',
    destination: 'note',
    reason: 'user-interaction',
  });
});

it('publishes an explicit successful scroll as a restored new destination', () => {
  const { host, render } = setup('item-1');
  host.source.set([1]);
  render();

  expect(host.scroll().scrollTo('item-2')).toBe(true);
  expect(host.scroll().restorationStatus()).toEqual({
    state: 'restored',
    revision: 1,
    destination: 'item-2',
  });
});

it('keeps a local scroll target live while publishing only its public ancestor', () => {
  const { host, region, render, router } = setup('item-2');
  host.source.set([]);
  host.showLocal.set(true);
  render();

  expect(host.scroll().scrollTo('note')).toBe(true);
  expect(host.scroll().liveAnchor()).toBe('note');
  expect(host.scroll().activeAnchor()).toBe('item-1');
  expect(host.scroll().restorationStatus()).toEqual({
    state: 'restored',
    revision: 1,
    destination: 'note',
  });

  TestBed.tick();
  expect(router.createUrlTree).toHaveBeenCalledWith(
    [],
    expect.objectContaining({ fragment: 'item-1' }),
  );
  expect(router.createUrlTree).not.toHaveBeenCalledWith(
    [],
    expect.objectContaining({ fragment: 'note' }),
  );

  router.createUrlTree.mockClear();
  router.navigateByUrl.mockClear();
  expect(host.scroll().scrollTo('note')).toBe(true);
  TestBed.tick();
  expect(router.navigateByUrl).not.toHaveBeenCalled();

  region.append(region.querySelector<HTMLElement>('#note')!);
  expect(host.scroll().scrollTo('note')).toBe(true);
  TestBed.tick();
  expect(host.scroll().liveAnchor()).toBe('note');
  expect(host.scroll().activeAnchor()).toBe('item-1');
  expect(router.navigateByUrl).not.toHaveBeenCalled();
});

it('rechecks public visibility before publishing a deferred local scroll target', async () => {
  const { host, region, render, router } = setup('item-2');
  host.source.set([]);
  host.showLocal.set(true);
  render();
  router.setNavigation({}, 'imperative', 2);

  expect(host.scroll().scrollTo('note')).toBe(true);
  render();
  expect(router.navigateByUrl).not.toHaveBeenCalled();

  region
    .querySelector<HTMLElement>('#item-1')!
    .setAttribute('data-scroll-anchor-visibility', 'local');
  router.finishNavigation();
  router.events.next(new NavigationCancel(2, router.url, 'navigation cancelled'));
  await Promise.resolve();
  render();

  expect(router.navigateByUrl).not.toHaveBeenCalled();
  expect(host.scroll().activeAnchor()).toBe('item-2');
});

it('rejects a deferred fragment when its public target is removed before publication', async () => {
  const { host, region, render, router } = setup('item-2');
  host.source.set([]);
  host.showLocal.set(true);
  render();
  router.setNavigation({}, 'imperative', 2);

  expect(host.scroll().scrollTo('note')).toBe(true);
  render();
  region.querySelector<HTMLElement>('#item-1')!.remove();
  router.finishNavigation();
  router.events.next(new NavigationCancel(2, router.url, 'navigation cancelled'));
  await Promise.resolve();
  render();

  expect(router.navigateByUrl).not.toHaveBeenCalled();
  expect(host.scroll().activeAnchor()).toBe('item-2');
});

it('keeps local scroll-spy measurements live while debouncing the public ancestor', async () => {
  vi.useFakeTimers();
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const { host, container, region, render, router } = setup(null);
  host.options.set({ anchorPrefixes: ['item-'], debounceTime: 0 });
  host.source.set([]);
  host.showLocal.set(true);
  render();

  region.querySelector<HTMLElement>('#item-1')!.getBoundingClientRect = () => rect(110);
  region.querySelector<HTMLElement>('#item-2')!.getBoundingClientRect = () => rect(200);
  region.querySelector<HTMLElement>('#note')!.getBoundingClientRect = () => rect(100);
  container.dispatchEvent(new Event('scroll'));

  expect(host.scroll().liveAnchor()).toBe('note');
  expect('set' in host.scroll().liveAnchor).toBe(false);
  await vi.advanceTimersByTimeAsync(0);
  render();

  expect(host.scroll().activeAnchor()).toBe('item-1');
  expect(router.createUrlTree).toHaveBeenCalledWith(
    [],
    expect.objectContaining({ fragment: 'item-1' }),
  );
  expect(router.createUrlTree).not.toHaveBeenCalledWith(
    [],
    expect.objectContaining({ fragment: 'note' }),
  );

  router.createUrlTree.mockClear();
  router.navigateByUrl.mockClear();
  region.append(region.querySelector<HTMLElement>('#note')!);
  container.dispatchEvent(new Event('scroll'));
  expect(host.scroll().liveAnchor()).toBe('note');
  await vi.advanceTimersByTimeAsync(0);
  render();

  expect(host.scroll().activeAnchor()).toBe('item-1');
  expect(router.createUrlTree).not.toHaveBeenCalled();
  expect(router.navigateByUrl).not.toHaveBeenCalled();
});

it.each(['resize', 'data change'])('remeasures a local field replaced before %s', (change) => {
  vi.useFakeTimers();
  const { host, container, region, render, scroll } = setup(null);
  host.source.set([]);
  host.showLocal.set(true);
  render();

  const note = region.querySelector<HTMLElement>('#note')!;
  note.getBoundingClientRect = () => rect(103);
  container.dispatchEvent(new Event('scroll'));
  expect(host.scroll().liveAnchor()).toBe('note');

  const replacement = document.createElement('textarea');
  replacement.id = 'note';
  replacement.setAttribute('data-scroll-anchor', '');
  replacement.setAttribute('data-scroll-anchor-visibility', 'local');
  replacement.getBoundingClientRect = () => rect(350);
  note.replaceWith(replacement);
  if (change === 'resize') {
    window.dispatchEvent(new Event('resize'));
    vi.advanceTimersToNextFrame();
  } else {
    host.source.set([1]);
    render();
  }

  expect(scroll.scroll).not.toHaveBeenCalled();
  expect(host.scroll().liveAnchor()).toBe('item-1');
  host.source.set([2]);
  render();
  expect(scroll.scroll).toHaveBeenCalledExactlyOnceWith(
    'item-1',
    expect.objectContaining({ displacement: 10 }),
  );
});

it('cancels a deferred public fragment when scrollTo targets a local field without a public ancestor', async () => {
  const { host, region, render, router } = setup('item-2');
  host.source.set([]);
  host.showLocal.set(true);
  render();
  const localField = region.querySelector<HTMLElement>('#note')!;
  region.append(localField);
  router.setNavigation({}, 'imperative', 2);

  expect(host.scroll().scrollTo('item-1', { behavior: 'instant' })).toBe(true);
  TestBed.tick();
  expect(router.navigateByUrl).not.toHaveBeenCalled();

  expect(host.scroll().scrollTo('note', { behavior: 'instant' })).toBe(true);
  TestBed.tick();
  router.finishNavigation();
  router.events.next(new NavigationCancel(2, router.url, 'navigation cancelled'));
  await Promise.resolve();
  TestBed.tick();

  expect(router.createUrlTree).not.toHaveBeenCalled();
  expect(router.navigateByUrl).not.toHaveBeenCalled();
  expect(host.scroll().activeAnchor()).toBe('item-2');
  expect(host.scroll().liveAnchor()).toBe('note');
});

it('preserves the original scrollTo field but not a new instance with the same ID', () => {
  const { host, region, render, scroll } = setup(null);
  host.source.set([]);
  host.showLocal.set(true);
  render();
  const note = region.querySelector<HTMLElement>('#note')!;
  expect(host.scroll().scrollTo('note', { behavior: 'instant' })).toBe(true);
  scroll.scroll.mockClear();
  host.source.set([1]);
  render();
  expect(scroll.scroll).toHaveBeenCalledExactlyOnceWith(
    'note',
    expect.objectContaining({ displacement: 0 }),
  );

  note.replaceWith(note.cloneNode());
  host.source.set([2]);
  render();
  expect(scroll.scroll).toHaveBeenCalledTimes(1);
  expect(host.scroll().liveAnchor()).toBe('item-1');
});

it('drops a removed scrollTo target even when no other anchor is visible', () => {
  vi.useFakeTimers();
  const { host, region, render, scroll } = setup(null);
  host.source.set([]);
  host.showLocal.set(true);
  render();
  expect(host.scroll().scrollTo('note', { behavior: 'instant' })).toBe(true);
  scroll.scroll.mockClear();
  window.dispatchEvent(new Event('resize'));
  region.replaceChildren();
  vi.advanceTimersToNextFrame();
  expect(scroll.scroll).not.toHaveBeenCalled();
  expect(host.scroll().liveAnchor()).toBeNull();
});

it('skips local layout preservation when its measured element is replaced before the frame', async () => {
  vi.useFakeTimers();
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const { host, container, region, render, scroll } = setup(null);
  host.options.set({
    anchorPrefixes: ['item-'],
    preserveOnResize: true,
    debounceTime: 0,
  });
  host.source.set([]);
  host.showLocal.set(true);
  render();

  region.querySelector<HTMLElement>('#item-1')!.getBoundingClientRect = () => rect(110);
  region.querySelector<HTMLElement>('#item-2')!.getBoundingClientRect = () => rect(200);
  const note = region.querySelector<HTMLElement>('#note')!;
  note.getBoundingClientRect = () => rect(100);
  container.dispatchEvent(new Event('scroll'));
  await vi.advanceTimersByTimeAsync(0);
  render();
  expect(host.scroll().liveAnchor()).toBe('note');

  scroll.scroll.mockClear();
  window.dispatchEvent(new Event('resize'));
  const replacement = document.createElement('textarea');
  replacement.id = 'note';
  replacement.setAttribute('data-scroll-anchor', '');
  replacement.setAttribute('data-scroll-anchor-visibility', 'local');
  replacement.getBoundingClientRect = () => rect(100);
  note.replaceWith(replacement);
  await vi.advanceTimersToNextFrame();
  render();

  expect(scroll.scroll).not.toHaveBeenCalled();
  expect(host.scroll().liveAnchor()).toBe('note');
});

it('preserves a public anchor by ID when its element is replaced before the layout frame', async () => {
  vi.useFakeTimers();
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const { host, container, region, render, scroll } = setup(null);
  host.options.set({ anchorPrefixes: ['item-'], preserveOnResize: true, debounceTime: 0 });
  host.source.set([]);
  render();
  const original = region.querySelector<HTMLElement>('#item-1')!;
  original.getBoundingClientRect = () => rect(110);
  region.querySelector<HTMLElement>('#item-2')!.getBoundingClientRect = () => rect(200);
  container.dispatchEvent(new Event('scroll'));
  await vi.advanceTimersByTimeAsync(0);
  render();
  expect(host.scroll().liveAnchor()).toBe('item-1');

  let scheduledFrame: FrameRequestCallback | undefined;
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
    scheduledFrame = callback;
    return 1;
  });
  scroll.scroll.mockClear();
  window.dispatchEvent(new Event('resize'));
  const replacement = document.createElement('section');
  replacement.id = 'item-1';
  replacement.setAttribute('data-scroll-anchor', '');
  replacement.getBoundingClientRect = () => rect(120);
  original.replaceWith(replacement);
  expect(scheduledFrame).toBeDefined();
  scheduledFrame!(0);

  expect(scroll.scroll).toHaveBeenCalledExactlyOnceWith(
    'item-1',
    expect.objectContaining({ displacement: 10 }),
  );
  expect(host.scroll().liveAnchor()).toBe('item-1');
});

it('remeasures the reading anchor when a local target is replaced during smooth scrolling', async () => {
  vi.useFakeTimers();
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const { host, container, region, render, scroll } = setup(null);
  host.options.set({
    anchorPrefixes: ['item-'],
    preserveOnResize: true,
    behavior: { restoration: 'instant', interaction: 'smooth' },
  });
  host.source.set([]);
  host.showLocal.set(true);
  render();
  region.querySelector<HTMLElement>('#item-1')!.getBoundingClientRect = () => rect(110);
  region.querySelector<HTMLElement>('#item-2')!.getBoundingClientRect = () => rect(200);
  const original = region.querySelector<HTMLElement>('#note')!;
  original.getBoundingClientRect = () => rect(300);

  expect(host.scroll().scrollTo('note')).toBe(true);
  expect(host.scroll().liveAnchor()).toBe('note');
  scroll.scroll.mockClear();
  const replacement = document.createElement('textarea');
  replacement.id = 'note';
  replacement.setAttribute('data-scroll-anchor', '');
  replacement.setAttribute('data-scroll-anchor-visibility', 'local');
  replacement.getBoundingClientRect = () => rect(350);
  original.replaceWith(replacement);
  window.dispatchEvent(new Event('resize'));

  container.dispatchEvent(new Event('scrollend'));
  await vi.advanceTimersToNextFrame();

  expect(scroll.scroll).not.toHaveBeenCalledWith('note', expect.anything());
  expect(host.scroll().liveAnchor()).toBe('item-1');
});

it('preserves a local target when the measured element still belongs to the region', async () => {
  vi.useFakeTimers();
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const { host, container, region, render, scroll } = setup(null);
  host.options.set({ anchorPrefixes: ['item-'], preserveOnResize: true, debounceTime: 0 });
  host.source.set([]);
  host.showLocal.set(true);
  render();

  region.querySelector<HTMLElement>('#item-1')!.getBoundingClientRect = () => rect(110);
  region.querySelector<HTMLElement>('#item-2')!.getBoundingClientRect = () => rect(200);
  region.querySelector<HTMLElement>('#note')!.getBoundingClientRect = () => rect(100);
  container.dispatchEvent(new Event('scroll'));
  await vi.advanceTimersByTimeAsync(0);
  render();
  scroll.scroll.mockClear();

  let scheduledFrame: FrameRequestCallback | undefined;
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
    scheduledFrame = callback;
    return 1;
  });
  window.dispatchEvent(new Event('resize'));
  expect(scheduledFrame).toBeDefined();
  scheduledFrame!(0);
  render();

  expect(scroll.scroll).toHaveBeenCalledWith('note', expect.anything());
  expect(scroll.scroll.mock.results.at(-1)?.value).toBe(true);

  await vi.advanceTimersByTimeAsync(0);
  render();
  scroll.scroll.mockReturnValue(false);
  scheduledFrame = undefined;
  window.dispatchEvent(new Event('resize'));
  expect(scheduledFrame).toBeDefined();
  scheduledFrame!(0);
  expect(scroll.scroll.mock.results.at(-1)?.value).toBe(false);
});

it('skips layout preservation when the local target is already gone before scheduling', async () => {
  vi.useFakeTimers();
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const { host, container, region, render, scroll } = setup(null);
  host.options.set({ anchorPrefixes: ['item-'], preserveOnResize: true, debounceTime: 0 });
  host.source.set([]);
  host.showLocal.set(true);
  render();

  region.querySelector<HTMLElement>('#item-1')!.getBoundingClientRect = () => rect(110);
  region.querySelector<HTMLElement>('#item-2')!.getBoundingClientRect = () => rect(200);
  region.querySelector<HTMLElement>('#note')!.getBoundingClientRect = () => rect(100);
  container.dispatchEvent(new Event('scroll'));
  await vi.advanceTimersByTimeAsync(0);
  render();
  expect(host.scroll().liveAnchor()).toBe('note');

  scroll.scroll.mockClear();
  region.querySelector<HTMLElement>('#note')!.remove();
  window.dispatchEvent(new Event('resize'));
  await vi.advanceTimersToNextFrame();
  render();

  expect(scroll.scroll).not.toHaveBeenCalled();
  expect(host.scroll().liveAnchor()).toBe('item-1');
});

it('does not complete a stale same-fragment restore after Back navigation starts', () => {
  const { host, render, scroll, router } = setup('item-2', 1);
  const url = '/test?query=2#item-2';
  scroll.scroll.mockImplementationOnce(() => {
    router.setNavigation({}, 'popstate', 2);
    router.events.next(new NavigationEnd(2, url, url));
    return true;
  });

  host.source.set([1]);
  render();

  expect(host.scroll().restorationStatus()).toEqual({
    state: 'pending',
    revision: 1,
    destination: 'item-2',
  });
});

it('keeps restoration pending when the scroll service cannot reach a resolved anchor', () => {
  const { host, render, scroll } = setup('item-2');
  scroll.scroll.mockReturnValue(false);
  host.source.set([1]);
  render();

  expect(scroll.scroll).toHaveBeenCalledWith('item-2', expect.anything());
  expect(host.scroll().restorationStatus()).toMatchObject({
    state: 'pending',
    destination: 'item-2',
  });
});

it('does not complete a stale restore after a different destination supersedes it', () => {
  const { host, render, scroll, routeFragment, router } = setup('item-2', 1);
  const url = '/test?query=2#item-1';
  scroll.scroll.mockImplementationOnce(() => {
    router.setNavigation({}, 'popstate', 2);
    router.events.next(new NavigationEnd(2, url, url));
    routeFragment.next('item-1');
    return true;
  });

  host.source.set([1]);
  render();

  expect(host.scroll().restorationStatus()).toEqual({
    state: 'pending',
    revision: 1,
    destination: 'item-1',
  });
});

it('does not complete a stale restore after the active destination is removed', () => {
  const { host, render, scroll, routeFragment, router } = setup('item-2', 1);
  const url = '/test?query=2';
  scroll.scroll.mockImplementationOnce(() => {
    router.setNavigation({}, 'popstate', 2);
    router.events.next(new NavigationEnd(2, url, url));
    routeFragment.next(null);
    return true;
  });

  host.source.set([1]);
  render();

  expect(host.scroll().restorationStatus()).toEqual({
    state: 'idle',
    revision: 1,
  });
});

it('resets only the owning container after commit and readiness, then resumes the spy and resize', async () => {
  vi.useFakeTimers();
  const { host, container, region, render, scroll, router } = setup();
  host.options.set({ anchorPrefixes: ['item-'], preserveOnLayoutChange: true, debounceTime: 0 });
  host.source.set([1]);
  render();
  scroll.scroll.mockClear();
  const docScroll = (document.documentElement.scrollTo = vi.fn());
  const reset = (container.scrollTo = vi.fn(() => {
    container.scrollTop = 0;
  }));
  container.scrollTop = 300;
  const sort = document.createElement('button');
  container.before(sort);
  sort.focus();
  const commit = deferredCommit();
  const request = host.scroll().resetToStartAfter(() => commit.promise);
  host.source.set(undefined);
  render();
  window.dispatchEvent(new Event('resize'));
  commit.resolve(true);
  await request;
  render();
  expect(reset).not.toHaveBeenCalled();

  host.source.set([2]);
  region.querySelector<HTMLElement>('#item-1')!.getBoundingClientRect = () => rect(900);
  render();
  expect(reset).toHaveBeenCalledExactlyOnceWith({ top: 0, behavior: 'instant' });
  expect(docScroll).not.toHaveBeenCalled();
  expect(scroll.scroll).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(sort);
  await vi.advanceTimersByTimeAsync(0);
  render();
  expect(host.scroll().activeAnchor()).toBe('item-2');
  expect(router.navigateByUrl).toHaveBeenCalledWith(
    undefined,
    expect.objectContaining({ replaceUrl: true }),
  );

  window.dispatchEvent(new Event('resize'));
  await vi.advanceTimersToNextFrame();
  expect(scroll.scroll).toHaveBeenCalledWith('item-2', expect.anything());
});

it('does not replay resets after overlap, interruption, history, failure or destruction', async () => {
  const { host, container, render, fixture, router } = setup();
  host.source.set([1]);
  render();
  const reset = (container.scrollTo = vi.fn());
  const first = deferredCommit();
  const stale = host.scroll().resetToStartAfter(() => first.promise);
  await host.scroll().resetToStartAfter(() => false);
  first.resolve(true);
  await stale;
  await expect(
    host.scroll().resetToStartAfter(() => Promise.reject(new Error('failed'))),
  ).rejects.toThrow('failed');

  await host.scroll().resetToStartAfter(() => true);
  container.dispatchEvent(new Event('wheel'));
  render();
  await host.scroll().resetToStartAfter(() => true);
  router.setNavigation({}, 'popstate', 2);
  router.events.next(new NavigationStart(2, '/test?query=2#item-1', 'popstate'));
  render();
  expect(reset).not.toHaveBeenCalled();

  await host.scroll().resetToStartAfter(() => true);
  render();
  expect(reset).toHaveBeenCalledTimes(1);

  const last = deferredCommit();
  const destroyed = host.scroll().resetToStartAfter(() => last.promise);
  fixture.destroy();
  last.resolve(true);
  await destroyed;
  expect(reset).toHaveBeenCalledTimes(1);
});

it('resets a document-owned region without aligning a first anchor', async () => {
  const { host, render } = setup(null);
  host.overflow.set('visible');
  host.source.set([]);
  render();
  const reset = (document.documentElement.scrollTo = vi.fn());
  await host.scroll().resetToStartAfter(() => true);
  render();
  expect(reset).toHaveBeenCalledExactlyOnceWith({ top: 0, behavior: 'instant' });
});

it('allows the update query navigation but yields to a newer explicit fragment', async () => {
  const { host, container, render, scroll, router } = setup();
  host.source.set([1]);
  render();
  const reset = (container.scrollTo = vi.fn());
  const begin = (id: number, url: string) => {
    router.setNavigation({}, 'imperative', id);
    router.events.next(new NavigationStart(id, url, 'imperative'));
  };
  await host.scroll().resetToStartAfter(() => {
    const url = '/test?query=2#item-1';
    begin(1, url);
    router.events.next(new NavigationEnd(1, url, url));
    return true;
  });
  render();
  expect(reset).toHaveBeenCalledTimes(1);

  const update = deferredCommit();
  const pending = host.scroll().resetToStartAfter(() => update.promise);
  const url = '/test?query=3#item-2';
  begin(2, url);
  update.resolve(true);
  await pending;
  render();
  expect(reset).toHaveBeenCalledTimes(1);
  router.events.next(new NavigationEnd(2, url, url));
  render();
  expect(scroll.scroll).toHaveBeenLastCalledWith('item-2', expect.anything());
});

it('abandons a committed reset when a guarded route change starts with the same fragment', async () => {
  const { host, container, render, router } = setup();
  host.source.set([1]);
  render();
  const reset = (container.scrollTo = vi.fn());
  await host.scroll().resetToStartAfter(() => true);

  const url = '/other?query=2#item-1';
  router.setNavigation({}, 'imperative', 1);
  router.events.next(new NavigationStart(1, url, 'imperative'));
  render();
  expect(reset).not.toHaveBeenCalled();

  router.events.next(new NavigationCancel(1, url, 'guard rejected'));
  await host.scroll().resetToStartAfter(() => true);
  render();
  expect(reset).toHaveBeenCalledTimes(1);
});

it('keeps a pending reset when an earlier scroll-spy write starts', async () => {
  const { host, container, render, router } = setup();
  host.source.set([1]);
  render();
  const reset = (container.scrollTo = vi.fn());
  await host.scroll().resetToStartAfter(() => true);

  const url = '/test?query=1#item-2';
  router.setNavigation(publicationExtras, 'imperative', 1);
  router.events.next(new NavigationStart(1, url, 'imperative'));
  router.events.next(new NavigationEnd(1, url, url));
  render();

  expect(reset).toHaveBeenCalledTimes(1);
});

it('restores a same-fragment popstate only after readiness and the target DOM are available', async () => {
  const { host, region, render, scroll, router } = setup('item-2');
  host.options.set({ anchorPrefixes: ['item-'], restoreOnDataChange: false });
  host.source.set([1]);
  render();
  expect(scroll.scroll).toHaveBeenCalledTimes(1);
  host.source.set(undefined);
  const card = region.querySelector('#item-2')!;
  card.remove();
  render();

  router.setNavigation({ state: { __ngx_magic_scroll_origin: 'scroll-spy' } }, 'popstate', 2);
  router.events.next(new NavigationEnd(1, '/test#item-2', '/test#item-2'));
  router.events.next(new NavigationCancel(1, '/test#item-2', 'superseded'));
  router.url = '/test?query=2#item-2';
  router.events.next(new NavigationEnd(2, router.url, router.url));
  render();
  expect(scroll.scroll).toHaveBeenCalledTimes(1);

  host.source.set([2]);
  render();
  expect(scroll.scroll).toHaveBeenCalledTimes(1);
  region.append(card);
  await Promise.resolve();
  expect(scroll.scroll).toHaveBeenCalledTimes(2);
  expect(scroll.scroll).toHaveBeenLastCalledWith(
    'item-2',
    expect.objectContaining({ displacement: 0 }),
  );
});

it('restores only completed external fragment navigations and does not repeat the initial snapshot', () => {
  const { host, render, scroll, routeFragment, router } = setup('item-1', 1);
  host.source.set([1]);
  render();
  const end = (id: number, url: string) => router.events.next(new NavigationEnd(id, url, url));
  end(1, '/test?query=1#item-1');
  router.setNavigation(publicationExtras, 'imperative', 2);
  routeFragment.next('item-2');
  render();
  end(2, '/test?query=1#item-2');
  router.setNavigation({}, 'imperative', 3);
  end(3, '/test?query=2#item-2');
  render();
  expect(scroll.scroll).toHaveBeenCalledTimes(1);

  router.setNavigation({}, 'imperative', 4);
  routeFragment.next('item-1');
  render();
  expect(scroll.scroll).toHaveBeenCalledTimes(1);
  end(4, '/test?query=2#item-1');
  render();
  expect(scroll.scroll).toHaveBeenCalledTimes(2);
});

it('retargets native smooth scrolling until the newest route destination settles', () => {
  vi.useFakeTimers();
  const { host, container, region, render, scroll, router } = setup();
  host.source.set([1]);
  render();
  container.scrollTop = 100;
  container.style.scrollBehavior = 'smooth';
  const second = region.querySelector('#item-2')!;
  const nativeTarget = second.appendChild(document.createElement('span'));
  const query = document.querySelector.bind(document);
  vi.spyOn(document, 'querySelector').mockImplementation((selector) =>
    selector === ':target' ? nativeTarget : query(selector),
  );
  const navigate = (id: number, url: string, trigger: string) => {
    router.setNavigation({}, trigger, id);
    router.url = url;
    router.events.next(new NavigationEnd(id, url, url));
    render();
  };

  scroll.scroll.mockClear();
  navigate(1, '/test?query=1#item-2', 'hashchange');
  expect(scroll.scroll).not.toHaveBeenCalled();

  navigate(2, '/test?query=2#item-1', 'imperative');
  expect(scroll.scroll).not.toHaveBeenCalled();

  container.dispatchEvent(new Event('scrollend'));
  navigate(3, '/test?query=2#item-2', 'imperative');
  vi.advanceTimersByTime(700);
  expect(scroll.scroll).toHaveBeenLastCalledWith(
    'item-2',
    expect.objectContaining({ behavior: 'instant' }),
  );
});

it.each(['active', 'settled', 'cancelled'])(
  'restores the latest queued destination when native smooth scrolling is %s',
  (animation) => {
    vi.useFakeTimers();
    const { host, container, region, render, scroll, router } = setup(null);
    host.source.set([1]);
    render();
    container.scrollTop = 100;
    container.style.scrollBehavior = 'smooth';
    const nativeTarget = region.querySelector('#item-2');
    const query = document.querySelector.bind(document);
    vi.spyOn(document, 'querySelector').mockImplementation((selector) =>
      selector === ':target' ? nativeTarget : query(selector),
    );
    const navigate = (id: number, url: string, trigger = 'imperative') => {
      router.setNavigation({}, trigger, id);
      router.url = url;
      router.events.next(new NavigationEnd(id, url, url));
      render();
    };

    navigate(1, '/test?query=1#item-2', 'hashchange');
    expect(scroll.scroll).not.toHaveBeenCalled();

    host.source.set(undefined);
    navigate(2, '/test?query=1#item-1');
    if (animation === 'cancelled') container.dispatchEvent(new Event('wheel'));
    navigate(3, '/test?query=1#other');
    if (animation !== 'cancelled') {
      container.scrollTop += 10;
      const position = container.scrollTop;
      container.dispatchEvent(new Event('scroll'));
      vi.advanceTimersByTime(500);
      expect(container.scrollTop).toBe(position);
      render();
    }
    if (animation === 'settled') container.dispatchEvent(new Event('scrollend'));
    expect(router.navigateByUrl).not.toHaveBeenCalled();
    expect(scroll.scroll).not.toHaveBeenCalled();
    expect(host.scroll().restorationStatus()).toMatchObject({
      state: 'pending',
      destination: 'other',
    });

    host.source.set([2]);
    render();
    if (animation === 'active') vi.advanceTimersByTime(700);
    expect(scroll.scroll).toHaveBeenCalledExactlyOnceWith(
      'other',
      expect.objectContaining({ behavior: 'instant' }),
    );
  },
);

it.each([
  { trigger: 'popstate', css: 'auto', url: '/test?query=1#item-2', matches: true },
  { trigger: 'popstate', css: 'smooth', url: '/test?query=1#item-2', matches: false },
  { trigger: 'popstate', css: 'smooth', url: '/test?query=2#item-2', matches: true },
])(
  'keeps instant restoration without a matching native smooth fragment scroll ($css, $url, $matches)',
  ({ trigger, css, url, matches }) => {
    const { host, container, region, render, scroll, router } = setup();
    host.source.set([1]);
    render();
    container.style.scrollBehavior = css;
    const target = region.querySelector(matches ? '#item-2' : '#other');
    const query = document.querySelector.bind(document);
    vi.spyOn(document, 'querySelector').mockImplementation((selector) =>
      selector === ':target' ? target : query(selector),
    );

    router.setNavigation({}, trigger, 1);
    router.url = url;
    router.events.next(new NavigationEnd(1, url, url));
    render();

    expect(scroll.scroll).toHaveBeenLastCalledWith(
      'item-2',
      expect.objectContaining({ behavior: 'instant' }),
    );
  },
);

it.each([false, true])(
  'cancels native scrolling at an aligned destination without overriding a wheel gesture (%s)',
  (interrupt) => {
    vi.useFakeTimers();
    const { host, container, region, render, scroll, router } = setup();
    host.source.set([1]);
    render();
    container.scrollTop = 100;
    container.style.scrollBehavior = 'smooth';
    const stop = (container.scrollTo = vi.fn());
    const target = region.querySelector<HTMLElement>('#item-2')!;
    target.getBoundingClientRect = () => rect(100);
    const query = document.querySelector.bind(document);
    vi.spyOn(document, 'querySelector').mockImplementation((selector) =>
      selector === ':target' ? target : query(selector),
    );

    router.setNavigation({}, 'popstate', 1);
    router.url = '/test?query=1#item-2';
    router.events.next(new NavigationEnd(1, router.url, router.url));
    render();
    expect(stop).toHaveBeenCalledWith({ top: 100, behavior: 'instant' });
    scroll.scroll.mockClear();

    if (interrupt) container.dispatchEvent(new Event('wheel'));
    vi.advanceTimersByTime(250);
    if (interrupt) {
      expect(scroll.scroll).not.toHaveBeenCalled();
    } else {
      expect(scroll.scroll).toHaveBeenCalledWith(
        'item-2',
        expect.objectContaining({ behavior: 'instant', displacement: 0 }),
      );
    }
  },
);

it.each([
  { observe: false, removed: false },
  { observe: true, removed: false },
  { observe: true, removed: true },
])(
  'realigns only surviving native fragment targets (resize: $observe, removed: $removed)',
  ({ observe, removed }) => {
    vi.useFakeTimers();
    const { host, container, region, render, scroll, router } = setup('item-1', 1);
    host.options.set({ anchorPrefixes: ['item-'], preserveOnResize: observe });
    host.source.set([1]);
    render();
    container.scrollTop = 100;
    container.style.scrollBehavior = 'smooth';
    const target = region.querySelector<HTMLElement>('#item-2')!;
    target.getBoundingClientRect = () => rect(200);
    const query = document.querySelector.bind(document);
    vi.spyOn(document, 'querySelector').mockImplementation((selector) =>
      selector === ':target' ? target : query(selector),
    );

    router.setNavigation({}, 'hashchange', 2);
    router.url = '/test?query=1#item-2';
    router.events.next(new NavigationEnd(2, router.url, router.url));
    render();
    scroll.scroll.mockClear();

    if (removed) target.remove();
    target.getBoundingClientRect = () => rect(550);
    window.dispatchEvent(new Event('resize'));
    container.dispatchEvent(new Event('scrollend'));
    vi.advanceTimersByTime(700);

    if (removed) {
      expect(scroll.scroll).not.toHaveBeenCalled();
      return;
    }
    expect(scroll.scroll).toHaveBeenLastCalledWith(
      'item-2',
      expect.objectContaining({ behavior: 'instant', displacement: 0 }),
    );
  },
);

it.each([
  'own notification',
  'document notification',
  'document fallback notification',
  'pending publication only',
  'no correction movement',
  'failed correction',
  'external vertical scroll',
  'external horizontal scroll',
  'wheel',
  'touch',
  'keyboard',
  'scrollbar',
  'new navigation',
] as const)('distinguishes native completion from regular scroll: %s', (scenario) => {
  vi.useFakeTimers();
  const { host, container, region, render, scroll, router, routeFragment } = setup('item-1', 1);
  host.options.set({
    anchorPrefixes: ['item-'],
    preserveOnLayoutChange: false,
    debounceTime: 500,
  });
  host.source.set([1]);
  render();
  const viewport =
    scenario === 'document notification' || scenario === 'document fallback notification';
  const scrollable = viewport ? document.documentElement : container;
  const eventTarget = viewport ? document : container;
  if (viewport) {
    host.overflow.set('visible');
    render();
    window.dispatchEvent(new Event('resize'));
    const previous = Object.getOwnPropertyDescriptor(document, 'scrollingElement');
    Object.defineProperty(document, 'scrollingElement', {
      configurable: true,
      value: scenario === 'document notification' ? scrollable : null,
    });
    onTestFinished(() => {
      if (previous) Object.defineProperty(document, 'scrollingElement', previous);
      else Reflect.deleteProperty(document, 'scrollingElement');
    });
  }
  const scrollTop = scrollable.scrollTop;
  const scrollBehavior = scrollable.style.scrollBehavior;
  const previousScrollTo = Object.getOwnPropertyDescriptor(scrollable, 'scrollTo');
  onTestFinished(() => {
    scrollable.scrollTop = scrollTop;
    scrollable.style.scrollBehavior = scrollBehavior;
    if (previousScrollTo) Object.defineProperty(scrollable, 'scrollTo', previousScrollTo);
    else Reflect.deleteProperty(scrollable, 'scrollTo');
  });
  scrollable.scrollTop = 100;
  scrollable.style.scrollBehavior = 'smooth';
  scrollable.scrollTo = (options?: ScrollToOptions | number, y?: number) => {
    scrollable.scrollTop = (typeof options === 'number' ? y : options?.top) ?? scrollable.scrollTop;
  };
  let reflow = 0;
  const target = region.querySelector<HTMLElement>('#item-2')!;
  const other = region.querySelector<HTMLElement>('#item-1')!;
  const start = viewport ? 200 : 300;
  target.getBoundingClientRect = () => rect(start + reflow - scrollable.scrollTop);
  other.getBoundingClientRect = () => rect(start - 5 + reflow - scrollable.scrollTop);
  const query = document.querySelector.bind(document);
  vi.spyOn(document, 'querySelector').mockImplementation((selector) =>
    selector === ':target' ? target : query(selector),
  );
  router.setNavigation({}, 'hashchange', 2);
  router.url = '/test?query=1#item-2';
  routeFragment.next('item-2');
  router.events.next(new NavigationEnd(2, router.url, router.url));
  render();
  router.finishNavigation();
  scroll.scroll.mockClear();
  scroll.scroll.mockImplementation(() => {
    if (scenario === 'failed correction') return false;
    if (scenario !== 'no correction movement') scrollable.scrollTop = 200;
    return true;
  });

  vi.advanceTimersByTime(100);
  eventTarget.dispatchEvent(new Event('scroll'));
  vi.advanceTimersByTime(150);
  expect(scroll.scroll).toHaveBeenCalledExactlyOnceWith(
    'item-2',
    expect.objectContaining({ behavior: 'instant', displacement: 0 }),
  );
  const settledTop = scrollable.scrollTop;
  switch (scenario) {
    case 'external vertical scroll':
      container.scrollTop += 5;
      break;
    case 'external horizontal scroll':
      container.scrollLeft += 5;
      break;
    case 'wheel':
      container.dispatchEvent(new WheelEvent('wheel', { deltaY: 20 }));
      break;
    case 'touch':
      container.dispatchEvent(new Event('touchstart'));
      break;
    case 'keyboard':
      container.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
      break;
    case 'scrollbar':
      mockScrollbar(container);
      pressScrollbar(container);
      break;
    case 'new navigation':
      router.setNavigation({}, 'imperative', 3);
      router.events.next(new NavigationStart(3, '/test?query=2#item-2'));
      router.finishNavigation();
      break;
  }
  if (scenario !== 'pending publication only') eventTarget.dispatchEvent(new Event('scroll'));
  reflow = 350;
  vi.advanceTimersByTime(500);
  render();

  const keepDestination =
    viewport || scenario === 'own notification' || scenario === 'pending publication only';
  expect(scrollable.scrollTop).toBe(settledTop + (scenario === 'external vertical scroll' ? 5 : 0));
  expect(scroll.scroll).toHaveBeenCalledTimes(1);
  expect(host.scroll().activeAnchor()).toBe(keepDestination ? 'item-2' : 'item-1');
  expect(router.navigateByUrl).toHaveBeenCalledTimes(keepDestination ? 0 : 1);

  if (scenario === 'own notification') {
    // Only the first notification belongs to the correction, even at the same position.
    container.dispatchEvent(new Event('scroll'));
    vi.advanceTimersByTime(500);
    render();
    expect(host.scroll().activeAnchor()).toBe('item-1');
    expect(router.navigateByUrl).toHaveBeenCalledOnce();
  }
});

it.each(['element', 'document', 'window'] as const)(
  'animates toward the fragment and yields subsequent frames to %s wheel input',
  (scrollContext) => {
    vi.useFakeTimers();
    const { host, container, region, render, router, scroll } = setup('item-1', 1);
    host.source.set([1]);
    render();

    const scrollable = scrollContext === 'element' ? container : document.documentElement;
    if (scrollContext !== 'element') {
      container.style.overflowY = 'visible';
      const previous = document.documentElement.style.scrollBehavior;
      onTestFinished(() => {
        document.documentElement.style.scrollBehavior = previous;
      });
      document.documentElement.style.scrollBehavior = 'smooth';
      window.dispatchEvent(new Event('resize'));
    } else {
      container.style.scrollBehavior = 'smooth';
    }
    const previousTop = scrollable.scrollTop;
    scrollable.scrollTop = 100;
    const previous = Object.getOwnPropertyDescriptor(scrollable, 'scrollTo');
    onTestFinished(() => {
      scrollable.scrollTop = previousTop;
      if (previous) Object.defineProperty(scrollable, 'scrollTo', previous);
      else Reflect.deleteProperty(scrollable, 'scrollTo');
    });
    const move = vi.fn((options: ScrollToOptions) => {
      scrollable.scrollTop = options.top!;
    });
    Object.defineProperty(scrollable, 'scrollTo', { configurable: true, value: move });
    const target = region.querySelector<HTMLElement>('#item-2')!;
    target.getBoundingClientRect = () => rect(200);
    const query = document.querySelector.bind(document);
    vi.spyOn(document, 'querySelector').mockImplementation((selector) =>
      selector === ':target' ? target : query(selector),
    );

    router.setNavigation({}, 'hashchange', 2);
    router.url = '/test?query=1#item-2';
    router.events.next(new NavigationEnd(2, router.url, router.url));
    render();

    expect(move).toHaveBeenCalledExactlyOnceWith({ top: 100, behavior: 'instant' });
    vi.advanceTimersToNextFrame();
    expect(scrollable.scrollTop).toBeGreaterThan(100);
    expect(scrollable.scrollTop).toBeLessThan(300);
    const callsBeforeInput = move.mock.calls.length;
    scroll.scroll.mockClear();
    const wheel = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -120 });
    const receiver =
      scrollContext === 'element' ? container : scrollContext === 'document' ? document : window;
    receiver.dispatchEvent(wheel);
    expect(wheel.defaultPrevented).toBe(false);
    vi.runAllTimers();
    expect(move).toHaveBeenCalledTimes(callsBeforeInput);
    expect(scroll.scroll).not.toHaveBeenCalled();
  },
);

it('sets the target directly when native fragment scrolling has no window', () => {
  const { host, container } = setup();
  const directive = host.scroll();
  const previous = Object.getOwnPropertyDescriptor(document, 'defaultView');
  Object.defineProperty(document, 'defaultView', { configurable: true, value: null });
  try {
    const animate = Reflect.get(directive, 'animateNativeFragmentScroll') as (
      this: MagicScrollDirective,
      scrollable: HTMLElement,
      destination: number,
    ) => boolean;
    expect(animate.call(directive, container, 250)).toBe(true);
    expect(container.scrollTop).toBe(250);
  } finally {
    if (previous) Object.defineProperty(document, 'defaultView', previous);
    else Reflect.deleteProperty(document, 'defaultView');
  }
});

it('remeasures a passively sorted region after asynchronous DOM updates without scrolling or moving focus', async () => {
  vi.useFakeTimers();
  const { host, container, region, render, scroll, router } = setup('item-1');
  host.options.set({
    anchorPrefixes: ['item-'],
    restoreOnDataChange: false,
    preserveOnLayoutChange: false,
    debounceTime: 50,
  });
  for (const observer of Observer.instances) observer.callback();
  host.source.set([1]);
  render();
  scroll.scroll.mockClear();
  const button = document.createElement('button');
  region.prepend(button);
  button.focus();
  container.dispatchEvent(new Event('scroll'));

  router.setNavigation({}, 'imperative', 1);
  router.url = '/test?query=2&other=kept#item-1';
  router.events.next(new NavigationEnd(1, router.url, router.url));
  host.source.set(undefined);
  render();
  region.append(document.createElement('span'));
  await Promise.resolve();
  host.source.set([2]);
  render();

  const first = region.querySelector<HTMLElement>('#item-1')!;
  const second = region.querySelector<HTMLElement>('#item-2')!;
  first.getBoundingClientRect = () => rect(-400);
  second.getBoundingClientRect = () => rect(110);
  region.insertBefore(second, first);
  await Promise.resolve();
  for (const observer of Observer.instances) observer.callback();
  vi.advanceTimersByTime(50);
  render();
  expect(scroll.scroll).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(button);
  expect(host.scroll().activeAnchor()).toBe('item-2');
});

it('does not scroll on a late layout change from a passive sort after preservation is reenabled', async () => {
  vi.useFakeTimers();
  const { host, container, region, render, scroll, router } = setup('item-1');
  const normalOptions = {
    anchorPrefixes: ['item-'],
    preserveOnLayoutChange: true,
    debounceTime: 50,
  };
  host.options.set(normalOptions);
  host.source.set([1, 2]);
  render();
  scroll.scroll.mockClear();
  const button = document.createElement('button');
  region.prepend(button);
  button.focus();

  host.options.set({
    ...normalOptions,
    restoreOnDataChange: false,
    preserveOnLayoutChange: false,
    preserveOnResize: true,
  });
  render();
  router.setNavigation({}, 'imperative', 1);
  router.url = '/test?query=1&sort=descending#item-1';
  router.events.next(new NavigationEnd(1, router.url, router.url));

  const first = region.querySelector<HTMLElement>('#item-1')!;
  const second = region.querySelector<HTMLElement>('#item-2')!;
  first.getBoundingClientRect = () => rect(-400);
  second.getBoundingClientRect = () => rect(110);
  region.insertBefore(second, first);
  host.source.set([2, 1]);
  render();
  await Promise.resolve();
  vi.advanceTimersByTime(50);
  render();
  expect(host.scroll().activeAnchor()).toBe('item-2');
  expect(scroll.scroll).not.toHaveBeenCalled();

  host.options.set(normalOptions);
  render();
  const layoutObserver = Observer.instances
    .filter((observer) => observer.observe.mock.calls.some(([element]) => element === second))
    .at(-1)!;
  const deliverLateResize = (top: number, height: number) => {
    vi.advanceTimersToNextFrame();
    // Register after the settlement callback so the DOM changes later in the same frame.
    window.requestAnimationFrame(() => {
      second.getBoundingClientRect = () => rect(top, height);
    });
    vi.advanceTimersToNextFrame();
    // ResizeObserver delivers after all animation frame callbacks have run.
    layoutObserver.callback([{ target: second, contentRect: { width: 100, height } }]);
  };

  deliverLateResize(252, 60);
  vi.advanceTimersToNextFrame();

  expect(scroll.scroll).not.toHaveBeenCalled();
  second.getBoundingClientRect = () => rect(260, 70);
  layoutObserver.callback([{ target: second, contentRect: { width: 100, height: 70 } }]);
  vi.advanceTimersToNextFrame();
  vi.advanceTimersToNextFrame();
  vi.advanceTimersByTime(1);

  expect(scroll.scroll).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(button);

  second.getBoundingClientRect = () => rect(300, 80);
  layoutObserver.callback([{ target: second, contentRect: { width: 100, height: 80 } }]);
  vi.advanceTimersToNextFrame();

  expect(scroll.scroll).toHaveBeenCalledExactlyOnceWith(
    'item-2',
    expect.objectContaining({ behavior: 'instant', displacement: 160, scrollable: container }),
  );
  expect(document.activeElement).toBe(button);
});

it.each(['navigation', 'destruction'])(
  'cancels the pending passive-sort release task on %s',
  (reason) => {
    vi.useFakeTimers();
    const { fixture, host, render, router } = setup('item-1');
    const end = (id: number, url: string) => {
      router.setNavigation({}, 'imperative', id);
      router.events.next(new NavigationEnd(id, url, url));
    };

    host.options.set({ restoreOnDataChange: false, preserveOnLayoutChange: false });
    host.source.set([1, 2]);
    render();
    end(1, '/test?query=1&sort=descending#item-1');
    host.options.set({ preserveOnLayoutChange: true });
    render();

    vi.advanceTimersToNextFrame();
    const scheduleRelease = vi.spyOn(window, 'setTimeout');
    vi.advanceTimersToNextFrame();
    expect(scheduleRelease).toHaveBeenCalledExactlyOnceWith(expect.any(Function), 0);

    const cancelRelease = vi.spyOn(window, 'clearTimeout');
    if (reason === 'navigation') {
      end(2, '/test?query=1&sort=descending#item-2');
    } else {
      fixture.destroy();
    }

    expect(cancelRelease).toHaveBeenCalledWith(scheduleRelease.mock.results[0].value);
  },
);

it('does not classify unchanged URLs or path changes as passive reorders', () => {
  const { host, render, router, scroll } = setup('item-1');
  host.options.set({ restoreOnDataChange: false, preserveOnLayoutChange: true });
  host.source.set([]);
  render();
  const end = (id: number, url: string) => {
    router.setNavigation({}, 'imperative', id);
    router.events.next(new NavigationEnd(id, url, url));
  };
  end(1, '/test?query=1#item-1');
  host.options.set({ restoreOnDataChange: false, preserveOnLayoutChange: false });
  render();
  end(2, '/test?query=1#item-1');
  end(3, '/different?query=2#item-1');
  render();
  expect(scroll.scroll).toHaveBeenCalledTimes(1);
});

it('keeps scrollTo immediate without publishing over a pending foreign navigation', () => {
  const { host, router, render, scroll } = setup();
  host.source.set([1, 2]);
  render();
  scroll.scroll.mockClear();
  const previousNavigationCount = router.navigateByUrl.mock.calls.length;
  router.setNavigation({}, 'imperative');

  expect(host.scroll().scrollTo('item-2')).toBe(true);
  expect(scroll.scroll).toHaveBeenCalledExactlyOnceWith('item-2', expect.anything());
  render();

  expect(scroll.scroll).toHaveBeenCalledExactlyOnceWith('item-2', expect.anything());
  expect(router.navigateByUrl).toHaveBeenCalledTimes(previousNavigationCount);
});

it('treats a debounced scroll-spy write as local and clears its marker for later external fragments', () => {
  vi.useFakeTimers();
  const { host, container, region, render, scroll, routeFragment, router } = setup('item-1');
  host.options.set({ anchorPrefixes: ['item-'], debounceTime: 500 });
  host.source.set([1]);
  render();
  scroll.scroll.mockClear();
  region.querySelector<HTMLElement>('#item-1')!.getBoundingClientRect = () => rect(-400);
  region.querySelector<HTMLElement>('#item-2')!.getBoundingClientRect = () => rect(110);
  router.setNavigation({}, 'imperative');

  container.dispatchEvent(new Event('scroll'));
  vi.advanceTimersByTime(500);
  render();

  expect(host.scroll().activeAnchor()).toBe('item-2');
  expect(router.navigateByUrl).not.toHaveBeenCalled();
  expect(scroll.scroll).not.toHaveBeenCalled();

  routeFragment.next('explicit');
  render();
  expect(scroll.scroll).toHaveBeenCalledExactlyOnceWith('explicit', expect.anything());
});

it('does not republish scroll-spy anchors when only the route fragment changes', () => {
  vi.useFakeTimers();
  const { host, container, region, render, scroll, routeFragment, router } = setup('item-1');
  host.options.set({ anchorPrefixes: ['item-'], debounceTime: 500 });
  host.source.set([1]);
  render();
  region.querySelector<HTMLElement>('#item-1')!.getBoundingClientRect = () => rect(-400);
  region.querySelector<HTMLElement>('#item-2')!.getBoundingClientRect = () => rect(110);

  container.dispatchEvent(new Event('scroll'));
  vi.advanceTimersByTime(500);
  render();
  expect(router.navigateByUrl).toHaveBeenCalledOnce();
  routeFragment.next('item-2');
  render();
  scroll.scroll.mockClear();

  // An external navigation back to item-1 must not re-run phase 4 against the old viewport.
  router.setNavigation({}, 'imperative');
  routeFragment.next('item-1');
  render();

  expect(scroll.scroll).toHaveBeenCalledExactlyOnceWith('item-1', expect.anything());
  expect(host.scroll().activeAnchor()).toBe('item-1');
  expect(router.navigateByUrl).toHaveBeenCalledOnce();
});

it('waits for explicit undefined input, restores once, and preserves later data with the current fragment', () => {
  const { host, render, scroll, routeFragment } = setup();
  expect(scroll.scroll).not.toHaveBeenCalled();
  host.source.set([1]);
  render();
  expect(scroll.scroll).toHaveBeenCalledExactlyOnceWith(
    'item-1',
    expect.objectContaining({ behavior: 'instant', topOffset: 0 }),
  );
  routeFragment.next('item-2');
  host.source.set([1, 2]);
  render();
  expect(scroll.scroll).toHaveBeenLastCalledWith(
    'item-2',
    expect.objectContaining({ behavior: 'instant' }),
  );
  host.options.set({ restoreOnDataChange: false });
  render();
  host.source.set([3]);
  render();
  expect(scroll.scroll).toHaveBeenCalledTimes(3);
});

it('supports static resolver content without a source and retries initial anchor when DOM element is attached', async () => {
  TestBed.overrideComponent(Host, {
    set: {
      template:
        '<div class="container"><div magicScroll><section id="item-1"></section><section id="item-2"></section></div></div>',
    },
  });
  const { fixture, render, scroll } = setup('missing');
  expect(scroll.scroll).not.toHaveBeenCalled();
  const section = document.createElement('section');
  section.id = 'missing';
  fixture.nativeElement.querySelector('[magicScroll]').append(section);
  await Promise.resolve();
  render();
  expect(scroll.scroll).toHaveBeenCalledExactlyOnceWith(
    'missing',
    expect.objectContaining({ behavior: 'instant' }),
  );
});

it('combines global, local and per-call options and scopes IDs and explicit anchors', () => {
  TestBed.overrideComponent(Host, {
    add: {
      providers: [
        provideMagicScroll({
          headerOffset: 64,
          behavior: { interaction: 'auto' },
          ignoreWhenInView: 'full',
        }),
      ],
    },
  });
  const { host, region, render, scroll } = setup(null);
  host.source.set([]);
  host.options.set({
    anchorPrefixes: ['item-'],
    behavior: { interaction: 'instant' },
    headerOffset: 20,
  });
  render();
  const nested = document.createElement('div');
  nested.setAttribute('magicScroll', '');
  nested.innerHTML = '<section id="item-nested"></section>';
  region.append(nested);
  expect(host.scroll().scrollTo('excluded')).toBe(false);
  expect(host.scroll().scrollTo('item-nested')).toBe(false);
  expect(
    host
      .scroll()
      .scrollTo('#item-2', { behavior: 'smooth', topOffset: 8, ignoreWhenInView: 'none' }),
  ).toBe(true);
  expect(scroll.scroll).toHaveBeenLastCalledWith(
    '#item-2',
    expect.objectContaining({ behavior: 'smooth', topOffset: 8, ignoreWhenInView: 'none' }),
  );
  expect(host.scroll().activeAnchor()).toBe('item-2');
  host.scroll().scrollTo('other');
  expect(scroll.scroll).toHaveBeenLastCalledWith(
    'other',
    expect.objectContaining({ behavior: 'instant', topOffset: 20, ignoreWhenInView: 'full' }),
  );
  host.explicitId.set('renamed');
  render();
  expect(host.scroll().scrollTo('renamed')).toBe(true);
  scroll.scroll.mockReturnValueOnce(false);
  expect(host.scroll().scrollTo('item-1')).toBe(false);
  expect(host.scroll().activeAnchor()).toBe('renamed');
});

it('reveals region-owned anchors and ID-less descendants without changing navigation state or focus', () => {
  const { host, container, region, render, scroll, routeFragment, router } = setup('item-1');
  host.source.set([]);
  render();
  const directive = host.scroll();
  const restorationStatus = directive.restorationStatus();
  const activeAnchor = directive.activeAnchor();
  const routeFragmentValue = routeFragment.value;
  const navigationCount = router.navigateByUrl.mock.calls.length;
  const anchor = region.querySelector<HTMLElement>('#item-1')!;
  const idlessButton = document.createElement('button');
  region.append(idlessButton);
  const focusSentinel = document.createElement('button');
  document.body.append(focusSentinel);
  focusSentinel.focus();
  scroll.revealElement.mockClear();

  expect(directive.reveal('#item-1')).toBe(true);
  expect(scroll.revealElement).toHaveBeenLastCalledWith(
    anchor,
    expect.objectContaining({
      scrollable: container,
      topOffset: directive.offset(),
      bottomOffset: 0,
    }),
  );
  expect(directive.reveal(idlessButton)).toBe(true);
  expect(scroll.revealElement).toHaveBeenLastCalledWith(
    idlessButton,
    expect.objectContaining({ scrollable: container }),
  );
  expect(document.activeElement).toBe(focusSentinel);

  const nested = document.createElement('div');
  nested.setAttribute('magicScroll', '');
  const nestedTarget = document.createElement('button');
  nested.append(nestedTarget);
  region.append(nested);
  const foreignTarget = document.createElement('button');
  document.body.append(foreignTarget);
  const detachedTarget = document.createElement('button');
  const foreignDocumentTarget = document.implementation
    .createHTMLDocument()
    .createElement('button');

  expect(directive.reveal('missing')).toBe(false);
  expect(directive.reveal(region)).toBe(false);
  expect(directive.reveal(nestedTarget)).toBe(false);
  expect(directive.reveal(foreignTarget)).toBe(false);
  expect(directive.reveal(detachedTarget)).toBe(false);
  expect(directive.reveal(foreignDocumentTarget)).toBe(false);
  expect(scroll.revealElement).toHaveBeenCalledTimes(2);

  scroll.revealElement.mockReturnValueOnce({
    scrollable: container,
    scrollTop: container.scrollTop,
    moved: false,
  });
  expect(directive.reveal(idlessButton)).toBe(false);
  scroll.revealElement.mockReturnValueOnce(undefined);
  expect(directive.reveal(idlessButton)).toBe(false);
  expect(directive.restorationStatus()).toEqual(restorationStatus);
  expect(directive.activeAnchor()).toBe(activeAnchor);
  expect(routeFragment.value).toBe(routeFragmentValue);
  expect(router.navigateByUrl).toHaveBeenCalledTimes(navigationCount);
  expect(document.activeElement).toBe(focusSentinel);
});

it('cancels a pending layout correction for a valid reveal even when no movement is needed', () => {
  const { host, container, region, render, scroll } = setup('item-1');
  host.options.set({ anchorPrefixes: ['item-'], preserveOnLayoutChange: true });
  host.source.set([1]);
  render();

  const item1 = region.querySelector<HTMLElement>('#item-1')!;
  const hostObserver = Observer.instances.find((observer) =>
    observer.observe.mock.calls.some(([element]) => element === region),
  )!;
  let rafCallback: FrameRequestCallback | null = null;
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
    rafCallback = callback;
    return 42;
  });
  const cancelAnimationFrame = vi.spyOn(window, 'cancelAnimationFrame');

  hostObserver.callback([
    {
      target: item1,
      contentRect: { width: 100, height: 80 },
    } as unknown as ResizeObserverEntry,
  ]);
  expect(rafCallback).not.toBeNull();

  expect(host.scroll().reveal('missing')).toBe(false);
  expect(cancelAnimationFrame).not.toHaveBeenCalled();

  scroll.revealElement.mockReturnValueOnce({
    scrollable: container,
    scrollTop: container.scrollTop,
    moved: false,
  });
  expect(host.scroll().reveal(item1)).toBe(false);
  expect(cancelAnimationFrame).toHaveBeenCalledWith(42);
});

it('ends smooth navigation and suppresses late scroll events after a valid no-op reveal', () => {
  vi.useFakeTimers();
  const { host, container, region, render, scroll, router } = setup('item-1');
  host.options.set({ anchorPrefixes: ['item-'], preserveOnLayoutChange: true, debounceTime: 50 });
  host.source.set([1]);
  render();

  const directive = host.scroll();
  const item1 = region.querySelector<HTMLElement>('#item-1')!;
  const hostObserver = Observer.instances.find((observer) =>
    observer.observe.mock.calls.some(([element]) => element === region),
  )!;
  const focusSentinel = document.createElement('button');
  document.body.append(focusSentinel);
  focusSentinel.focus();
  directive.scrollTo('item-2', { behavior: 'smooth', focus: true });
  hostObserver.callback([
    {
      target: item1,
      contentRect: { width: 100, height: 120 },
    } as unknown as ResizeObserverEntry,
  ]);

  container.scrollTop = 42;
  container.dispatchEvent(new Event('scroll'));
  vi.advanceTimersByTime(25);
  const scrollTo = vi.fn();
  container.scrollTo = scrollTo;
  scroll.revealElement.mockReturnValueOnce({ scrollable: container, scrollTop: 42, moved: false });
  expect(directive.reveal(item1)).toBe(false);
  expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 42, behavior: 'instant' });
  expect(document.activeElement).toBe(focusSentinel);

  const navigateCount = router.navigateByUrl.mock.calls.length;
  const requestAnimationFrame = vi.spyOn(window, 'requestAnimationFrame');
  container.dispatchEvent(new Event('scrollend'));
  vi.advanceTimersByTime(3000);
  container.dispatchEvent(new Event('scroll'));
  vi.advanceTimersByTime(100);
  TestBed.tick();

  expect(requestAnimationFrame).not.toHaveBeenCalled();
  expect(router.navigateByUrl).toHaveBeenCalledTimes(navigateCount);
  expect(document.activeElement).toBe(focusSentinel);
});

it('focuses an already aligned target immediately in a bordered scroll container', () => {
  const { host, container, region, render } = setup();
  host.source.set([1]);
  render();
  Object.defineProperty(container, 'clientTop', { configurable: true, value: 10 });

  const directive = host.scroll();
  const item1 = region.querySelector<HTMLElement>('#item-1')!;
  item1.getBoundingClientRect = () => rect(110 + directive.offset());
  const focusSentinel = document.createElement('button');
  document.body.append(focusSentinel);
  focusSentinel.focus();

  expect(directive.scrollTo('item-1', { behavior: 'smooth', focus: true })).toBe(true);
  expect(document.activeElement).toBe(item1);
});

it('preserves a bordered container displacement from its inner scrollport edge', () => {
  vi.useFakeTimers();
  const { host, container, region, render, scroll } = setup('item-1');
  host.options.set({ anchorPrefixes: ['item-'], preserveOnResize: true });
  host.source.set([1]);
  render();
  Object.defineProperty(container, 'clientTop', { configurable: true, value: 10 });
  container.getBoundingClientRect = () => rect(100, 500);
  const item1 = region.querySelector<HTMLElement>('#item-1')!;
  item1.getBoundingClientRect = () => rect(150);
  scroll.revealElement.mockReturnValueOnce({
    scrollable: container,
    scrollTop: container.scrollTop,
    moved: true,
  });
  expect(host.scroll().reveal(item1)).toBe(true);
  scroll.scroll.mockClear();

  window.dispatchEvent(new Event('resize'));
  vi.advanceTimersToNextFrame();

  expect(scroll.scroll).toHaveBeenCalledWith(
    'item-1',
    expect.objectContaining({ displacement: 40 }),
  );
});

it('returns false during SSR without calling the scroll service', () => {
  const { host, scroll } = setup('item-1');
  const restorationStatus = host.scroll().restorationStatus();
  const original = Object.getOwnPropertyDescriptor(document, 'defaultView');
  Object.defineProperty(document, 'defaultView', { configurable: true, value: null });

  try {
    expect(host.scroll().reveal('item-1')).toBe(false);
    expect(host.scroll().restorationStatus()).toEqual(restorationStatus);
    expect(scroll.revealElement).not.toHaveBeenCalled();
  } finally {
    if (original) Object.defineProperty(document, 'defaultView', original);
    else Reflect.deleteProperty(document, 'defaultView');
  }
});

it('uses lastSuccessfulNavigation when the Router has no getCurrentNavigation method', () => {
  const { host, router, render } = setup('item-1');
  Object.defineProperty(router, 'getCurrentNavigation', { configurable: true, value: undefined });
  router.url = '/test?query=2#item-2';
  router.setNavigation({}, 'imperative', 1);

  router.events.next(new NavigationEnd(1, router.url, router.url));
  render();

  expect(host.scroll().restorationStatus()).toEqual({
    state: 'pending',
    revision: 1,
    destination: 'item-2',
  });
});

it('records a reveal position even when the region has no active anchors', () => {
  vi.useFakeTimers();
  const { host, container, region, render, scroll, router } = setup(null);
  host.source.set([]);
  render();
  const target = document.createElement('button');
  region.replaceChildren(target);
  scroll.revealElement.mockReturnValueOnce({ scrollable: container, scrollTop: 12, moved: true });

  expect(host.scroll().reveal(target)).toBe(true);
  container.scrollTop = 12;
  container.dispatchEvent(new Event('scroll'));
  vi.advanceTimersByTime(100);
  TestBed.tick();
  expect(router.navigateByUrl).not.toHaveBeenCalled();
});

it('discards an old spy timer and late correction events but publishes the next real scroll', () => {
  vi.useFakeTimers();
  const { host, container, render, router, routeFragment } = setup('original');
  host.source.set([]);
  host.options.set({ anchorPrefixes: ['item-'], debounceTime: 50 });
  render();
  const restorationStatus = host.scroll().restorationStatus();

  container.dispatchEvent(new Event('scroll'));
  vi.advanceTimersByTime(25);
  expect(host.scroll().reveal('#item-1')).toBe(true);
  container.dispatchEvent(new Event('scroll'));
  vi.advanceTimersByTime(100);
  TestBed.tick();
  expect(router.navigateByUrl).not.toHaveBeenCalled();
  expect(routeFragment.value).toBe('original');
  expect(host.scroll().restorationStatus()).toEqual(restorationStatus);

  container.dispatchEvent(new Event('scrollend'));
  container.scrollTop = 0.5;
  container.dispatchEvent(new Event('scroll'));
  vi.advanceTimersByTime(50);
  TestBed.tick();
  expect(router.navigateByUrl).toHaveBeenCalledOnce();
  expect(router.createUrlTree).toHaveBeenCalledWith(
    [],
    expect.objectContaining({ fragment: 'item-1', queryParamsHandling: 'preserve' }),
  );
});

it('keeps the fragment when the first reveal scroll event arrives with a layout offset', () => {
  vi.useFakeTimers();
  const { host, container, region, render, scroll, router } = setup('original');
  host.source.set([]);
  host.options.set({ anchorPrefixes: ['item-'], debounceTime: 50 });
  render();
  const directive = host.scroll();
  const restorationStatus = directive.restorationStatus();
  const action = document.createElement('button');
  region.append(action);

  container.scrollTop = 100;
  scroll.revealElement.mockReturnValueOnce({ scrollable: container, scrollTop: 100, moved: true });
  expect(directive.reveal(action)).toBe(true);

  // The browser can adjust the position before delivering the queued scroll event.
  container.scrollTop = 102;
  container.dispatchEvent(new Event('scroll'));
  vi.advanceTimersByTime(50);
  TestBed.tick();
  expect(router.navigateByUrl).not.toHaveBeenCalled();
  expect(directive.restorationStatus()).toEqual(restorationStatus);

  container.dispatchEvent(new WheelEvent('wheel', { deltaY: 120 }));
  container.scrollTop = 222;
  container.dispatchEvent(new Event('scroll'));
  vi.advanceTimersByTime(50);
  TestBed.tick();
  expect(router.navigateByUrl).toHaveBeenCalledOnce();
  expect(router.createUrlTree).toHaveBeenCalledWith(
    [],
    expect.objectContaining({ fragment: 'item-1', queryParamsHandling: 'preserve' }),
  );
});

it('keeps repeated correction events suppressed at the latest measured container position', () => {
  vi.useFakeTimers();
  const { host, container, region, render, scroll, router } = setup('original');
  host.source.set([]);
  host.options.set({ anchorPrefixes: ['item-'], debounceTime: 50 });
  render();
  const target = region.querySelector<HTMLElement>('#item-1')!;

  scroll.revealElement.mockReturnValueOnce({ scrollable: container, scrollTop: 10, moved: true });
  expect(host.scroll().reveal(target)).toBe(true);
  container.scrollTop = 10;
  scroll.revealElement.mockReturnValueOnce({ scrollable: container, scrollTop: 20, moved: true });
  expect(host.scroll().reveal(target)).toBe(true);
  container.scrollTop = 20;

  container.dispatchEvent(new Event('scroll'));
  container.dispatchEvent(new Event('scroll'));
  vi.advanceTimersByTime(100);
  TestBed.tick();
  expect(router.navigateByUrl).not.toHaveBeenCalled();
});

it('suppresses changing correction positions until scrollend and then accepts a new scroll', () => {
  vi.useFakeTimers();
  const { host, container, render, router } = setup('original');
  host.source.set([]);
  host.options.set({ anchorPrefixes: ['item-'], debounceTime: 50 });
  render();
  expect(host.scroll().reveal('#item-1')).toBe(true);

  for (const position of [2, 9]) {
    container.scrollTop = position;
    container.dispatchEvent(new Event('scroll'));
    vi.advanceTimersByTime(50);
    TestBed.tick();
  }
  container.dispatchEvent(new Event('scrollend'));
  expect(router.navigateByUrl).not.toHaveBeenCalled();

  container.scrollTop = 120;
  container.dispatchEvent(new Event('scroll'));
  vi.advanceTimersByTime(50);
  TestBed.tick();
  expect(router.navigateByUrl).toHaveBeenCalledOnce();
});

it('publishes a wheel scroll that starts before the queued reveal event', () => {
  vi.useFakeTimers();
  const { host, container, render, router } = setup('original');
  host.source.set([]);
  host.options.set({ anchorPrefixes: ['item-'], debounceTime: 50 });
  render();
  expect(host.scroll().reveal('#item-1')).toBe(true);

  container.scrollTop = 2;
  container.dispatchEvent(new WheelEvent('wheel', { deltaY: 120 }));
  container.dispatchEvent(new Event('scroll'));
  vi.advanceTimersByTime(50);
  TestBed.tick();
  expect(router.navigateByUrl).not.toHaveBeenCalled();

  container.scrollTop = 122;
  container.dispatchEvent(new Event('scroll'));
  container.dispatchEvent(new Event('scrollend'));
  vi.advanceTimersByTime(50);
  TestBed.tick();
  expect(router.navigateByUrl).toHaveBeenCalledOnce();
});

function mockScrollbar(container: HTMLElement) {
  Object.defineProperties(container, {
    clientWidth: { configurable: true, value: 85 },
    offsetWidth: { configurable: true, value: 100 },
    offsetHeight: { configurable: true, value: 500 },
    scrollHeight: { configurable: true, value: 800 },
  });
}

function mockOverlayScrollbar(container: HTMLElement) {
  Object.defineProperties(container, {
    clientWidth: { configurable: true, value: 100 },
    offsetWidth: { configurable: true, value: 100 },
    offsetHeight: { configurable: true, value: 500 },
    scrollHeight: { configurable: true, value: 800 },
  });
}

function pressScrollbar(target: EventTarget, options: PointerEventInit = {}) {
  target.dispatchEvent(
    new PointerEvent('pointerdown', {
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
      buttons: 1,
      clientX: 95,
      clientY: 125,
      bubbles: true,
      ...options,
    }),
  );
}

it.each([
  { scrollContext: 'element', direction: 'ltr' },
  { scrollContext: 'viewport', direction: 'ltr' },
  { scrollContext: 'element', direction: 'rtl' },
] as const)(
  'publishes a drag on an overlay $direction $scrollContext scrollbar while reveal settles',
  ({ scrollContext, direction }) => {
    vi.useFakeTimers();
    const { host, container, region, render, router } = setup('original');
    host.source.set([]);
    host.options.set({ anchorPrefixes: ['item-'], debounceTime: 50 });
    const root = document.documentElement;
    const scrollable = scrollContext === 'viewport' ? root : container;
    const eventTarget = scrollContext === 'viewport' ? document : container;
    if (scrollContext === 'element') container.style.direction = direction;
    if (scrollContext === 'viewport') {
      host.overflow.set('visible');
      Object.defineProperties(root, {
        clientWidth: { configurable: true, value: window.innerWidth },
        clientHeight: { configurable: true, value: 500 },
        scrollHeight: { configurable: true, value: 800 },
        scrollTop: { configurable: true, writable: true, value: 0 },
      });
    } else {
      mockOverlayScrollbar(container);
    }
    region.querySelector<HTMLElement>('#item-1')!.getBoundingClientRect = () =>
      rect(110 - scrollable.scrollTop);
    region.querySelector<HTMLElement>('#item-2')!.getBoundingClientRect = () =>
      rect(200 - scrollable.scrollTop);
    render();

    expect(host.scroll().reveal('#item-1')).toBe(true);
    const clientX =
      direction === 'rtl' ? 2 : scrollContext === 'viewport' ? window.innerWidth - 2 : 98;
    pressScrollbar(scrollable, { clientX, clientY: 125 });
    scrollable.scrollTop = 100;
    eventTarget.dispatchEvent(new Event('scroll'));
    window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientY: 225 }));
    eventTarget.dispatchEvent(new Event('scrollend'));
    vi.advanceTimersByTime(50);
    TestBed.tick();

    expect(router.navigateByUrl).toHaveBeenCalledOnce();
    expect(router.createUrlTree).toHaveBeenCalledOnce();
  },
);

it.each(['element', 'viewport'] as const)(
  'does not treat a content press at the %s overlay edge as a scrollbar drag',
  (scrollContext) => {
    vi.useFakeTimers();
    const { host, container, region, render, router } = setup('original');
    host.source.set([]);
    host.options.set({ anchorPrefixes: ['item-'], debounceTime: 50 });
    const root = document.documentElement;
    const scrollable = scrollContext === 'viewport' ? root : container;
    const eventTarget = scrollContext === 'viewport' ? document : container;
    if (scrollContext === 'viewport') {
      host.overflow.set('visible');
      Object.defineProperties(root, {
        clientWidth: { configurable: true, value: window.innerWidth },
        clientHeight: { configurable: true, value: 500 },
        scrollHeight: { configurable: true, value: 800 },
        scrollTop: { configurable: true, writable: true, value: 0 },
      });
    } else {
      mockOverlayScrollbar(container);
    }
    region.querySelector<HTMLElement>('#item-1')!.getBoundingClientRect = () =>
      rect(110 - scrollable.scrollTop);
    region.querySelector<HTMLElement>('#item-2')!.getBoundingClientRect = () =>
      rect(200 - scrollable.scrollTop);
    render();

    expect(host.scroll().reveal('#item-1')).toBe(true);
    const clientX = scrollContext === 'viewport' ? window.innerWidth - 2 : 98;
    pressScrollbar(region, { clientX, clientY: 125 });
    scrollable.scrollTop = 100;
    eventTarget.dispatchEvent(new Event('scroll'));
    window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientY: 225 }));
    eventTarget.dispatchEvent(new Event('scrollend'));
    vi.advanceTimersByTime(50);
    TestBed.tick();

    expect(router.navigateByUrl).not.toHaveBeenCalled();
  },
);

it('publishes a stationary track click with a small custom thumb minimum height', () => {
  vi.useFakeTimers();
  const { host, container, region, render, router } = setup('original');
  host.source.set([]);
  host.options.set({ anchorPrefixes: ['item-'], debounceTime: 50 });
  mockScrollbar(container);
  region.querySelector<HTMLElement>('#item-1')!.getBoundingClientRect = () =>
    rect(220 - container.scrollTop);
  region.querySelector<HTMLElement>('#item-2')!.getBoundingClientRect = () =>
    rect(320 - container.scrollTop);
  render();
  const thumb = document.createElement('div').style;
  thumb.height = 'auto';
  thumb.minHeight = '1px';
  const getComputedStyle = window.getComputedStyle;
  Object.defineProperty(window, 'CSS', {
    configurable: true,
    value: { supports: (feature: string) => feature === 'selector(::-webkit-scrollbar-thumb)' },
  });
  vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) =>
    pseudo === '::-webkit-scrollbar-thumb' ? thumb : getComputedStyle(element, pseudo),
  );

  container.scrollTop = 150;
  expect(host.scroll().reveal('#item-1')).toBe(true);
  pressScrollbar(container, { clientY: 575 });
  container.scrollTop = 100;
  container.dispatchEvent(new Event('scroll'));
  container.dispatchEvent(new Event('scrollend'));
  window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientY: 575 }));
  vi.advanceTimersByTime(50);
  TestBed.tick();

  expect(router.navigateByUrl).toHaveBeenCalledOnce();
  expect(router.createUrlTree).toHaveBeenCalledWith(
    [],
    expect.objectContaining({ fragment: 'item-1' }),
  );
});

it.each(['before', 'after', 'on the left before'])(
  'publishes a scrollbar drag starting %s reveal',
  (start) => {
    vi.useFakeTimers();
    const { host, container, region, render, router } = setup('original');
    host.source.set([]);
    host.options.set({ anchorPrefixes: ['item-'], debounceTime: 50 });
    mockScrollbar(container);
    if (start === 'on the left before') {
      Object.defineProperties(container, { clientLeft: { value: 20 }, clientWidth: { value: 60 } });
      container.style.border = '5px solid';
      container.style.direction = 'rtl';
      container.style.scrollbarGutter = 'stable both-edges';
    }
    region.querySelector<HTMLElement>('#item-1')!.getBoundingClientRect = () =>
      rect(110 - container.scrollTop);
    region.querySelector<HTMLElement>('#item-2')!.getBoundingClientRect = () =>
      rect(200 - container.scrollTop);
    render();

    if (start === 'on the left before') pressScrollbar(container, { clientX: 12 });
    if (start === 'before') pressScrollbar(container);
    expect(host.scroll().reveal('#item-1')).toBe(true);
    if (start === 'after') pressScrollbar(container);

    // A queued reveal event still must not publish when the thumb has not moved.
    container.dispatchEvent(new Event('scroll'));
    vi.advanceTimersByTime(50);
    TestBed.tick();
    expect(router.navigateByUrl).not.toHaveBeenCalled();

    if (start !== 'after') {
      container.scrollTop = 100;
      container.dispatchEvent(new Event('scroll'));
    }
    container.dispatchEvent(
      new PointerEvent('pointerup', { pointerId: 1, clientY: 225, bubbles: true }),
    );
    if (start === 'after') container.scrollTop = 100;
    container.dispatchEvent(new Event('scroll'));
    container.dispatchEvent(new Event('scrollend'));
    vi.advanceTimersByTime(50);
    TestBed.tick();
    expect(router.navigateByUrl).toHaveBeenCalledOnce();
    expect(router.createUrlTree).toHaveBeenCalledWith(
      [],
      expect.objectContaining({ fragment: 'item-2' }),
    );
  },
);

it.each([
  { clientY: 145, finalTop: 100, releaseFirst: false },
  { clientY: 575, finalTop: 200, releaseFirst: true },
])(
  'publishes a stationary scrollbar track click at $clientY',
  ({ clientY, finalTop, releaseFirst }) => {
    vi.useFakeTimers();
    const { host, container, region, render, router } = setup('original');
    host.source.set([]);
    host.options.set({ anchorPrefixes: ['item-'], debounceTime: 50 });
    mockScrollbar(container);
    region.querySelector<HTMLElement>('#item-1')!.getBoundingClientRect = () =>
      rect(220 - container.scrollTop);
    region.querySelector<HTMLElement>('#item-2')!.getBoundingClientRect = () =>
      rect(320 - container.scrollTop);
    render();

    container.scrollTop = 150;
    expect(host.scroll().reveal('#item-1')).toBe(true);
    pressScrollbar(container, { clientY });
    const release = () =>
      window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientY }));
    if (releaseFirst) {
      release();
      container.dispatchEvent(new Event('scroll')); // Queued reveal position, unchanged since pointerdown.
      vi.advanceTimersByTime(50);
      TestBed.tick();
      expect(router.navigateByUrl).not.toHaveBeenCalled();
    }
    container.scrollTop = finalTop;
    container.dispatchEvent(new Event('scroll'));
    container.dispatchEvent(new Event('scrollend'));
    if (!releaseFirst) release();
    vi.advanceTimersByTime(50);
    TestBed.tick();
    expect(router.navigateByUrl).toHaveBeenCalledOnce();
    expect(router.createUrlTree).toHaveBeenCalledWith(
      [],
      expect.objectContaining({ fragment: releaseFirst ? 'item-2' : 'item-1' }),
    );
  },
);

it.each([
  { clientY: 575, correction: 0, height: 'auto', minHeight: '0px' },
  { clientY: 512, correction: 2, height: 'auto', minHeight: '0px' },
  { clientY: 575, correction: 2, height: '480px', minHeight: '0px' },
  { clientY: 575, correction: 2, height: 'auto', minHeight: '480px' },
  { clientY: 575, correction: 2, height: 'auto', minHeight: 'calc(100% - 1px)' },
])(
  'keeps reveal quiet for an unchanged position or ambiguous scrollbar click ($clientY, $height, $minHeight)',
  ({ clientY, correction, height, minHeight }) => {
    vi.useFakeTimers();
    const { host, container, render, router } = setup('original');
    host.source.set([]);
    host.options.set({ anchorPrefixes: ['item-'], debounceTime: 50 });
    mockScrollbar(container);
    render();
    const thumb = document.createElement('div').style;
    thumb.height = height;
    thumb.minHeight = minHeight;
    const getComputedStyle = window.getComputedStyle;
    Object.defineProperty(window, 'CSS', {
      configurable: true,
      value: { supports: (feature: string) => feature === 'selector(::-webkit-scrollbar-thumb)' },
    });
    vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) =>
      pseudo === '::-webkit-scrollbar-thumb' ? thumb : getComputedStyle(element, pseudo),
    );

    container.scrollTop = 150;
    expect(host.scroll().reveal('#item-1')).toBe(true);
    pressScrollbar(container, { clientY });
    window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientY }));
    container.scrollTop += correction;
    container.dispatchEvent(new Event('scroll'));
    container.dispatchEvent(new Event('scrollend'));
    vi.advanceTimersByTime(50);
    TestBed.tick();
    expect(router.navigateByUrl).not.toHaveBeenCalled();
  },
);

it.each([false, true])(
  'does not publish while a scrollbar thumb stays stationary (early scrollend: %s)',
  (earlyEnd) => {
    vi.useFakeTimers();
    const { host, container, render, router } = setup('original');
    host.source.set([]);
    host.options.set({ anchorPrefixes: ['item-'], debounceTime: 50 });
    mockScrollbar(container);
    render();
    pressScrollbar(container);
    expect(host.scroll().reveal('#item-1')).toBe(true);
    if (earlyEnd) container.dispatchEvent(new Event('scrollend'));
    container.scrollTop = 9;
    container.dispatchEvent(new Event('scroll'));
    vi.advanceTimersByTime(50);
    TestBed.tick();
    expect(router.navigateByUrl).not.toHaveBeenCalled();

    window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientY: 125 }));
    container.dispatchEvent(new Event('scroll'));
    container.dispatchEvent(new Event('scrollend'));
    vi.advanceTimersByTime(50);
    TestBed.tick();
    expect(router.navigateByUrl).not.toHaveBeenCalled();

    container.scrollTop = 120;
    container.dispatchEvent(new Event('scroll'));
    vi.advanceTimersByTime(50);
    TestBed.tick();
    expect(router.navigateByUrl).toHaveBeenCalledOnce();
  },
);

it('does not delay scrollbar scrolling when reveal did not need to move', () => {
  vi.useFakeTimers();
  const { host, container, render, router, scroll } = setup('original');
  host.source.set([]);
  host.options.set({ anchorPrefixes: ['item-'], debounceTime: 50 });
  mockScrollbar(container);
  render();
  pressScrollbar(container);
  scroll.revealElement.mockReturnValueOnce({ scrollable: container, scrollTop: 0, moved: false });
  expect(host.scroll().reveal('#item-2')).toBe(false);

  container.scrollTop = 120;
  container.dispatchEvent(new Event('scroll'));
  vi.advanceTimersByTime(50);
  TestBed.tick();
  expect(router.navigateByUrl).toHaveBeenCalledOnce();
});

it('preserves reveal suppression for presses outside the vertical scrollbar', () => {
  vi.useFakeTimers();
  const { host, container, region, render, router } = setup('original');
  host.source.set([]);
  host.options.set({ anchorPrefixes: ['item-'], debounceTime: 50 });
  mockScrollbar(container);
  render();
  expect(host.scroll().reveal('#item-1')).toBe(true);

  container.dispatchEvent(new Event('pointerdown'));
  pressScrollbar(container, { pointerType: 'touch' });
  pressScrollbar(container, { button: 2 });
  pressScrollbar(region);
  pressScrollbar(container, { clientX: 50 });
  pressScrollbar(container, { clientY: 99 });
  pressScrollbar(container, { clientY: 601 });
  pressScrollbar(container, { clientX: -1 });
  pressScrollbar(container, { clientX: 101 });
  Object.defineProperty(container, 'clientLeft', { value: 15 });
  container.style.scrollbarGutter = 'stable both-edges';
  container.style.direction = 'ltr';
  pressScrollbar(container, { clientX: 10 });
  Object.defineProperty(container, 'scrollHeight', { value: 500 });
  pressScrollbar(container, { clientX: 10 });
  vi.spyOn(document, 'defaultView', 'get').mockReturnValueOnce(null);
  pressScrollbar(container);

  container.scrollTop = 9;
  container.dispatchEvent(new Event('scroll'));
  container.dispatchEvent(new Event('scrollend'));
  vi.advanceTimersByTime(50);
  TestBed.tick();
  expect(router.navigateByUrl).not.toHaveBeenCalled();
});

it('recognizes only the document viewport scrollbar when the region has no container', () => {
  vi.useFakeTimers();
  const { host, render, router } = setup('original');
  host.overflow.set('visible');
  host.source.set([]);
  host.options.set({ anchorPrefixes: ['item-'], debounceTime: 50 });
  render();
  const root = document.documentElement;
  vi.spyOn(root, 'clientWidth', 'get').mockReturnValue(window.innerWidth - 15);
  vi.spyOn(root, 'clientHeight', 'get').mockReturnValue(500);
  const scrollHeight = vi.spyOn(root, 'scrollHeight', 'get').mockReturnValue(500);
  vi.spyOn(root, 'scrollTop', 'get').mockReturnValue(0);
  const x = window.innerWidth - 5;
  const directive = host.scroll();
  expect(directive.reveal('#item-1')).toBe(true);
  pressScrollbar(document.body, { clientX: x });
  pressScrollbar(root, { clientX: x });
  scrollHeight.mockReturnValue(800);
  pressScrollbar(root, { clientX: x - 20 });
  pressScrollbar(root, { clientX: window.innerWidth });
  pressScrollbar(root, { clientX: x, clientY: -1 });
  pressScrollbar(root, { clientX: x, clientY: 501 });

  vi.spyOn(root, 'scrollTop', 'get').mockReturnValue(9);
  document.dispatchEvent(new Event('scroll'));
  vi.advanceTimersByTime(50);
  TestBed.tick();
  expect(router.navigateByUrl).not.toHaveBeenCalled();

  pressScrollbar(root, { clientX: x });
  window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 2 }));
  expect(directive.reveal('#item-1')).toBe(true);
  vi.spyOn(root, 'scrollTop', 'get').mockReturnValue(120);
  window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1 }));
  document.dispatchEvent(new Event('scroll'));
  document.dispatchEvent(new Event('scrollend'));
  vi.advanceTimersByTime(50);
  TestBed.tick();
  expect(router.navigateByUrl).toHaveBeenCalledOnce();
});

it.each(['pointerup', 'pointercancel', 'blur'])(
  'forgets a scrollbar press that ends with %s before reveal',
  (end) => {
    vi.useFakeTimers();
    const { host, container, render, router } = setup('original');
    host.source.set([]);
    host.options.set({ anchorPrefixes: ['item-'], debounceTime: 50 });
    mockScrollbar(container);
    render();
    pressScrollbar(container);
    window.dispatchEvent(new PointerEvent(end, { pointerId: 1 }));
    expect(host.scroll().reveal('#item-1')).toBe(true);
    container.scrollTop = 9;
    container.dispatchEvent(new Event('scroll'));
    container.dispatchEvent(new Event('scrollend'));
    vi.advanceTimersByTime(50);
    TestBed.tick();
    expect(router.navigateByUrl).not.toHaveBeenCalled();
  },
);

it.each(['none', 'thumb', 'track held', 'track released'])(
  'does not let an old reveal event replace a newer navigation (scrollbar press: %s)',
  (press) => {
    vi.useFakeTimers();
    const { host, container, render, routeFragment, router } = setup('original');
    host.source.set([]);
    host.options.set({ anchorPrefixes: ['item-'], debounceTime: 50 });
    render();
    const directive = host.scroll();
    if (press !== 'none') mockScrollbar(container);
    if (press === 'thumb') {
      pressScrollbar(container);
    }
    expect(directive.reveal('#item-1')).toBe(true);
    if (press === 'track held' || press === 'track released') {
      pressScrollbar(container, { clientY: 575 });
    }
    if (press === 'track released') {
      window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientY: 575 }));
    }

    const url = '/test?query=2';
    router.setNavigation({}, 'imperative', 1);
    router.events.next(new NavigationStart(1, url));
    routeFragment.next(null);
    router.url = url;
    router.events.next(new NavigationEnd(1, url, url));
    router.finishNavigation();
    render();
    const newStatus = directive.restorationStatus();
    expect(newStatus).toEqual({ state: 'idle', revision: 1 });

    container.scrollTop = 2;
    if (press === 'thumb' || press === 'track held') {
      const clientY = press === 'track held' ? 575 : 225;
      window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientY }));
    }
    container.dispatchEvent(new Event('scroll'));
    container.dispatchEvent(new Event('scrollend'));
    vi.advanceTimersByTime(50);
    TestBed.tick();
    expect(router.navigateByUrl).not.toHaveBeenCalled();
    expect(directive.restorationStatus()).toEqual(newStatus);

    container.scrollTop = 120;
    container.dispatchEvent(new Event('scroll'));
    vi.advanceTimersByTime(50);
    TestBed.tick();
    expect(router.navigateByUrl).toHaveBeenCalledOnce();
  },
);

it('publishes an explicit scrollTo destination while a reveal scroll event is still queued', () => {
  vi.useFakeTimers();
  const { host, container, render, router } = setup('original');
  host.source.set([]);
  host.options.set({ anchorPrefixes: ['item-'], debounceTime: 50 });
  render();
  const directive = host.scroll();
  expect(directive.reveal('#item-1')).toBe(true);
  expect(directive.scrollTo('item-2', { behavior: 'instant' })).toBe(true);
  render();
  expect(router.navigateByUrl).toHaveBeenCalledOnce();
  expect(router.createUrlTree).toHaveBeenCalledWith(
    [],
    expect.objectContaining({ fragment: 'item-2' }),
  );

  container.scrollTop = 2;
  container.dispatchEvent(new Event('scroll'));
  container.dispatchEvent(new Event('scrollend'));
  vi.advanceTimersByTime(50);
  TestBed.tick();
  expect(router.navigateByUrl).toHaveBeenCalledOnce();
  expect(directive.restorationStatus()).toEqual({
    state: 'restored',
    revision: 1,
    destination: 'item-2',
  });
});

it('clears reveal event ownership on container changes and destroy', () => {
  vi.useFakeTimers();
  const { host, container, render, scroll, router, fixture } = setup('original');
  host.source.set([]);
  host.options.set({ anchorPrefixes: ['item-'], debounceTime: 50 });
  render();

  scroll.revealElement.mockReturnValueOnce({ scrollable: container, scrollTop: 10, moved: true });
  expect(host.scroll().reveal('#item-1')).toBe(true);
  container.scrollTop = 10;
  host.overflow.set('visible');
  render();
  scroll.revealElement.mockReturnValueOnce({
    scrollable: document.documentElement,
    scrollTop: document.documentElement.scrollTop,
    moved: true,
  });
  expect(host.scroll().reveal('#item-2')).toBe(true);
  const currentTarget = scroll.revealElement.mock.lastCall?.[1]?.scrollable ?? document;

  container.scrollTop = 30;
  container.dispatchEvent(new Event('scroll'));
  currentTarget.dispatchEvent(new Event('scroll'));
  vi.advanceTimersByTime(100);
  TestBed.tick();
  expect(router.navigateByUrl).not.toHaveBeenCalled();

  fixture.destroy();
  currentTarget.dispatchEvent(new Event('scroll'));
  vi.advanceTimersByTime(100);
  TestBed.tick();
  expect(router.navigateByUrl).not.toHaveBeenCalled();
});

it('supports multiple anchorPrefixes and excludes non-matching and generated IDs', () => {
  const { host, region, render, scroll } = setup(null);
  host.source.set([]);

  const sec = document.createElement('section');
  sec.id = 'sec-alpha';
  const matInput = document.createElement('input');
  matInput.id = 'mat-input-42';
  region.append(sec, matInput);

  host.options.set({
    anchorPrefixes: ['item-', 'sec-'],
  });
  render();

  // Both 'item-' and 'sec-' prefixes are eligible
  expect(host.scroll().scrollTo('item-1')).toBe(true);
  expect(scroll.scroll).toHaveBeenLastCalledWith('item-1', expect.anything());

  expect(host.scroll().scrollTo('sec-alpha')).toBe(true);
  expect(scroll.scroll).toHaveBeenLastCalledWith('sec-alpha', expect.anything());

  // Explicit scrollAnchor remains eligible
  expect(host.scroll().scrollTo('other')).toBe(true);

  // Generated Angular Material control ID and unlisted prefixes are excluded
  expect(host.scroll().scrollTo('mat-input-42')).toBe(false);
  expect(host.scroll().scrollTo('excluded')).toBe(false);
});

it('enforces strict explicit-only anchor selection disregarding prefixes and generated control IDs', () => {
  const { host, region, render, scroll } = setup(null);
  host.source.set([]);

  const matInput = document.createElement('input');
  matInput.id = 'mat-mdc-form-field-0';
  region.append(matInput);

  host.options.set({
    anchorSelection: 'explicit',
    anchorPrefixes: ['item-'], // Even if prefix is provided, explicit selection overrides it
  });
  render();

  // In explicit mode, elements without data-scroll-anchor are excluded even if they match prefixes
  expect(host.scroll().scrollTo('item-1')).toBe(false);
  expect(host.scroll().scrollTo('item-2')).toBe(false);
  expect(host.scroll().scrollTo('mat-mdc-form-field-0')).toBe(false);
  expect(host.scroll().scrollTo('excluded')).toBe(false);

  // Only explicitly marked scrollAnchor elements are eligible
  expect(host.scroll().scrollTo('other')).toBe(true);
  expect(scroll.scroll).toHaveBeenLastCalledWith('other', expect.anything());
});

it('supports empty anchorPrefixes list matching only explicit markers in all-selection mode', () => {
  const { host, render, scroll } = setup(null);
  host.source.set([]);

  host.options.set({
    anchorPrefixes: [],
  });
  render();

  // With empty prefix list, prefix matching is disabled
  expect(host.scroll().scrollTo('item-1')).toBe(false);
  expect(host.scroll().scrollTo('excluded')).toBe(false);

  // Explicit markers remain eligible
  expect(host.scroll().scrollTo('other')).toBe(true);
  expect(scroll.scroll).toHaveBeenLastCalledWith('other', expect.anything());
});

it('debounces scroll spy, reacts to prefix changes and ignores scrolls before readiness', () => {
  vi.useFakeTimers();
  const { host, container, render, routeFragment, router } = setup(null);
  container.dispatchEvent(new Event('scroll'));
  vi.advanceTimersByTime(1000);
  render();
  expect(router.navigateByUrl).not.toHaveBeenCalled();
  host.source.set([1]);
  host.options.set({ anchorPrefixes: ['item-'], headerOffset: 10, debounceTime: 50 });
  render();
  container.dispatchEvent(new Event('scroll'));
  vi.advanceTimersByTime(49);
  render();
  expect(host.scroll().activeAnchor()).toBeNull();
  vi.advanceTimersByTime(1);
  render();
  expect(host.scroll().activeAnchor()).toBe('item-1');
  host.options.set({ anchorPrefixes: ['absent-'], debounceTime: 0 });
  // Explicit anchors remain eligible; remove them to exercise no nearest target.
  container.querySelectorAll('[data-scroll-anchor]').forEach((el) => el.remove());
  render();
  container.dispatchEvent(new Event('scroll'));
  vi.runOnlyPendingTimers();
  render();
  expect(host.scroll().activeAnchor()).toBe('item-1');
  routeFragment.next('external');
  render();
  expect(host.scroll().activeAnchor()).toBe('external');
});

it('passes bottomOffset from provider defaults and per-region scrollOptions to nearest anchor evaluation', () => {
  vi.useFakeTimers();
  TestBed.overrideComponent(Host, {
    add: {
      providers: [provideMagicScroll({ bottomOffset: 100 })],
    },
  });
  const { host, container, render } = setup(null);
  container.querySelectorAll('[data-scroll-anchor]').forEach((el) => el.remove());
  host.source.set([1]);
  render();

  const item1 = container.querySelector('#item-1') as HTMLElement;
  const item2 = container.querySelector('#item-2') as HTMLElement;
  container.getBoundingClientRect = () => rect(0, 500);
  item1.getBoundingClientRect = () => rect(-100, 300);
  item2.getBoundingClientRect = () => rect(350, 100);

  // With global bottomOffset: 100, container bottomBoundary is 500 - 100 = 400.
  // item2 (bottom 450 > 400) is excluded from full containment, so item1 (reading line) is active.
  container.dispatchEvent(new Event('scroll'));
  vi.advanceTimersByTime(500);
  render();
  expect(host.scroll().activeAnchor()).toBe('item-1');

  // Override locally with bottomOffset: 20 -> bottomBoundary = 500 - 20 = 480.
  // item2 (bottom 450 <= 480) is now fully contained and selected.
  host.options.set({ anchorPrefixes: ['item-'], bottomOffset: 20, debounceTime: 50 });
  render();
  container.dispatchEvent(new Event('scroll'));
  vi.advanceTimersByTime(50);
  render();
  expect(host.scroll().activeAnchor()).toBe('item-2');
});

it('passes activationThreshold from provider defaults and per-region scrollOptions to nearest anchor evaluation', () => {
  vi.useFakeTimers();
  TestBed.overrideComponent(Host, {
    add: {
      providers: [provideMagicScroll({ activationThreshold: 0.5 })],
    },
  });
  const { host, container, render } = setup(null);
  container.querySelectorAll('[data-scroll-anchor]').forEach((el) => el.remove());
  host.source.set([1]);
  render();

  const item1 = container.querySelector('#item-1') as HTMLElement;
  const item2 = container.querySelector('#item-2') as HTMLElement;
  container.getBoundingClientRect = () => rect(0, 600);
  item1.getBoundingClientRect = () => rect(-200, 800);
  item2.getBoundingClientRect = () => rect(350, 1000); // top 350 > 300 (midpoint of [0, 600])

  // With global activationThreshold: 0.5, triggerLine = 0 + 600 * 0.5 = 300.
  // item2 top 350 > 300, so item1 (reading line) is active.
  container.dispatchEvent(new Event('scroll'));
  vi.advanceTimersByTime(500);
  render();
  expect(host.scroll().activeAnchor()).toBe('item-1');

  // Override locally with activationThreshold: 0.7 -> triggerLine = 600 * 0.7 = 420.
  // item2 (top 350 <= 420) crosses the 70% threshold and becomes active.
  host.options.set({ anchorPrefixes: ['item-'], activationThreshold: 0.7, debounceTime: 50 });
  render();
  container.dispatchEvent(new Event('scroll'));
  vi.advanceTimersByTime(50);
  render();
  expect(host.scroll().activeAnchor()).toBe('item-2');
});

it('preserves a non-leading card across window and container reflows and releases it on real scroll', () => {
  vi.useFakeTimers();
  const { host, container, region, render, scroll } = setup(null);
  host.options.set({ anchorPrefixes: ['item-'], headerOffset: 20, debounceTime: 50 });
  host.source.set([1]);
  render();

  const first = region.querySelector<HTMLElement>('#item-1')!;
  const second = region.querySelector<HTMLElement>('#item-2')!;
  let top = 150;
  let width = 100;
  let grouped = false;
  container.getBoundingClientRect = () => ({ ...rect(100, 500), width });
  first.getBoundingClientRect = () => rect(grouped ? top : -200);
  second.getBoundingClientRect = () => ({ ...rect(top), left: 120, right: 220 });
  container.dispatchEvent(new Event('scroll'));

  // Before the old spy debounce elapses, window resize places item 2 behind item 1.
  grouped = true;
  top = 300;
  window.dispatchEvent(new Event('resize'));
  window.dispatchEvent(new Event('resize'));
  expect(scroll.scroll).not.toHaveBeenCalled();
  scroll.scroll.mockImplementation(() => {
    // Simulate the browser clamping the correction before it reaches its intended offset.
    top = 165;
    return true;
  });
  container.dispatchEvent(new Event('scroll'));
  vi.advanceTimersToNextFrame();
  expect(scroll.scroll).toHaveBeenCalledExactlyOnceWith(
    'item-2',
    expect.objectContaining({ topOffset: 20, displacement: 30, behavior: 'instant' }),
  );
  container.dispatchEvent(new Event('scroll'));
  vi.advanceTimersByTime(50);
  render();
  expect(host.scroll().activeAnchor()).toBe('item-2');

  // A container-only resize must preserve the same card, using the achievable displacement.
  const observer = Observer.instances
    .filter((instance) => instance.observe.mock.calls.some(([element]) => element === container))
    .at(-1)!;
  observer.callback();
  vi.advanceTimersToNextFrame();
  expect(scroll.scroll).toHaveBeenCalledTimes(1);
  container.getBoundingClientRect = () => ({ ...rect(100, 400), width });
  observer.callback();
  width = 80;
  top = 320;
  observer.callback();
  vi.advanceTimersToNextFrame();
  expect(scroll.scroll).toHaveBeenLastCalledWith(
    'item-2',
    expect.objectContaining({ displacement: 45 }),
  );
  expect(scroll.scroll).toHaveBeenCalledTimes(2);

  top = 145;
  container.dispatchEvent(new Event('scroll'));
  vi.advanceTimersByTime(50);
  render();
  expect(host.scroll().activeAnchor()).toBe('item-1');
});

it('does not treat a document-scrolling region’s content height as a viewport resize', () => {
  vi.useFakeTimers();
  const { host, container, region, render, scroll } = setup('item-1');
  host.overflow.set('visible');
  container.style.overflowY = 'visible';
  host.source.set([1]);
  render();
  window.dispatchEvent(new Event('resize'));
  vi.advanceTimersToNextFrame();
  render();
  scroll.scroll.mockClear();
  const observer = Observer.instances.find((o) =>
    o.observe.mock.calls.some(([el]) => el === region),
  )!;
  const bounds = region.getBoundingClientRect();
  region.getBoundingClientRect = () => ({ ...bounds, height: bounds.height + 100 });
  observer.callback();
  vi.advanceTimersToNextFrame();
  expect(scroll.scroll).not.toHaveBeenCalled();
});

it('does not preserve later data if there is no active anchor yet', () => {
  const { host, render, scroll } = setup(null);
  host.source.set([]);
  render();
  host.source.set([1]);
  render();
  expect(scroll.scroll).not.toHaveBeenCalled();
});

it('does not duplicate resize correction when data update and smooth navigation overlap it', () => {
  vi.useFakeTimers();
  const { host, container, render, scroll } = setup('item-1');
  host.source.set([1]);
  render();
  scroll.scroll.mockClear();
  window.dispatchEvent(new Event('resize'));
  host.source.set([2]);
  render();
  expect(scroll.scroll).not.toHaveBeenCalled();
  vi.advanceTimersToNextFrame();
  expect(scroll.scroll).toHaveBeenCalledTimes(1);

  host.scroll().scrollTo('item-2', { behavior: 'smooth' });
  host.source.set([3]);
  render();
  expect(scroll.scroll).toHaveBeenCalledTimes(2);
  container.dispatchEvent(new Event('scrollend'));
  vi.advanceTimersToNextFrame();
  expect(scroll.scroll).toHaveBeenCalledTimes(3);
});

it('uses a scrollable host, switches to document scrolling on resize and tears down listeners', () => {
  vi.useFakeTimers();
  const { fixture, host, container, region, render, scroll } = setup();
  host.source.set([1]);
  region.style.overflowY = 'auto';
  render();
  host.scroll().scrollTo('item-1');
  expect(scroll.scroll).toHaveBeenLastCalledWith(
    'item-1',
    expect.objectContaining({ scrollable: region }),
  );
  region.style.overflowY = 'scroll';
  render();
  host.scroll().scrollTo('item-2');
  expect(scroll.scroll).toHaveBeenLastCalledWith(
    'item-2',
    expect.objectContaining({ scrollable: region }),
  );
  window.dispatchEvent(new Event('resize'));
  window.dispatchEvent(new Event('resize'));
  const remove = vi.spyOn(region, 'removeEventListener');
  region.style.overflowY = 'visible';
  host.overflow.set('visible');
  render();
  const add = vi.spyOn(document, 'addEventListener');
  window.dispatchEvent(new Event('resize'));
  vi.advanceTimersToNextFrame();
  expect(remove).toHaveBeenCalledWith('scroll', expect.any(Function));
  expect(add).toHaveBeenCalledWith('scroll', expect.any(Function));
  expect(scroll.scroll).toHaveBeenLastCalledWith(
    'item-2',
    expect.objectContaining({ scrollable: undefined, behavior: 'instant' }),
  );
  host.options.set({ preserveOnResize: false });
  render();
  const calls = scroll.scroll.mock.calls.length;
  window.dispatchEvent(new Event('resize'));
  expect(scroll.scroll).toHaveBeenCalledTimes(calls);
  const removeDocument = vi.spyOn(document, 'removeEventListener');
  document.dispatchEvent(new Event('scroll'));
  fixture.destroy();
  vi.runOnlyPendingTimers();
  expect(removeDocument).toHaveBeenCalledWith('scroll', expect.any(Function));
  container.dispatchEvent(new Event('scroll'));
  expect(scroll.scroll).toHaveBeenCalledTimes(calls);
});

it('remeasures instead of retrying when a preserved card is removed before the resize correction', () => {
  vi.useFakeTimers();
  const { fixture, host, region, render, scroll } = setup('item-1');
  host.options.set({ anchorPrefixes: ['item-'], debounceTime: 50 });
  host.source.set([1]);
  render();
  scroll.scroll.mockClear();

  window.dispatchEvent(new Event('resize'));
  const removed = region.querySelector('#item-1')!;
  removed.remove();
  vi.advanceTimersToNextFrame();
  vi.advanceTimersByTime(50);
  render();
  expect(host.scroll().activeAnchor()).toBe('item-2');
  region.prepend(removed);
  expect(scroll.scroll).not.toHaveBeenCalled();

  window.dispatchEvent(new Event('resize'));
  fixture.destroy();
  vi.runOnlyPendingTimers();
  expect(scroll.scroll).not.toHaveBeenCalled();
});

it('measures a header before initial restore and observes height changes with cleanup', () => {
  vi.useFakeTimers();
  const header = document.createElement('header');
  header.id = 'test-header';
  let height = 64;
  header.getBoundingClientRect = () => rect(0, height);
  document.body.append(header);
  const { fixture, host, render, scroll } = setup();
  host.options.set({ headerSelector: '#test-header', headerOffset: 16 });
  render();
  expect(host.scroll().headerHeight()).toBe(64);
  expect(host.scroll().offset()).toBe(80);
  const headerObserver = () =>
    Observer.instances
      .filter((instance) => instance.observe.mock.calls.some(([element]) => element === header))
      .at(-1)!;
  const observer = headerObserver();
  observer.callback(); // Same size should not scroll.
  height = 100;
  observer.callback(); // Not ready yet should not restore.
  expect(scroll.scroll).not.toHaveBeenCalled();
  host.source.set([1]);
  render();
  expect(scroll.scroll).toHaveBeenLastCalledWith(
    'item-1',
    expect.objectContaining({ topOffset: 116 }),
  );
  height = 120;
  observer.callback();
  vi.advanceTimersToNextFrame();
  expect(scroll.scroll).toHaveBeenLastCalledWith(
    'item-1',
    expect.objectContaining({ topOffset: 136, behavior: 'instant' }),
  );
  host.options.set({ headerSelector: '#test-header', headerOffset: 16, preserveOnResize: false });
  render();
  const disabled = headerObserver();
  const calls = scroll.scroll.mock.calls.length;
  height = 140;
  disabled.callback();
  expect(host.scroll().offset()).toBe(156);
  expect(scroll.scroll).toHaveBeenCalledTimes(calls);
  host.options.set({ headerSelector: '#missing', preserveOnResize: false });
  render();
  expect(host.scroll().headerHeight()).toBe(0);
  fixture.destroy();
  expect(observer.disconnect).toHaveBeenCalledOnce();
  expect(disabled.disconnect).toHaveBeenCalledOnce();
  header.remove();
});

it('can destroy before rendering, including a server document without a window', () => {
  const { fixture } = setup();
  // A second fixture has not registered its render-time listener yet.
  const second = TestBed.createComponent(Host);
  vi.spyOn(document, 'defaultView', 'get').mockReturnValue(null);
  second.destroy();
  fixture.destroy();
});

it('restores already-rendered resolver content once without a scrollSource binding', () => {
  TestBed.overrideComponent(Host, {
    set: {
      template:
        '<div class="container"><div magicScroll><section id="item-1"></section><section id="item-2"></section></div></div>',
    },
  });
  const { render, scroll } = setup('item-2');
  expect(scroll.scroll).toHaveBeenCalledExactlyOnceWith(
    'item-2',
    expect.objectContaining({ behavior: 'instant' }),
  );
  render();
  expect(scroll.scroll).toHaveBeenCalledOnce();
});

it('tracks a signal source directly rather than treating its function as loaded data', () => {
  const { host, render, scroll } = setup();
  const items = signal<unknown>(undefined);
  host.source.set(items);
  render();
  expect(scroll.scroll).not.toHaveBeenCalled();
  items.set([]);
  render();
  expect(scroll.scroll).toHaveBeenCalledOnce();
});

it('uses document scrolling when a body or html overflow style defines the scroll root', () => {
  const { host, region, render, scroll } = setup();
  host.overflow.set('visible');
  region.style.overflowY = 'visible';
  host.source.set([]);
  render();
  for (const root of [document.body, document.documentElement]) {
    const previous = root.style.overflowY;
    root.style.overflowY = 'auto';
    window.dispatchEvent(new Event('resize'));
    host.scroll().scrollTo('item-2');
    expect(scroll.scroll).toHaveBeenLastCalledWith(
      'item-2',
      expect.objectContaining({ scrollable: undefined }),
    );
    root.style.overflowY = previous;
  }
});

it('uses live active section rather than stale URL fragment during data/resize corrections within debounce window', () => {
  vi.useFakeTimers();
  const { host, container, region, render, scroll } = setup('item-1');
  host.options.set({ anchorPrefixes: ['item-'], debounceTime: 500 });
  host.source.set([1]);
  render();
  expect(scroll.scroll).toHaveBeenLastCalledWith('item-1', expect.anything());

  // Simulate scrolling from item-1 to item-2: item-2 is now visible at top
  region.querySelector<HTMLElement>('#item-1')!.getBoundingClientRect = () => rect(-400);
  region.querySelector<HTMLElement>('#item-2')!.getBoundingClientRect = () => rect(110);
  container.dispatchEvent(new Event('scroll'));

  // Only advance 50ms (well within 500ms debounce window). URL fragment is still 'item-1'.
  vi.advanceTimersByTime(50);
  render();

  // Data update triggers preservation
  host.source.set([1, 2]);
  render();

  // Preservation must target live section 'item-2', NOT stale fragment 'item-1'
  expect(scroll.scroll).toHaveBeenLastCalledWith(
    'item-2',
    expect.objectContaining({ behavior: 'instant' }),
  );
});

it('cancels pending initial restoration when user wheel/touch/key intent is detected before data readiness', () => {
  const { host, container, render, scroll } = setup('item-2');
  expect(scroll.scroll).not.toHaveBeenCalled();

  // User scrolls with wheel before scrollSource is ready
  container.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 100 }));

  // Data source arrives
  host.source.set([1, 2]);
  render();

  // Initial restoration should be aborted due to intervening user intent
  expect(scroll.scroll).not.toHaveBeenCalled();
});

it('ignores key events from inputs, textareas, select dropdowns, and contenteditable elements', () => {
  const { host, container, render, scroll } = setup('item-2');
  expect(scroll.scroll).not.toHaveBeenCalled();

  const input = document.createElement('input');
  const textarea = document.createElement('textarea');
  const select = document.createElement('select');
  const editableDiv = document.createElement('div');
  editableDiv.contentEditable = 'true';
  editableDiv.setAttribute('contenteditable', 'true');
  const editableSpan = document.createElement('span');
  editableDiv.appendChild(editableSpan);

  // SVG element inside contenteditable where isContentEditable is undefined/false on SVGElement
  const svgEl = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const pathEl = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  svgEl.appendChild(pathEl);
  editableDiv.appendChild(svgEl);

  container.appendChild(input);
  container.appendChild(textarea);
  container.appendChild(select);
  container.appendChild(editableDiv);

  for (const el of [input, textarea, select, editableDiv, editableSpan, pathEl]) {
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
  }

  // Data source arrives
  host.source.set([1, 2]);
  render();

  // Initial restoration proceeds because all keydowns were on editable elements
  expect(scroll.scroll).toHaveBeenCalledWith('item-2', expect.anything());
});

it('cancels pending initial restoration on touchstart and touchmove gestures', () => {
  const { host, container, render, scroll } = setup('item-2');
  expect(scroll.scroll).not.toHaveBeenCalled();

  container.dispatchEvent(new Event('touchstart', { bubbles: true }));

  host.source.set([1, 2]);
  render();

  expect(scroll.scroll).not.toHaveBeenCalled();
});

it('cancels pending initial restoration on touchmove gesture', () => {
  const { host, container, render, scroll } = setup('item-2');
  expect(scroll.scroll).not.toHaveBeenCalled();

  container.dispatchEvent(new Event('touchmove', { bubbles: true }));

  host.source.set([1, 2]);
  render();

  expect(scroll.scroll).not.toHaveBeenCalled();
});

it('ignores non-keyboard events and non-scroll keys during keyboard intent interception', () => {
  const { host, container, render, scroll } = setup('item-2');
  expect(scroll.scroll).not.toHaveBeenCalled();

  // Dispatch non-KeyboardEvent
  container.dispatchEvent(new CustomEvent('keydown', { bubbles: true }));
  // Dispatch non-scroll keys
  container.dispatchEvent(new KeyboardEvent('keydown', { key: 'KeyA', bubbles: true }));
  container.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  container.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));

  host.source.set([1, 2]);
  render();

  // Initial restoration still proceeds
  expect(scroll.scroll).toHaveBeenCalledWith('item-2', expect.anything());
});

it('cancels initial restoration when scroll keys target document.body', () => {
  const { host, render, scroll } = setup('item-2');
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));

  host.source.set([1, 2]);
  render();

  expect(scroll.scroll).not.toHaveBeenCalled();
});

it('cancels initial restoration when scroll keys target document.documentElement', () => {
  const { host, render, scroll } = setup('item-2');
  document.documentElement.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }),
  );

  host.source.set([1, 2]);
  render();

  expect(scroll.scroll).not.toHaveBeenCalled();
});

it('cancels initial restoration when scroll keys target window or host elements', () => {
  const { host, region, render, scroll } = setup('item-2');
  const child = region.querySelector('#item-1')!;
  child.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageDown', bubbles: true }));

  host.source.set([1, 2]);
  render();

  expect(scroll.scroll).not.toHaveBeenCalled();
});

it('cancels initial restoration when keyboard event has a null target', () => {
  const { host, container, render, scroll } = setup('item-2');
  const event = new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true });
  Object.defineProperty(event, 'target', { value: null });
  container.dispatchEvent(event);

  host.source.set([1, 2]);
  render();

  expect(scroll.scroll).not.toHaveBeenCalled();
});

it('cancels initial restoration when keyboard event occurs in document scroll context', () => {
  const { host, region, render, scroll } = setup('item-2');
  host.overflow.set('visible');
  region.style.overflowY = 'visible';
  render();

  const externalDiv = document.createElement('div');
  document.body.appendChild(externalDiv);
  try {
    externalDiv.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));

    host.source.set([1, 2]);
    render();

    expect(scroll.scroll).not.toHaveBeenCalled();
  } finally {
    externalDiv.remove();
  }
});

it('does not cancel initial restoration when scroll keys originate from unrelated external DOM elements', () => {
  const { host, render, scroll } = setup('item-2');

  const externalContainer = document.createElement('div');
  const externalButton = document.createElement('button');
  externalContainer.appendChild(externalButton);
  document.body.appendChild(externalContainer);

  try {
    // Dispatch scroll keydown from external element without bubbling to body
    externalButton.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: false }),
    );

    host.source.set([1, 2]);
    render();

    // Initial restoration still proceeds
    expect(scroll.scroll).toHaveBeenCalledWith('item-2', expect.anything());
  } finally {
    externalContainer.remove();
  }
});

it('ignores scroll events before initialization and handles undefined nearest anchor gracefully', () => {
  vi.useFakeTimers();
  const { host, container, region, render, scroll } = setup('item-1');

  // Scroll event before initialization (source is still undefined)
  container.dispatchEvent(new Event('scroll'));
  render();
  expect(scroll.scroll).not.toHaveBeenCalled();

  // Now initialize
  host.source.set([1, 2]);
  render();
  expect(scroll.scroll).toHaveBeenCalledWith('item-1', expect.anything());

  // Make calculateNearestAnchor return undefined by putting all anchors out of view
  for (const el of region.querySelectorAll<HTMLElement>('[id]')) {
    el.getBoundingClientRect = () => rect(-9999);
  }

  // Scroll event with undefined nearest anchor
  container.dispatchEvent(new Event('scroll'));
  vi.advanceTimersByTime(500);
  render();

  // No errors thrown, preservation with live anchor remains unaffected
  expect(scroll.scroll).toHaveBeenCalled();
});

it('allows explicit scrollTo after user cancellation without inhibition', () => {
  const { host, container, render, scroll } = setup('item-2');
  container.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 100 }));

  host.source.set([1, 2]);
  render();
  expect(scroll.scroll).not.toHaveBeenCalled();

  // Explicit user scrollTo must still work smoothly
  expect(host.scroll().scrollTo('item-1')).toBe(true);
  expect(scroll.scroll).toHaveBeenLastCalledWith('item-1', expect.anything());
});

it('sets liveAnchor to null on user interruption when no nearest anchor is found during initialization', () => {
  const { host, container, region, render, scroll } = setup('item-2');
  for (const el of region.querySelectorAll<HTMLElement>('[id], [data-scroll-anchor]')) {
    el.removeAttribute('id');
    el.removeAttribute('data-scroll-anchor');
  }
  container.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 100 }));

  host.source.set([1, 2]);
  render();

  expect(scroll.scroll).not.toHaveBeenCalled();
});

describe('subsequent router fragment navigation', () => {
  it('automatically scrolls to target anchor on subsequent external router navigation with restoration behavior', () => {
    const { host, render, scroll, routeFragment } = setup('item-1');
    host.source.set([1, 2]);
    render();
    expect(scroll.scroll).toHaveBeenCalledExactlyOnceWith(
      'item-1',
      expect.objectContaining({ behavior: 'instant' }),
    );

    // Subsequent external router navigation
    routeFragment.next('item-2');
    render();

    expect(scroll.scroll).toHaveBeenCalledTimes(2);
    expect(scroll.scroll).toHaveBeenLastCalledWith(
      'item-2',
      expect.objectContaining({ behavior: 'instant' }),
    );
  });

  it('uses configured behavior.restoration for subsequent router navigations', () => {
    const { host, render, scroll, routeFragment } = setup('item-1');
    host.options.set({ anchorPrefixes: ['item-'], behavior: { restoration: 'smooth' } });
    host.source.set([1, 2]);
    render();
    expect(scroll.scroll).toHaveBeenCalledWith(
      'item-1',
      expect.objectContaining({ behavior: 'smooth' }),
    );

    routeFragment.next('item-2');
    render();

    expect(scroll.scroll).toHaveBeenLastCalledWith(
      'item-2',
      expect.objectContaining({ behavior: 'smooth' }),
    );
  });

  it('queues navigation when scrollSource is loading and executes once data is ready', () => {
    const { host, render, scroll, routeFragment } = setup('item-1');
    // Initially loaded with item-1
    host.source.set([1]);
    render();
    expect(scroll.scroll).toHaveBeenCalledTimes(1);

    // Source becomes loading
    const loading = signal(true);
    const data = signal<unknown[] | undefined>(undefined);
    host.source.set({ data, isLoading: loading });
    render();

    // Subsequent external router navigation occurs while loading
    routeFragment.next('item-2');
    render();

    // Should not scroll immediately since data is not ready
    expect(scroll.scroll).toHaveBeenCalledTimes(1);

    // Data finishes loading
    data.set([1, 2]);
    loading.set(false);
    render();

    // Now it should scroll to item-2
    expect(scroll.scroll).toHaveBeenCalledTimes(2);
    expect(scroll.scroll).toHaveBeenLastCalledWith(
      'item-2',
      expect.objectContaining({ behavior: 'instant' }),
    );
  });

  it('queues navigation when target DOM element is not yet rendered and executes once rendered', () => {
    const { fixture, host, render, scroll, routeFragment } = setup('item-1');
    host.source.set([1]);
    render();
    expect(scroll.scroll).toHaveBeenCalledTimes(1);

    // External navigation to a dynamic anchor not yet in DOM
    routeFragment.next('item-dynamic');
    render();

    // Not yet in DOM -> not scrolled
    expect(scroll.scroll).toHaveBeenCalledTimes(1);

    // Dynamic section is rendered into DOM and source updates
    const section = document.createElement('section');
    section.id = 'item-dynamic';
    fixture.nativeElement.querySelector('[magicScroll]').append(section);
    host.source.set([1, 2]);
    render();

    expect(scroll.scroll).toHaveBeenCalledTimes(2);
    expect(scroll.scroll).toHaveBeenLastCalledWith(
      'item-dynamic',
      expect.objectContaining({ behavior: 'instant' }),
    );
  });

  it('cancels older pending destination when a newer navigation arrives before readiness', () => {
    const { host, render, scroll, routeFragment } = setup('item-1');
    const loading = signal(true);
    const data = signal<unknown[] | undefined>(undefined);
    host.source.set({ data, isLoading: loading });
    render();

    // Initial item-1 pending
    expect(scroll.scroll).not.toHaveBeenCalled();

    // Navigate rapidly to item-2 before ready
    routeFragment.next('item-2');
    render();
    expect(scroll.scroll).not.toHaveBeenCalled();

    // Data becomes ready
    data.set([1, 2]);
    loading.set(false);
    render();

    // Only item-2 should be executed, not item-1
    expect(scroll.scroll).toHaveBeenCalledTimes(1);
    expect(scroll.scroll).toHaveBeenLastCalledWith(
      'item-2',
      expect.objectContaining({ behavior: 'instant' }),
    );
  });

  it('cancels pending destination when user manual interaction occurs before data readiness', () => {
    const { host, container, render, scroll, routeFragment } = setup('item-1');
    const loading = signal(true);
    const data = signal<unknown[] | undefined>(undefined);
    host.source.set({ data, isLoading: loading });
    render();

    // Navigation occurs while loading
    routeFragment.next('item-2');
    render();
    expect(scroll.scroll).not.toHaveBeenCalled();

    // User scrolls manually with mouse wheel
    container.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 100 }));

    // Data finishes loading
    data.set([1, 2]);
    loading.set(false);
    render();

    // Restoration must NOT execute because user interacted
    expect(scroll.scroll).not.toHaveBeenCalled();
  });

  it('cancels pending destination on keyboard scroll navigation before data readiness', () => {
    const { host, container, render, scroll, routeFragment } = setup('item-1');
    const loading = signal(true);
    const data = signal<unknown[] | undefined>(undefined);
    host.source.set({ data, isLoading: loading });
    render();

    routeFragment.next('item-2');
    render();
    expect(scroll.scroll).not.toHaveBeenCalled();

    // User presses ArrowDown key
    container.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));

    // Data finishes loading
    data.set([1, 2]);
    loading.set(false);
    render();

    // Restoration must NOT execute
    expect(scroll.scroll).not.toHaveBeenCalled();
  });

  it('does not scroll on query-only navigation when fragment is unchanged or absent', () => {
    const { host, render, scroll, routeFragment } = setup('item-1');
    host.source.set([1, 2]);
    render();
    expect(scroll.scroll).toHaveBeenCalledTimes(1);

    // Emitting same fragment (e.g. from query param update)
    routeFragment.next('item-1');
    render();
    expect(scroll.scroll).toHaveBeenCalledTimes(1);

    // Emitting null fragment
    routeFragment.next(null);
    render();
    expect(scroll.scroll).toHaveBeenCalledTimes(1);
  });

  it('does not trigger scrolling on internal scroll-spy fragment updates', () => {
    vi.useFakeTimers();
    const { host, container, render, scroll } = setup('item-1');
    host.source.set([1, 2]);
    render();
    expect(scroll.scroll).toHaveBeenCalledTimes(1);

    // User scrolls to item-2 (internal scroll event)
    container.dispatchEvent(new Event('scroll'));
    vi.advanceTimersByTime(500);
    render();

    // Internal scroll-spy updates URL fragment, but must NOT trigger an automated scroll action
    expect(scroll.scroll).toHaveBeenCalledTimes(1);
  });

  it('does not scroll or throw when external navigation target is missing or in another region', () => {
    const { host, render, scroll, routeFragment } = setup('item-1');
    host.source.set([1, 2]);
    render();
    expect(scroll.scroll).toHaveBeenCalledTimes(1);

    // External navigation to non-existent target
    routeFragment.next('non-existent');
    render();
    expect(scroll.scroll).toHaveBeenCalledTimes(1);

    // External target in separate element outside magicScroll region
    const outsideEl = document.createElement('div');
    outsideEl.id = 'item-outside';
    document.body.appendChild(outsideEl);
    try {
      routeFragment.next('item-outside');
      render();
      expect(scroll.scroll).toHaveBeenCalledTimes(1);
    } finally {
      outsideEl.remove();
    }
  });

  it('cleans up pending router navigation on directive teardown', () => {
    const { fixture, host, render, scroll, routeFragment } = setup('item-1');
    const loading = signal(true);
    const data = signal<unknown[] | undefined>(undefined);
    host.source.set({ data, isLoading: loading });
    render();

    routeFragment.next('item-2');
    render();
    expect(scroll.scroll).not.toHaveBeenCalled();

    // Destroy fixture
    fixture.destroy();

    // Finish loading after destroy
    data.set([1, 2]);
    loading.set(false);

    expect(scroll.scroll).not.toHaveBeenCalled();
  });

  it('origin tagging ensures sibling magicScroll regions do not misinterpret internal scroll-spy events as external navigations', () => {
    @Component({
      imports: [MagicScrollDirective],
      template: `
        <div class="container-a">
          <div class="region-a" magicScroll [scrollSource]="sourceA()">
            <section id="a-1"></section>
            <section id="a-2"></section>
          </div>
        </div>
        <div class="container-b">
          <div class="region-b" magicScroll [scrollSource]="sourceB()">
            <section id="b-1"></section>
            <section id="b-2"></section>
          </div>
        </div>
      `,
    })
    class SiblingHost {
      readonly sourceA = signal<unknown[]>([1, 2]);
      readonly sourceB = signal<unknown[]>([1, 2]);
    }

    vi.useFakeTimers();
    const routeFragment = new BehaviorSubject<string | null>('a-1');
    const scroll = { scroll: vi.fn(() => true) };
    const serializer = new DefaultUrlSerializer();
    let currentNav: { extras?: { state?: unknown; info?: unknown }; trigger?: string } | null =
      null;
    const router = {
      url: '/test?query=1',
      currentNavigation: () => currentNav,
      events: new Subject<RouterEvent>(),
      parseUrl: (url: string) => serializer.parse(url),
      serializeUrl: (tree: UrlTree) => serializer.serialize(tree),
      createUrlTree: vi.fn(),
      navigateByUrl: vi.fn((_tree: unknown, extras?: { state?: unknown; info?: unknown }) => {
        currentNav = { extras, trigger: 'imperative' };
        return Promise.resolve(true);
      }),
      getCurrentNavigation: () => currentNav,
      get lastSuccessfulNavigation() {
        return currentNav;
      },
    };

    TestBed.configureTestingModule({
      imports: [SiblingHost],
      providers: [
        { provide: ScrollService, useValue: scroll },
        {
          provide: ActivatedRoute,
          useValue: { fragment: routeFragment, snapshot: { fragment: 'a-1' } },
        },
        { provide: Router, useValue: router },
      ],
    });

    const fixture = TestBed.createComponent(SiblingHost);
    fixture.detectChanges();
    const containerA = fixture.nativeElement.querySelector('.region-a') as HTMLElement;
    const containerB = fixture.nativeElement.querySelector('.region-b') as HTMLElement;
    containerA.querySelector<HTMLElement>('#a-1')!.getBoundingClientRect = () => rect(100);
    containerA.querySelector<HTMLElement>('#a-2')!.getBoundingClientRect = () => rect(200);
    containerB.querySelector<HTMLElement>('#b-1')!.getBoundingClientRect = () => rect(100);
    containerB.querySelector<HTMLElement>('#b-2')!.getBoundingClientRect = () => rect(200);

    const render = () => {
      fixture.detectChanges();
      TestBed.tick();
    };

    render();
    // Initial restoration for 'a-1' in Region A
    expect(scroll.scroll).toHaveBeenCalledWith('a-1', expect.anything());
    const initialCallCount = scroll.scroll.mock.calls.length;

    // Region A scrolls internally to a-2
    containerA.dispatchEvent(new Event('scroll'));
    vi.advanceTimersByTime(500);
    render();

    // Sibling Region B must NOT scroll or misinterpret Region A's scroll-spy update
    expect(scroll.scroll).toHaveBeenCalledTimes(initialCallCount);

    // External navigation occurs to 'b-2' without internal scroll-spy marker
    currentNav = { extras: {}, trigger: 'imperative' };
    routeFragment.next('b-2');
    render();

    // Region B restores scroll for external navigation to 'b-2'
    expect(scroll.scroll).toHaveBeenLastCalledWith(
      'b-2',
      expect.objectContaining({ behavior: 'instant' }),
    );
  });

  it('restores scroll on browser history popstate navigation even when state is present', () => {
    const { host, render, scroll, routeFragment, router } = setup('item-1');
    host.source.set([1, 2]);
    render();
    expect(scroll.scroll).toHaveBeenCalledTimes(1);

    // Browser back button triggers popstate navigation with state
    router.setNavigation({ state: { __ngx_magic_scroll_origin: 'scroll-spy' } }, 'popstate');
    routeFragment.next('item-2');
    render();

    // Must be treated as external and restore scroll because trigger is popstate
    expect(scroll.scroll).toHaveBeenLastCalledWith(
      'item-2',
      expect.objectContaining({ behavior: 'instant' }),
    );
  });

  it('correctly reads signal-based lastSuccessfulNavigation and recognizes internal origin', () => {
    const routeFragment = new BehaviorSubject<string | null>('item-1');
    const scroll = { scroll: vi.fn(() => true) };
    const navSignal = signal<{
      extras: typeof publicationExtras;
      trigger: string;
    } | null>({
      extras: publicationExtras,
      trigger: 'imperative',
    });
    const router = {
      createUrlTree: vi.fn(),
      navigateByUrl: vi.fn(async () => true),
      getCurrentNavigation: vi.fn(() => null),
      currentNavigation: () => null,
      events: new Subject<RouterEvent>(),
      lastSuccessfulNavigation: navSignal,
    };

    TestBed.configureTestingModule({
      imports: [Host],
      providers: [
        { provide: ScrollService, useValue: scroll },
        {
          provide: ActivatedRoute,
          useValue: { fragment: routeFragment, snapshot: { fragment: 'item-1' } },
        },
        { provide: Router, useValue: router },
      ],
    });

    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const host = fixture.componentInstance;
    host.source.set([1, 2]);
    fixture.detectChanges();
    TestBed.tick();

    expect(scroll.scroll).toHaveBeenCalledTimes(1);

    // Internal scroll-spy navigation reflected via lastSuccessfulNavigation signal
    routeFragment.next('item-2');
    fixture.detectChanges();
    TestBed.tick();

    // Must not trigger external restoration
    expect(scroll.scroll).toHaveBeenCalledTimes(1);
  });

  describe('bounded post-render retry for delayed DOM destinations', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('retries pending destination when target DOM element is rendered after scroll source becomes ready (initial load)', async () => {
      const { fixture, host, render, scroll } = setup('item-3');
      host.source.set([1, 2, 3]);
      render();

      // Initially, target #item-3 is not yet present in DOM, so scroll is not called
      expect(scroll.scroll).not.toHaveBeenCalled();

      // Target element is rendered in a subsequent render cycle
      const section = document.createElement('section');
      section.id = 'item-3';
      fixture.nativeElement.querySelector('[magicScroll]').append(section);
      await Promise.resolve();
      render();

      // Pending destination is retried and successfully executed
      expect(scroll.scroll).toHaveBeenCalledExactlyOnceWith(
        'item-3',
        expect.objectContaining({ behavior: 'instant' }),
      );
    });

    it('retries pending destination when external route fragment navigation occurs before target DOM element renders', async () => {
      const { fixture, host, render, scroll, routeFragment } = setup('item-1');
      host.source.set([1, 2]);
      render();

      expect(scroll.scroll).toHaveBeenCalledExactlyOnceWith('item-1', expect.anything());

      // Subsequent external navigation to item-3
      routeFragment.next('item-3');
      render();

      // #item-3 is not yet rendered
      expect(scroll.scroll).toHaveBeenCalledTimes(1);

      // #item-3 is inserted into DOM
      const section = document.createElement('section');
      section.id = 'item-3';
      fixture.nativeElement.querySelector('[magicScroll]').append(section);
      await Promise.resolve();
      render();

      // Retries and executes external navigation
      expect(scroll.scroll).toHaveBeenCalledTimes(2);
      expect(scroll.scroll).toHaveBeenLastCalledWith(
        'item-3',
        expect.objectContaining({ behavior: 'instant' }),
      );
    });

    it('cancels pending destination retry when user scrolls via wheel gesture', () => {
      const { fixture, host, container, render, scroll } = setup('item-deferred');
      host.source.set([1, 2]);
      render();

      expect(scroll.scroll).not.toHaveBeenCalled();

      // User interacts with container via wheel
      container.dispatchEvent(new Event('wheel'));

      // Target element is rendered afterwards
      const section = document.createElement('section');
      section.id = 'item-deferred';
      fixture.nativeElement.querySelector('[magicScroll]').append(section);
      render();

      // Pending destination was canceled, so scroll should not be executed
      expect(scroll.scroll).not.toHaveBeenCalled();
    });

    it('cancels pending destination retry when user scrolls via touch gesture', () => {
      const { fixture, host, container, render, scroll } = setup('item-touch-deferred');
      host.source.set([1, 2]);
      render();

      expect(scroll.scroll).not.toHaveBeenCalled();

      // User interacts via touchstart
      container.dispatchEvent(new Event('touchstart'));

      // Target is rendered afterwards
      const section = document.createElement('section');
      section.id = 'item-touch-deferred';
      fixture.nativeElement.querySelector('[magicScroll]').append(section);
      render();

      expect(scroll.scroll).not.toHaveBeenCalled();
    });

    it('cancels pending destination retry when user navigates via keyboard in scroll context', () => {
      const { fixture, host, container, render, scroll } = setup('item-key-deferred');
      host.source.set([1, 2]);
      render();

      expect(scroll.scroll).not.toHaveBeenCalled();

      // User presses ArrowDown on container
      container.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));

      // Target is rendered afterwards
      const section = document.createElement('section');
      section.id = 'item-key-deferred';
      fixture.nativeElement.querySelector('[magicScroll]').append(section);
      render();

      expect(scroll.scroll).not.toHaveBeenCalled();
    });

    it('supersedes existing pending destination when a new external navigation arrives', () => {
      const { fixture, host, render, scroll, routeFragment } = setup('item-first');
      host.source.set([1, 2]);
      render();

      expect(scroll.scroll).not.toHaveBeenCalled();

      // New external navigation supersedes item-first with item-2 (which exists in DOM)
      routeFragment.next('item-2');
      render();

      expect(scroll.scroll).toHaveBeenCalledExactlyOnceWith(
        'item-2',
        expect.objectContaining({ behavior: 'instant' }),
      );

      // Rendering item-first now should not trigger scroll to item-first
      const section = document.createElement('section');
      section.id = 'item-first';
      fixture.nativeElement.querySelector('[magicScroll]').append(section);
      render();

      expect(scroll.scroll).toHaveBeenCalledTimes(1);
    });

    it('supersedes pending destination when explicit scrollTo is executed', () => {
      const { fixture, host, render, scroll } = setup('item-deferred');
      host.source.set([1, 2]);
      render();

      expect(scroll.scroll).not.toHaveBeenCalled();

      // Explicit scrollTo to item-2
      expect(host.scroll().scrollTo('item-2')).toBe(true);
      expect(scroll.scroll).toHaveBeenCalledTimes(1);

      // Item deferred renders later
      const section = document.createElement('section');
      section.id = 'item-deferred';
      fixture.nativeElement.querySelector('[magicScroll]').append(section);
      render();

      // Must not trigger deferred scroll
      expect(scroll.scroll).toHaveBeenCalledTimes(1);
    });

    it('stops retrying non-existent target anchor gracefully after timeout window', () => {
      const { host, render, scroll } = setup('item-non-existent');
      host.source.set([1, 2]);
      render();

      expect(scroll.scroll).not.toHaveBeenCalled();

      // Advance time beyond retry timeout
      vi.advanceTimersByTime(2000);
      render();

      expect(scroll.scroll).not.toHaveBeenCalled();
    });

    it('schedules retry when data updates while a destination is pending and not yet rendered in DOM', async () => {
      const { fixture, host, render, scroll, routeFragment } = setup('item-1');
      host.source.set([1]);
      render();

      expect(scroll.scroll).toHaveBeenCalledExactlyOnceWith('item-1', expect.anything());

      // Navigate to a new fragment that does not exist in DOM yet
      routeFragment.next('item-deferred-data');
      render();

      // Data updates while destination is still pending
      host.source.set([1, 2]);
      render();

      expect(scroll.scroll).toHaveBeenCalledTimes(1);

      // Element is rendered
      const section = document.createElement('section');
      section.id = 'item-deferred-data';
      fixture.nativeElement.querySelector('[magicScroll]').append(section);
      await Promise.resolve();
      render();

      expect(scroll.scroll).toHaveBeenCalledTimes(2);
      expect(scroll.scroll).toHaveBeenLastCalledWith(
        'item-deferred-data',
        expect.objectContaining({ behavior: 'instant' }),
      );
    });

    it('cleans up observer if mutation callback executes after user interruption', async () => {
      const { fixture, host, container, render, scroll } = setup('item-interrupted-before-flush');
      host.source.set([1]);
      render();

      expect(scroll.scroll).not.toHaveBeenCalled();

      // DOM mutation occurs
      const section = document.createElement('section');
      section.id = 'unrelated';
      fixture.nativeElement.querySelector('[magicScroll]').append(section);

      // User interacts before mutation observer microtask finishes
      container.dispatchEvent(new Event('wheel'));

      await Promise.resolve();
      render();

      expect(scroll.scroll).not.toHaveBeenCalled();
    });

    it('does not execute pending destination during mutation if scroll source is not ready', async () => {
      const { fixture, host, render, scroll } = setup('item-not-ready-yet');
      host.source.set([1]);
      render();

      expect(scroll.scroll).not.toHaveBeenCalled();

      // Source becomes not ready (e.g., refetching)
      host.source.set(undefined);
      render();

      // DOM mutation occurs while source is not ready
      const section = document.createElement('section');
      section.id = 'item-not-ready-yet';
      fixture.nativeElement.querySelector('[magicScroll]').append(section);
      await Promise.resolve();
      render();

      expect(scroll.scroll).not.toHaveBeenCalled();

      // Source becomes ready again
      host.source.set([1, 2]);
      await Promise.resolve();
      render();

      expect(scroll.scroll).toHaveBeenCalledExactlyOnceWith(
        'item-not-ready-yet',
        expect.objectContaining({ behavior: 'instant' }),
      );
    });

    it('cancels pending initial destination retry on user interruption and does not trigger retry on subsequent data changes', () => {
      const { container, host, render, scroll } = setup('item-not-ready');
      host.source.set([1]);
      render();

      expect(scroll.scroll).not.toHaveBeenCalled();

      // User interrupts while destination is still pending
      container.dispatchEvent(new Event('wheel'));

      // Subsequent data change arrives with restoreOnDataChange: false
      host.options.set({ restoreOnDataChange: false });
      host.source.set([1, 2]);
      render();

      // Canceled initial destination should not have been executed
      expect(scroll.scroll).not.toHaveBeenCalled();
    });

    it('cleans up retry observer and timers when directive is destroyed', () => {
      const { fixture, host, render, scroll } = setup('item-destroy-test');
      host.source.set([1, 2]);
      render();

      fixture.destroy();

      const section = document.createElement('section');
      section.id = 'item-destroy-test';
      expect(() => {
        fixture.nativeElement.querySelector?.('[magicScroll]')?.append(section);
        vi.advanceTimersByTime(1000);
      }).not.toThrow();

      expect(scroll.scroll).not.toHaveBeenCalled();
    });
  });

  describe('Section-Relative Position Preservation (Issue #5 / Proposal 3b)', () => {
    it('captures anchor-relative displacement on scroll and restores exact displacement on data updates', () => {
      const { container, region, host, render, scroll } = setup('item-1');
      host.source.set([1]);
      render();

      expect(scroll.scroll).toHaveBeenCalledExactlyOnceWith(
        'item-1',
        expect.objectContaining({ behavior: 'instant', displacement: 0 }),
      );

      // item-1 is a tall card spanning past viewport; place all other anchors offscreen
      region.querySelectorAll<HTMLElement>('[id]').forEach((el) => {
        el.getBoundingClientRect = () => (el.id === 'item-1' ? rect(-250, 1000) : rect(2000, 2500));
      });

      // Simulate user scrolling 350px deep into item-1
      // container top = 100, offset = 0, topBoundary = 100.
      // item-1 top = -250 => displacement = -250 - 100 = -350.
      container.dispatchEvent(new Event('scroll'));

      // New data items prepended
      host.source.set([1, 2, 3]);
      render();

      // Data reflow should preserve the -350px displacement without a visibility opt-out
      expect(scroll.scroll).toHaveBeenLastCalledWith(
        'item-1',
        expect.objectContaining({
          behavior: 'instant',
          displacement: -350,
        }),
      );
      expect(scroll.scroll).toHaveBeenLastCalledWith(
        'item-1',
        expect.not.objectContaining({
          ignoreWhenInView: 'top',
        }),
      );
    });

    it('does not skip preservation when anchor top remains visible', () => {
      const { container, region, host, render, scroll } = setup('item-1');
      host.source.set([1]);
      render();

      // Heading is visible below the activation boundary (e.g. displacement = 50px)
      region.querySelectorAll<HTMLElement>('[id]').forEach((el) => {
        el.getBoundingClientRect = () => (el.id === 'item-1' ? rect(150, 600) : rect(2000, 2500));
      });
      container.dispatchEvent(new Event('scroll'));

      // Small prepend occurs, triggering data-change preservation
      host.source.set([1, 2]);
      render();

      // Must execute preservation without visibility opt-out
      expect(scroll.scroll).toHaveBeenLastCalledWith(
        'item-1',
        expect.objectContaining({
          behavior: 'instant',
          displacement: 50,
        }),
      );
      expect(scroll.scroll).toHaveBeenLastCalledWith(
        'item-1',
        expect.not.objectContaining({
          ignoreWhenInView: 'top',
        }),
      );
    });

    it('resets savedDisplacement to 0 on explicit scrollTo and external router navigation', () => {
      const { container, region, host, render, scroll, routeFragment, router } = setup('item-1');
      host.source.set([1]);
      render();

      // Position item-1 active, others offscreen
      region.querySelectorAll<HTMLElement>('[id]').forEach((el) => {
        el.getBoundingClientRect = () => (el.id === 'item-1' ? rect(-200, 800) : rect(2000, 2500));
      });
      container.dispatchEvent(new Event('scroll'));

      // Explicit navigation to item-2 enforces displacement 0 even if callers attempt overrides
      (host.scroll().scrollTo as (anchor: string, opts: unknown) => boolean)('item-2', {
        displacement: -123,
        behavior: 'smooth',
      });
      expect(scroll.scroll).toHaveBeenLastCalledWith(
        'item-2',
        expect.objectContaining({ behavior: 'smooth', displacement: 0 }),
      );

      // Subsequent external router fragment navigation to item-1 also resets displacement
      router.setNavigation(undefined, 'imperative');
      routeFragment.next('other');
      render();
      expect(scroll.scroll).toHaveBeenLastCalledWith(
        'other',
        expect.objectContaining({ displacement: 0 }),
      );
    });

    it('covers document-level scrolling displacement, missing anchors, and null liveAnchor preservation', () => {
      const { region, host, render, scroll } = setup(null);
      host.source.set([]);
      host.overflow.set('visible');
      render();

      // Trigger resize when liveAnchor is null (line 535: if (!anchor) return)
      host.options.set({ anchorPrefixes: ['item-'], preserveOnResize: true });
      window.dispatchEvent(new Event('resize'));
      render();

      // Document-level scrolling: container is document
      const item1 = region.querySelector<HTMLElement>('#item-1')!;
      item1.getBoundingClientRect = () => rect(200, 800);
      region.querySelectorAll<HTMLElement>('[id]').forEach((el) => {
        el.getBoundingClientRect = () => (el.id === 'item-1' ? rect(200, 800) : rect(2000, 2500));
      });

      document.dispatchEvent(new Event('scroll'));

      // Data change preserves document displacement
      host.source.set([1]);
      render();

      expect(scroll.scroll).toHaveBeenCalledWith(
        'item-1',
        expect.objectContaining({
          displacement: 200,
        }),
      );

      // Trigger scroll when nearest returns an unlisted ghost anchor (line 551: if (!anchorEl) return)
      vi.spyOn(NearestAnchorProvider.prototype, 'getNearestAnchor').mockReturnValueOnce(
        'ghost-anchor',
      );
      document.dispatchEvent(new Event('scroll'));
    });
  });

  describe('accessible focus transfer ({ focus: true })', () => {
    it('transfers focus directly to naturally focusable elements and elements with explicit tabindex', () => {
      const { region, host, render } = setup(null);
      host.source.set([]);
      render();

      const button = document.createElement('button');
      button.id = 'item-button';
      button.textContent = 'Action';

      const link = document.createElement('a');
      link.id = 'item-link';
      link.href = '#target';

      const input = document.createElement('input');
      input.id = 'item-input';

      const select = document.createElement('select');
      select.id = 'item-select';

      const textarea = document.createElement('textarea');
      textarea.id = 'item-textarea';

      const iframe = document.createElement('iframe');
      iframe.id = 'item-iframe';

      const tabindexedZero = document.createElement('div');
      tabindexedZero.id = 'item-tabindex-0';
      tabindexedZero.setAttribute('tabindex', '0');

      const tabindexedNeg = document.createElement('div');
      tabindexedNeg.id = 'item-tabindex-neg';
      tabindexedNeg.setAttribute('tabindex', '-1');

      region.append(button, link, input, select, textarea, iframe, tabindexedZero, tabindexedNeg);

      const elements = [
        { el: button, name: 'button' },
        { el: link, name: 'link' },
        { el: input, name: 'input' },
        { el: select, name: 'select' },
        { el: textarea, name: 'textarea' },
        { el: iframe, name: 'iframe' },
        { el: tabindexedZero, name: 'tabindexedZero' },
        { el: tabindexedNeg, name: 'tabindexedNeg' },
      ];

      for (const { el, name } of elements) {
        const focusSpy = vi.spyOn(el, 'focus');
        expect(host.scroll().scrollTo(el.id, { focus: true, behavior: 'instant' })).toBe(true);
        expect(focusSpy).toHaveBeenCalledWith({ preventScroll: true });
        expect(document.activeElement).toBe(el);
        if (el === tabindexedZero) {
          expect(el.getAttribute('tabindex')).toBe('0');
        } else if (el === tabindexedNeg) {
          expect(el.getAttribute('tabindex')).toBe('-1');
        } else {
          expect(el.hasAttribute('tabindex'), `Element ${name} should not have tabindex`).toBe(
            false,
          );
        }
      }
    });

    it('assigns temporary tabindex="-1" to non-focusable targets and removes it cleanly on blur', () => {
      const { region, host, render } = setup(null);
      host.source.set([]);
      render();

      const section = region.querySelector<HTMLElement>('#item-1')!;
      const div = document.createElement('div');
      div.id = 'item-div';

      const article = document.createElement('article');
      article.id = 'item-article';

      const heading = document.createElement('h2');
      heading.id = 'item-heading';

      const paragraph = document.createElement('p');
      paragraph.id = 'item-paragraph';

      const anchorNoHref = document.createElement('a');
      anchorNoHref.id = 'item-no-href';

      region.append(div, article, heading, paragraph, anchorNoHref);

      const nonFocusables = [section, div, article, heading, paragraph, anchorNoHref];

      for (const el of nonFocusables) {
        expect(el.hasAttribute('tabindex')).toBe(false);
        expect(host.scroll().scrollTo(el.id, { focus: true, behavior: 'instant' })).toBe(true);
        expect(el.getAttribute('tabindex')).toBe('-1');
        expect(document.activeElement).toBe(el);

        el.dispatchEvent(new Event('blur'));
        expect(el.hasAttribute('tabindex')).toBe(false);
      }
    });

    it('preserves consumer tabindex changes and cleans up when focus cannot be acquired', () => {
      const { region, host, render } = setup(null);
      host.source.set([]);
      render();

      const div = document.createElement('div');
      div.id = 'item-div';
      const disabledButton = document.createElement('button');
      disabledButton.id = 'item-disabled';
      disabledButton.disabled = true;
      const noFocusDiv = document.createElement('div');
      noFocusDiv.id = 'item-nofocus';
      vi.spyOn(noFocusDiv, 'focus').mockImplementation(() => {});
      region.append(div, disabledButton, noFocusDiv);

      host.scroll().scrollTo(div.id, { focus: true, behavior: 'instant' });
      expect(div.getAttribute('tabindex')).toBe('-1');
      div.setAttribute('tabindex', '0');
      div.dispatchEvent(new Event('blur'));
      expect(div.getAttribute('tabindex')).toBe('0');

      host.scroll().scrollTo(disabledButton.id, { focus: true, behavior: 'instant' });
      expect(disabledButton.hasAttribute('tabindex')).toBe(false);

      host.scroll().scrollTo(noFocusDiv.id, { focus: true, behavior: 'instant' });
      expect(noFocusDiv.hasAttribute('tabindex')).toBe(false);
    });

    it('transfers focus even when scrolling is skipped via ignoreWhenInView', () => {
      const { region, host, render, scroll } = setup(null);
      host.source.set([]);
      render();

      const section = region.querySelector<HTMLElement>('#item-1')!;
      scroll.scroll.mockReturnValueOnce(false);

      expect(host.scroll().scrollTo('item-1', { focus: true, ignoreWhenInView: 'top' })).toBe(
        false,
      );
      expect(document.activeElement).toBe(section);
      expect(section.getAttribute('tabindex')).toBe('-1');

      section.dispatchEvent(new Event('blur'));
      expect(section.hasAttribute('tabindex')).toBe(false);
    });

    it('coordinates focus with smooth scroll completion and cancels focus on user intent', () => {
      const { container, region, host, render } = setup(null);
      host.source.set([]);
      render();

      const item1 = region.querySelector<HTMLElement>('#item-1')!;
      const item2 = region.querySelector<HTMLElement>('#item-2')!;

      // 1. Smooth scroll completion
      expect(host.scroll().scrollTo('item-1', { focus: true, behavior: 'smooth' })).toBe(true);
      expect(document.activeElement).not.toBe(item1);

      container.dispatchEvent(new Event('scrollend'));
      expect(document.activeElement).toBe(item1);

      // 2. Cancellation via wheel
      expect(host.scroll().scrollTo('item-2', { focus: true, behavior: 'smooth' })).toBe(true);
      container.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 20 }));
      container.dispatchEvent(new Event('scrollend'));
      expect(document.activeElement).not.toBe(item2);

      // 3. Cancellation via touchstart
      expect(host.scroll().scrollTo('item-2', { focus: true, behavior: 'smooth' })).toBe(true);
      container.dispatchEvent(new TouchEvent('touchstart', { bubbles: true }));
      container.dispatchEvent(new Event('scrollend'));
      expect(document.activeElement).not.toBe(item2);

      // 4. Cancellation via touchmove
      expect(host.scroll().scrollTo('item-2', { focus: true, behavior: 'smooth' })).toBe(true);
      container.dispatchEvent(new TouchEvent('touchmove', { bubbles: true }));
      container.dispatchEvent(new Event('scrollend'));
      expect(document.activeElement).not.toBe(item2);

      // 5. Cancellation via navigation keydown
      expect(host.scroll().scrollTo('item-2', { focus: true, behavior: 'smooth' })).toBe(true);
      container.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      container.dispatchEvent(new Event('scrollend'));
      expect(document.activeElement).not.toBe(item2);
    });

    it('cancels pending focus for every newer explicit navigation', () => {
      const { container, region, host, render, scroll } = setup(null);
      host.source.set([]);
      render();

      const item1 = region.querySelector<HTMLElement>('#item-1')!;
      const item2 = region.querySelector<HTMLElement>('#item-2')!;

      host.scroll().scrollTo(item1.id, { focus: true, behavior: 'smooth' });
      host.scroll().scrollTo(item2.id, { focus: true, behavior: 'instant' });
      container.dispatchEvent(new Event('scrollend'));
      expect(document.activeElement).toBe(item2);

      host.scroll().scrollTo(item1.id, { focus: true, behavior: 'smooth' });
      host.scroll().scrollTo(item2.id, { focus: false, behavior: 'instant' });
      container.dispatchEvent(new Event('scrollend'));
      expect(document.activeElement).not.toBe(item1);

      host.scroll().scrollTo(item1.id, { focus: true, behavior: 'smooth' });
      host.scroll().scrollTo('missing-target', { focus: true, behavior: 'instant' });
      container.dispatchEvent(new Event('scrollend'));
      expect(document.activeElement).not.toBe(item1);

      scroll.scroll.mockReturnValueOnce(false);
      host.scroll().scrollTo(item1.id, { focus: true, behavior: 'smooth' });
      host.scroll().scrollTo(item2.id, { focus: true, behavior: 'smooth' });
      container.dispatchEvent(new Event('scrollend'));
      expect(document.activeElement).toBe(item2);
    });

    it('focuses immediately when smooth scrolling has no movement and resolves auto CSS behavior', () => {
      const { container, region, host, render } = setup(null);
      host.source.set([]);
      render();

      const item1 = region.querySelector<HTMLElement>('#item-1')!;
      item1.getBoundingClientRect = () => rect(100);
      expect(host.scroll().scrollTo(item1.id, { focus: true, behavior: 'smooth' })).toBe(true);
      expect(document.activeElement).toBe(item1);
      container.dispatchEvent(new Event('scrollend'));
      expect(document.activeElement).toBe(item1);

      // Clamping calculation when scrollHeight and viewportHeight are non-zero vs zero
      Object.defineProperty(container, 'scrollHeight', { value: 1000, configurable: true });
      Object.defineProperty(container, 'clientHeight', { value: 500, configurable: true });
      item1.getBoundingClientRect = () => rect(200);
      expect(host.scroll().scrollTo(item1.id, { focus: true, behavior: 'smooth' })).toBe(true);
      container.dispatchEvent(new Event('scrollend'));

      Object.defineProperty(container, 'scrollHeight', { value: 0, configurable: true });
      expect(host.scroll().scrollTo(item1.id, { focus: true, behavior: 'smooth' })).toBe(true);
      container.dispatchEvent(new Event('scrollend'));

      // auto behavior with smooth CSS
      container.style.scrollBehavior = 'smooth';
      expect(host.scroll().scrollTo('item-2', { focus: true, behavior: 'auto' })).toBe(true);
      expect(document.activeElement).toBe(item1);
      container.dispatchEvent(new Event('scrollend'));
      expect(document.activeElement).toBe(region.querySelector('#item-2'));

      // auto behavior with auto CSS
      container.style.scrollBehavior = 'auto';
      expect(host.scroll().scrollTo('item-1', { focus: true, behavior: 'auto' })).toBe(true);
      expect(document.activeElement).toBe(item1);

      // auto behavior with document scrolling (scrollable is null)
      host.overflow.set('visible');
      render();
      document.documentElement.style.scrollBehavior = 'smooth';
      expect(host.scroll().scrollTo('item-1', { focus: true, behavior: 'auto' })).toBe(true);
      document.dispatchEvent(new Event('scrollend'));

      document.documentElement.style.scrollBehavior = 'auto';
      expect(host.scroll().scrollTo('item-1', { focus: true, behavior: 'auto' })).toBe(true);

      // auto behavior in SSR (null defaultView)
      const doc = TestBed.inject(DOCUMENT);
      const originalView = doc.defaultView;
      Object.defineProperty(doc, 'defaultView', { value: null, configurable: true });
      expect(host.scroll().scrollTo('item-2', { focus: true, behavior: 'auto' })).toBe(true);
      Object.defineProperty(doc, 'defaultView', { value: originalView, configurable: true });
    });

    it('cancels delayed focus when focus moves, the user tabs, or pointer focus changes', () => {
      const { container, region, host, render } = setup(null);
      host.source.set([]);
      render();

      const item1 = region.querySelector<HTMLElement>('#item-1')!;
      const initiator = document.createElement('button');
      const initiatorChild = document.createElement('span');
      initiator.append(initiatorChild);
      const other = document.createElement('button');
      const pointerTarget = document.createElement('button');
      const outsideEl = document.createElement('div');
      document.body.append(outsideEl);
      region.append(initiator, other, pointerTarget);

      // 1. Tab key cancels scheduled focus
      host.scroll().scrollTo(item1.id, { focus: true, behavior: 'smooth' });
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }));
      container.dispatchEvent(new Event('scrollend'));
      expect(document.activeElement).not.toBe(item1);

      // 2. Non-Tab key or non-KeyboardEvent does NOT cancel scheduled focus
      host.scroll().scrollTo(item1.id, { focus: true, behavior: 'smooth' });
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift' }));
      document.dispatchEvent(new Event('keydown'));
      container.dispatchEvent(new Event('scrollend'));
      expect(document.activeElement).toBe(item1);

      // 3. Moving focus to another element cancels scheduled focus
      initiator.focus();
      host.scroll().scrollTo(item1.id, { focus: true, behavior: 'smooth' });
      // Re-focusing initiator does NOT cancel scheduled focus
      initiator.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      other.focus();
      container.dispatchEvent(new Event('scrollend'));
      expect(document.activeElement).toBe(other);

      // 4. Pointerdown on another element cancels scheduled focus
      initiator.focus();
      host.scroll().scrollTo(item1.id, { focus: true, behavior: 'smooth' });
      // Pointerdown on initiator or initiator child does NOT cancel
      initiator.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      initiatorChild.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      // Pointerdown with non-Node target does NOT cancel
      document.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      // Pointerdown on another element cancels
      pointerTarget.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      pointerTarget.focus();
      container.dispatchEvent(new Event('scrollend'));
      expect(document.activeElement).toBe(pointerTarget);

      // 5. Navigation keys inside vs outside scrollable context (both cancel scheduled focus)
      host.scroll().scrollTo(item1.id, { focus: true, behavior: 'smooth' });
      outsideEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      container.dispatchEvent(new Event('scrollend'));
      expect(document.activeElement).not.toBe(item1);

      // Typing inside an editable element does NOT cancel scheduled focus
      initiator.focus();
      const inputEl = document.createElement('input');
      outsideEl.append(inputEl);
      host.scroll().scrollTo(item1.id, { focus: true, behavior: 'smooth' });
      inputEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      container.dispatchEvent(new Event('scrollend'));
      expect(document.activeElement).toBe(item1);

      // Document-level wheel gesture outside container cancels pending focus
      initiator.focus();
      host.scroll().scrollTo(item1.id, { focus: true, behavior: 'smooth' });
      outsideEl.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 20 }));
      container.dispatchEvent(new Event('scrollend'));
      expect(document.activeElement).not.toBe(item1);

      // Document-level touchstart gesture outside container cancels pending focus
      initiator.focus();
      host.scroll().scrollTo(item1.id, { focus: true, behavior: 'smooth' });
      outsideEl.dispatchEvent(new TouchEvent('touchstart', { bubbles: true }));
      container.dispatchEvent(new Event('scrollend'));
      expect(document.activeElement).not.toBe(item1);

      const item2 = region.querySelector<HTMLElement>('#item-2')!;
      host.scroll().scrollTo(item2.id, { focus: true, behavior: 'smooth' });
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }),
      );
      container.dispatchEvent(new Event('scrollend'));
      expect(document.activeElement).not.toBe(item2);

      // 6. Events without pending target are handled safely
      document.dispatchEvent(new CustomEvent('focusin'));
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }));
      document.dispatchEvent(new Event('pointerdown'));

      outsideEl.remove();
    });

    it('refreshes scroll target before installing focus listeners when container overflow changes dynamically', () => {
      const { region, host, render } = setup(null);
      host.source.set([]);
      render();

      const item1 = region.querySelector<HTMLElement>('#item-1')!;

      // Change region overflow to auto so region becomes the scrollable container dynamically
      region.style.overflowY = 'auto';

      expect(host.scroll().scrollTo('item-1', { focus: true, behavior: 'smooth' })).toBe(true);
      expect(document.activeElement).not.toBe(item1);

      // scrollend dispatched on region (the newly resolved scrollable container) transfers focus
      region.dispatchEvent(new Event('scrollend'));
      expect(document.activeElement).toBe(item1);
    });

    it('does not focus a replacement element with the same id after smooth scrolling', () => {
      const { container, region, host, render } = setup(null);
      host.source.set([]);
      render();

      const original = region.querySelector<HTMLElement>('#item-1')!;
      expect(host.scroll().scrollTo(original.id, { focus: true, behavior: 'smooth' })).toBe(true);

      const replacement = document.createElement('section');
      replacement.id = original.id;
      region.replaceChild(replacement, original);
      container.dispatchEvent(new Event('scrollend'));

      expect(document.activeElement).not.toBe(original);
      expect(document.activeElement).not.toBe(replacement);
      expect(replacement.hasAttribute('tabindex')).toBe(false);
    });

    it('does not focus an anchor moved into a nested region while smooth scrolling', () => {
      const { container, region, host, render } = setup(null);
      host.source.set([]);
      render();

      const target = region.querySelector<HTMLElement>('#item-1')!;
      expect(host.scroll().scrollTo(target.id, { focus: true, behavior: 'smooth' })).toBe(true);

      const nestedRegion = document.createElement('div');
      nestedRegion.setAttribute('magicScroll', '');
      region.append(nestedRegion);
      nestedRegion.append(target);
      container.dispatchEvent(new Event('scrollend'));

      expect(document.activeElement).not.toBe(target);
      expect(target.hasAttribute('tabindex')).toBe(false);
    });

    it('keeps a later focus request on the new scroll container after a container change', () => {
      const { container, region, host, render } = setup(null);
      host.source.set([]);
      render();

      const item1 = region.querySelector<HTMLElement>('#item-1')!;
      const item2 = region.querySelector<HTMLElement>('#item-2')!;
      expect(host.scroll().scrollTo(item1.id, { focus: true, behavior: 'smooth' })).toBe(true);

      region.style.overflowY = 'auto';
      expect(host.scroll().scrollTo(item2.id, { focus: true, behavior: 'smooth' })).toBe(true);
      container.dispatchEvent(new Event('scrollend'));
      expect(document.activeElement).not.toBe(item2);

      region.dispatchEvent(new Event('scrollend'));
      expect(document.activeElement).toBe(item2);
    });

    it('cancels pending focus when external router navigation or fragment clearing supersedes it', () => {
      const { container, region, host, render, routeFragment } = setup(null);
      host.source.set([]);
      render();

      const item1 = region.querySelector<HTMLElement>('#item-1')!;
      const item2 = region.querySelector<HTMLElement>('#item-2')!;

      // 1. External router navigation to another fragment cancels scheduled focus
      expect(host.scroll().scrollTo(item1.id, { focus: true, behavior: 'smooth' })).toBe(true);
      routeFragment.next('item-2');
      render();
      container.dispatchEvent(new Event('scrollend'));
      expect(document.activeElement).not.toBe(item1);

      // 2. External fragment clearing (null) cancels scheduled focus
      expect(host.scroll().scrollTo(item1.id, { focus: true, behavior: 'smooth' })).toBe(true);
      routeFragment.next(null);
      render();
      container.dispatchEvent(new Event('scrollend'));
      expect(document.activeElement).not.toBe(item1);

      // 3. Internal fragment synchronization preserves scheduled focus
      expect(host.scroll().scrollTo(item2.id, { focus: true, behavior: 'smooth' })).toBe(true);
      render();
      container.dispatchEvent(new Event('scrollend'));
      expect(document.activeElement).toBe(item2);
    });

    it('cancels pending focus on document-level scroll intent and cleans up listeners upon completion or cancellation', () => {
      const { container, region, host, render } = setup(null);
      host.source.set([]);
      render();

      const item1 = region.querySelector<HTMLElement>('#item-1')!;
      const outsideButton = document.createElement('button');
      document.body.append(outsideButton);

      const removeDocSpy = vi.spyOn(document, 'removeEventListener');

      // 1. PageDown outside container cancels pending focus
      host.scroll().scrollTo(item1.id, { focus: true, behavior: 'smooth' });
      outsideButton.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageDown', bubbles: true }));
      container.dispatchEvent(new Event('scrollend'));
      expect(document.activeElement).not.toBe(item1);

      // 2. touchmove outside container cancels pending focus
      host.scroll().scrollTo(item1.id, { focus: true, behavior: 'smooth' });
      outsideButton.dispatchEvent(new TouchEvent('touchmove', { bubbles: true }));
      container.dispatchEvent(new Event('scrollend'));
      expect(document.activeElement).not.toBe(item1);

      // 3. Completing focus removes all document-level focus intent listeners
      host.scroll().scrollTo(item1.id, { focus: true, behavior: 'smooth' });
      removeDocSpy.mockClear();
      container.dispatchEvent(new Event('scrollend'));
      expect(document.activeElement).toBe(item1);

      expect(removeDocSpy).toHaveBeenCalledWith('wheel', expect.any(Function));
      expect(removeDocSpy).toHaveBeenCalledWith('touchstart', expect.any(Function));
      expect(removeDocSpy).toHaveBeenCalledWith('touchmove', expect.any(Function));
      expect(removeDocSpy).toHaveBeenCalledWith('keydown', expect.any(Function));
      expect(removeDocSpy).toHaveBeenCalledWith('focusin', expect.any(Function));

      outsideButton.remove();
    });

    it('revalidates scheduled targets and bounds focus listeners when scrollend is missing', () => {
      const { container, region, host, render } = setup(null);
      host.source.set([]);
      render();

      const item1 = region.querySelector<HTMLElement>('#item-1')!;
      host.scroll().scrollTo(item1.id, { focus: true, behavior: 'smooth' });
      item1.remove();
      container.dispatchEvent(new Event('scrollend'));
      expect(document.activeElement).not.toBe(item1);
      expect(item1.hasAttribute('tabindex')).toBe(false);

      const item2 = region.querySelector<HTMLElement>('#item-2')!;
      host.scroll().scrollTo(item2.id, { focus: true, behavior: 'smooth' });
      item2.id = 'excluded';
      container.dispatchEvent(new Event('scrollend'));
      expect(document.activeElement).not.toBe(item2);
      item2.id = 'item-2';

      vi.useFakeTimers();
      host.scroll().scrollTo(item2.id, { focus: true, behavior: 'smooth' });
      vi.advanceTimersByTime(5000);
      container.dispatchEvent(new Event('scrollend'));
      expect(document.activeElement).not.toBe(item2);
    });

    it('cleans up temporary tabindex attributes and pending focus listeners on directive destruction', () => {
      const { fixture, container, region, host, render } = setup(null);
      host.source.set([]);
      render();

      const item1 = region.querySelector<HTMLElement>('#item-1')!;
      const item2 = region.querySelector<HTMLElement>('#item-2')!;
      const removeScrollEndListener = vi.spyOn(container, 'removeEventListener');
      expect(host.scroll().scrollTo('item-1', { focus: true, behavior: 'instant' })).toBe(true);
      expect(item1.getAttribute('tabindex')).toBe('-1');

      // Schedule another pending smooth focus
      host.scroll().scrollTo('item-2', { focus: true, behavior: 'smooth' });
      removeScrollEndListener.mockClear();

      // Destroy directive / fixture
      fixture.destroy();

      expect(item1.hasAttribute('tabindex')).toBe(false);
      expect(removeScrollEndListener).toHaveBeenCalledWith('scrollend', expect.any(Function));
      container.dispatchEvent(new Event('scrollend'));
      expect(document.activeElement).not.toBe(item2);
    });

    it('handles missing targets, non-focus calls, and SSR environments gracefully', () => {
      const { fixture, region, host, render } = setup(null);
      host.source.set([]);
      render();

      const item1 = region.querySelector<HTMLElement>('#item-1')!;

      // Missing target fails gracefully
      expect(host.scroll().scrollTo('item-missing', { focus: true })).toBe(false);

      // Default focus=false leaves activeElement untouched
      expect(host.scroll().scrollTo('item-1', { focus: false })).toBe(true);
      expect(item1.hasAttribute('tabindex')).toBe(false);

      // Missing focus method (e.g. non-browser environment) fails gracefully
      const originalFocus = item1.focus;
      (item1 as unknown as { focus?: unknown }).focus = undefined;
      expect(host.scroll().scrollTo('item-1', { focus: true, behavior: 'instant' })).toBe(true);
      item1.focus = originalFocus;

      // Null defaultView (SSR) fails gracefully
      const doc = TestBed.inject(DOCUMENT);
      const originalView = doc.defaultView;
      Object.defineProperty(doc, 'defaultView', { value: null, configurable: true });
      expect(host.scroll().scrollTo('item-1', { focus: true, behavior: 'instant' })).toBe(true);
      Object.defineProperty(doc, 'defaultView', { value: originalView, configurable: true });

      // Tabindex already removed before directive destroy (cleanup false branch)
      expect(host.scroll().scrollTo('item-1', { focus: true, behavior: 'instant' })).toBe(true);
      item1.removeAttribute('tabindex');
      fixture.destroy();
    });

    it('handles smooth focus scheduling when target defaults to document', () => {
      const { host, render } = setup(null);
      host.overflow.set('visible');
      render();
      expect(host.scroll().scrollTo('item-1', { focus: true, behavior: 'smooth' })).toBe(true);
      document.dispatchEvent(new Event('scrollend'));
    });
  });

  describe('preserveOnLayoutChange and region-scoped layout observation', () => {
    it('resolves preserveOnLayoutChange defaults to false and supports hierarchical overrides', () => {
      const defaults = TestBed.inject(MAGIC_SCROLL_OPTIONS);
      expect(defaults.preserveOnLayoutChange).toBe(false);

      const root = Injector.create({ providers: [provideMagicScroll()], parent: Injector.NULL });
      expect(root.get(MAGIC_SCROLL_OPTIONS).preserveOnLayoutChange).toBe(false);

      const parent = Injector.create({
        providers: [provideMagicScroll({ preserveOnLayoutChange: true })],
        parent: root,
      });
      expect(parent.get(MAGIC_SCROLL_OPTIONS).preserveOnLayoutChange).toBe(true);

      const child = Injector.create({
        providers: [provideMagicScroll({ preserveOnLayoutChange: false })],
        parent,
      });
      expect(child.get(MAGIC_SCROLL_OPTIONS).preserveOnLayoutChange).toBe(false);
    });

    it('attaches ResizeObserver to host only when preserveOnLayoutChange is true', () => {
      Observer.instances = [];
      const { fixture, host, region, render } = setup(null);
      host.source.set([]);
      host.options.set({ anchorPrefixes: ['item-'], preserveOnLayoutChange: false });
      render();

      expect(
        Observer.instances.filter((obs) => obs.observe.mock.calls.some(([el]) => el === region))
          .length,
      ).toBe(0);

      host.options.set({ anchorPrefixes: ['item-'], preserveOnLayoutChange: true });
      render();

      const hostObservers = Observer.instances.filter((obs) =>
        obs.observe.mock.calls.some(([el]) => el === region),
      );
      expect(hostObservers.length).toBe(1);
      expect(hostObservers[0].observe).toHaveBeenCalledWith(region);

      fixture.destroy();
      expect(hostObservers[0].disconnect).toHaveBeenCalled();
    });

    it('preserves active anchor relative displacement upon layout change callback via requestAnimationFrame', () => {
      const { host, container, region, render, scroll } = setup('item-2');
      host.options.set({ anchorPrefixes: ['item-'], preserveOnLayoutChange: true });
      host.source.set([1]);
      render();

      const item1 = region.querySelector<HTMLElement>('#item-1')!;
      const item2 = region.querySelector<HTMLElement>('#item-2')!;
      container.getBoundingClientRect = () => rect(100, 500);
      item1.getBoundingClientRect = () => rect(-500);
      item2.getBoundingClientRect = () => rect(150); // 150 - 100 = 50px displacement
      container.dispatchEvent(new Event('scroll'));
      render();

      const hostObserver = Observer.instances.find((obs) =>
        obs.observe.mock.calls.some(([el]) => el === region),
      )!;
      expect(hostObserver).toBeDefined();

      expect(hostObserver.observe).toHaveBeenCalledWith(item1);
      expect(hostObserver.observe).toHaveBeenCalledWith(item2);

      let rafCallback: FrameRequestCallback | null = null;
      const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
        rafCallback = cb;
        return 42;
      });

      // 1. Initial measurement entry with matching dimensions should be filtered out
      hostObserver.callback([
        {
          target: item1,
          contentRect: { width: 100, height: 30 },
        } as unknown as ResizeObserverEntry,
      ]);
      expect(rafSpy).not.toHaveBeenCalled();

      // 2. Entry for an element not previously recorded initializes without triggering
      const unrecordedEl = document.createElement('div');
      hostObserver.callback([
        {
          target: unrecordedEl,
          contentRect: { width: 50, height: 50 },
        } as unknown as ResizeObserverEntry,
      ]);
      expect(rafSpy).not.toHaveBeenCalled();

      // 3. Entry with changed dimensions triggers layout preservation
      hostObserver.callback([
        {
          target: item1,
          contentRect: { width: 100, height: 80 },
        } as unknown as ResizeObserverEntry,
      ]);
      expect(rafSpy).toHaveBeenCalledTimes(1);

      // 4. Entry without contentRect falling back to getBoundingClientRect
      item1.getBoundingClientRect = () => rect(-500, 120);
      hostObserver.callback([
        {
          target: item1,
        } as unknown as ResizeObserverEntry,
      ]);
      expect(rafSpy).toHaveBeenCalledTimes(1); // Already queued, coalesced

      // 5. Entry on element without getBoundingClientRect
      hostObserver.callback([
        {
          target: {} as Element,
        } as unknown as ResizeObserverEntry,
      ]);

      scroll.scroll.mockClear();
      rafCallback!(performance.now());
      expect(scroll.scroll).toHaveBeenCalledWith(
        'item-2',
        expect.objectContaining({
          behavior: 'instant',
          displacement: 50,
        }),
      );
    });

    it('observes anchor reflows and realigns displacement in a fixed-height scroll container with native scroll anchoring disabled', () => {
      const { host, container, region, render, scroll } = setup('item-2');
      container.style.height = '300px';
      container.style.overflowY = 'auto';
      container.style.overflowAnchor = 'none';

      host.options.set({ anchorPrefixes: ['item-'], preserveOnLayoutChange: true });
      host.source.set([1]);
      render();

      const item1 = region.querySelector<HTMLElement>('#item-1')!;
      const item2 = region.querySelector<HTMLElement>('#item-2')!;
      container.getBoundingClientRect = () => rect(100, 300);
      item1.getBoundingClientRect = () => rect(-200, 30);
      item2.getBoundingClientRect = () => rect(180, 30); // 180 - 100 = 80px displacement
      container.dispatchEvent(new Event('scroll'));
      render();

      const hostObserver = Observer.instances.find((obs) =>
        obs.observe.mock.calls.some(([el]) => el === region),
      )!;

      let rafCallback: FrameRequestCallback | null = null;
      vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
        rafCallback = cb;
        return 99;
      });

      // Item 1 expands inside fixed height container (e.g. accordion open), pushing item2 down
      item1.getBoundingClientRect = () => rect(-200, 150);
      item2.getBoundingClientRect = () => rect(300, 30); // Shifted down

      hostObserver.callback([
        {
          target: item1,
          contentRect: { width: 100, height: 150 },
        } as unknown as ResizeObserverEntry,
      ]);

      scroll.scroll.mockClear();
      rafCallback!(performance.now());

      expect(scroll.scroll).toHaveBeenCalledWith(
        'item-2',
        expect.objectContaining({
          behavior: 'instant',
          displacement: 80,
        }),
      );
    });

    it('cancels pending layout correction frame on user scroll gestures and preserves reading position on post-scroll reflow', () => {
      const { host, container, region, render, scroll } = setup('item-1');
      host.options.set({ anchorPrefixes: ['item-'], preserveOnLayoutChange: true });
      host.source.set([1]);
      render();

      const item1 = region.querySelector<HTMLElement>('#item-1')!;
      const item2 = region.querySelector<HTMLElement>('#item-2')!;
      container.getBoundingClientRect = () => rect(100, 500);
      item1.getBoundingClientRect = () => rect(100);
      item2.getBoundingClientRect = () => rect(600);

      const hostObserver = Observer.instances.find((obs) =>
        obs.observe.mock.calls.some(([el]) => el === region),
      )!;
      const cancelSpy = vi.spyOn(window, 'cancelAnimationFrame');

      // 1. Wheel gesture cancels pending layout correction animation frame
      hostObserver.callback();
      container.dispatchEvent(new Event('wheel'));
      expect(cancelSpy).toHaveBeenCalledWith(expect.any(Number));

      // 2. User scrolls to item-2 and scrolling settles
      item1.getBoundingClientRect = () => rect(-400);
      item2.getBoundingClientRect = () => rect(160); // 160 - 100 = 60px displacement
      container.dispatchEvent(new Event('scroll'));
      render();

      let rafCallback: FrameRequestCallback | null = null;
      vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
        rafCallback = cb;
        return 55;
      });

      // 3. Post-scroll layout reflow occurs after user stopped scrolling
      item1.getBoundingClientRect = () => rect(-400, 200); // Expanded above
      item2.getBoundingClientRect = () => rect(260); // Pushed down by 100px

      hostObserver.callback([
        {
          target: item1,
          contentRect: { width: 100, height: 200 },
        } as unknown as ResizeObserverEntry,
      ]);

      scroll.scroll.mockClear();
      rafCallback!(performance.now());

      // Should preserve displacement to the newly settled item-2
      expect(scroll.scroll).toHaveBeenCalledWith(
        'item-2',
        expect.objectContaining({
          behavior: 'instant',
          displacement: 60,
        }),
      );
    });

    it('preserves reading position on data change even after manual user scrolling', () => {
      const { host, container, region, render, scroll } = setup('item-1');
      host.options.set({ anchorPrefixes: ['item-'], restoreOnDataChange: true });
      host.source.set([1]);
      render();

      const item1 = region.querySelector<HTMLElement>('#item-1')!;
      const item2 = region.querySelector<HTMLElement>('#item-2')!;
      container.getBoundingClientRect = () => rect(100, 500);
      item1.getBoundingClientRect = () => rect(100);
      item2.getBoundingClientRect = () => rect(600);

      // User scrolls down to item-2 (e.g. wheel event followed by scroll event)
      container.dispatchEvent(new Event('wheel'));
      item1.getBoundingClientRect = () => rect(-400);
      item2.getBoundingClientRect = () => rect(150); // 150 - 100 = 50px displacement
      container.dispatchEvent(new Event('scroll'));
      render();

      scroll.scroll.mockClear();

      // New data prepended/loaded into source
      host.source.set([0, 1, 2]);
      render();

      // restoreOnDataChange should preserve reading position on item-2 with 50px displacement
      expect(scroll.scroll).toHaveBeenCalledWith(
        'item-2',
        expect.objectContaining({
          behavior: 'instant',
          displacement: 50,
        }),
      );
    });

    it('cancels pending layout corrections on keyboard navigation', () => {
      const { host, container, region, render } = setup('item-1');
      host.options.set({ anchorPrefixes: ['item-'], preserveOnLayoutChange: true });
      host.source.set([1]);
      render();

      const hostObserver = Observer.instances.find((obs) =>
        obs.observe.mock.calls.some(([el]) => el === region),
      )!;
      const cancelSpy = vi.spyOn(window, 'cancelAnimationFrame');

      hostObserver.callback();
      container.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      expect(cancelSpy).toHaveBeenCalled();
    });

    it('cancels pending layout corrections on programmatic scrollTo', () => {
      const { host, region, render } = setup('item-1');
      host.options.set({ anchorPrefixes: ['item-'], preserveOnLayoutChange: true });
      host.source.set([1]);
      render();

      const hostObserver = Observer.instances.find((obs) =>
        obs.observe.mock.calls.some(([el]) => el === region),
      )!;
      const cancelSpy = vi.spyOn(window, 'cancelAnimationFrame');

      hostObserver.callback();
      host.scroll().scrollTo('item-2');
      expect(cancelSpy).toHaveBeenCalled();
    });

    it('cancels pending layout corrections on route fragment updates', () => {
      const { host, region, render, routeFragment } = setup('item-1');
      host.options.set({ anchorPrefixes: ['item-'], preserveOnLayoutChange: true });
      host.source.set([1]);
      render();

      const hostObserver = Observer.instances.find((obs) =>
        obs.observe.mock.calls.some(([el]) => el === region),
      )!;
      const cancelSpy = vi.spyOn(window, 'cancelAnimationFrame');

      hostObserver.callback();
      routeFragment.next('item-2');
      render();
      expect(cancelSpy).toHaveBeenCalled();

      hostObserver.callback();
      routeFragment.next(null);
      render();
      expect(cancelSpy).toHaveBeenCalled();
    });

    it('skips layout preservation when not yet initialized', () => {
      const { host, region, render } = setup(null);
      host.options.set({ anchorPrefixes: ['item-'], preserveOnLayoutChange: true });
      // Data source is null (not ready), so directive remains uninitialized
      render();

      const hostObserver = Observer.instances.find((obs) =>
        obs.observe.mock.calls.some(([el]) => el === region),
      )!;
      const rafSpy = vi.spyOn(window, 'requestAnimationFrame');
      hostObserver.callback();
      expect(rafSpy).not.toHaveBeenCalled();
    });

    it('defers layout preservation during programmatic smooth scrollTo and executes after scrollend', () => {
      const { host, container, region, render, scroll } = setup('item-1');
      host.options.set({ anchorPrefixes: ['item-'], preserveOnLayoutChange: true });
      host.source.set([1]);
      render();

      const item1 = region.querySelector<HTMLElement>('#item-1')!;
      const item2 = region.querySelector<HTMLElement>('#item-2')!;
      container.getBoundingClientRect = () => rect(100, 500);
      item1.getBoundingClientRect = () => rect(100);
      item2.getBoundingClientRect = () => rect(800);

      const hostObserver = Observer.instances.find((obs) =>
        obs.observe.mock.calls.some(([el]) => el === region),
      )!;

      // Programmatic smooth scroll to item-2
      expect(host.scroll().scrollTo('item-2', { behavior: 'smooth' })).toBe(true);

      // Intermediate scroll event during smooth scrolling should not overwrite liveAnchor
      item1.getBoundingClientRect = () => rect(-200);
      item2.getBoundingClientRect = () => rect(400); // Midway
      container.dispatchEvent(new Event('scroll'));

      // Layout reflow occurs midway during smooth animation
      item1.getBoundingClientRect = () => rect(-200, 150);
      hostObserver.callback([
        {
          target: item1,
          contentRect: { width: 100, height: 150 },
        } as unknown as ResizeObserverEntry,
      ]);

      // Preservation must NOT have executed midway
      expect(scroll.scroll).toHaveBeenLastCalledWith(
        'item-2',
        expect.objectContaining({ behavior: 'smooth' }),
      );

      // Setup RAF spy to capture deferred preservation
      let rafCallback: FrameRequestCallback | null = null;
      vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
        rafCallback = cb;
        return 77;
      });

      // Smooth scroll finishes and dispatches scrollend
      item1.getBoundingClientRect = () => rect(-700);
      item2.getBoundingClientRect = () => rect(100); // Destination reached
      scroll.scroll.mockClear();
      container.dispatchEvent(new Event('scrollend'));

      // Deferred layout preservation should now be scheduled via RAF
      expect(rafCallback).not.toBeNull();
      rafCallback!(performance.now());

      expect(scroll.scroll).toHaveBeenCalledWith(
        'item-2',
        expect.objectContaining({ behavior: 'instant', displacement: 0 }),
      );
    });

    it('defers layout preservation during smooth initial restoration and handles safety timeout', () => {
      vi.useFakeTimers();
      const { host, container, region, render, scroll } = setup('item-2');
      host.options.set({
        anchorPrefixes: ['item-'],
        preserveOnLayoutChange: true,
        behavior: { restoration: 'smooth', interaction: 'instant' },
      });

      const item1 = region.querySelector<HTMLElement>('#item-1')!;
      const item2 = region.querySelector<HTMLElement>('#item-2')!;
      container.getBoundingClientRect = () => rect(100, 500);
      item1.getBoundingClientRect = () => rect(100);
      item2.getBoundingClientRect = () => rect(600);

      // Initial restoration starts smooth scroll
      host.source.set([1]);
      render();

      expect(scroll.scroll).toHaveBeenCalledWith(
        'item-2',
        expect.objectContaining({ behavior: 'smooth' }),
      );

      const hostObserver = Observer.instances.find((obs) =>
        obs.observe.mock.calls.some(([el]) => el === region),
      )!;

      // Layout reflow notification arrives during smooth restoration
      hostObserver.callback([
        {
          target: item1,
          contentRect: { width: 100, height: 120 },
        } as unknown as ResizeObserverEntry,
      ]);

      let rafCallback: FrameRequestCallback | null = null;
      vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
        rafCallback = cb;
        return 88;
      });

      // Safety timeout expires when browser does not emit scrollend
      item1.getBoundingClientRect = () => rect(-500);
      item2.getBoundingClientRect = () => rect(100);
      scroll.scroll.mockClear();
      vi.advanceTimersByTime(3000);

      expect(rafCallback).not.toBeNull();
      rafCallback!(performance.now());
      expect(scroll.scroll).toHaveBeenCalledWith(
        'item-2',
        expect.objectContaining({ behavior: 'instant' }),
      );
    });

    it('handles smooth navigation completion when no anchors are found or target defaults to document', () => {
      const { host, region, render } = setup(null);
      host.options.set({ anchorPrefixes: ['item-'] });
      host.overflow.set('visible');
      host.source.set([]);
      render();

      expect(host.scroll().scrollTo('item-1', { behavior: 'smooth' })).toBe(true);
      document.dispatchEvent(new Event('scrollend'));

      // Empty region without matching anchors
      region.innerHTML = '';
      (
        host.scroll() as unknown as {
          beginSmoothNavigation: () => void;
          endSmoothNavigation: () => void;
        }
      ).beginSmoothNavigation();
      (host.scroll() as unknown as { endSmoothNavigation: () => void }).endSmoothNavigation();
    });

    it('handles SSR when ResizeObserver is undefined', () => {
      vi.stubGlobal('ResizeObserver', undefined);
      const { fixture, host, render } = setup(null);
      host.options.set({ anchorPrefixes: ['item-'], preserveOnLayoutChange: true });
      host.source.set([]);
      expect(() => render()).not.toThrow();
      expect(() => fixture.destroy()).not.toThrow();
    });

    it('handles SSR when window is undefined', () => {
      const { fixture, host, render } = setup(null);
      const doc = TestBed.inject(DOCUMENT);
      const originalView = doc.defaultView;
      Object.defineProperty(doc, 'defaultView', { value: null, configurable: true });
      host.options.set({ anchorPrefixes: ['item-'], preserveOnLayoutChange: true });
      host.source.set([]);
      expect(() => render()).not.toThrow();
      expect(() => fixture.destroy()).not.toThrow();
      Object.defineProperty(doc, 'defaultView', { value: originalView, configurable: true });
    });
  });
});

describe('deliberate destinations and scroll-spy publication (Issue #19)', () => {
  const settle = (render: () => void, container: HTMLElement) => {
    container.dispatchEvent(new Event('scroll'));
    vi.advanceTimersByTime(500);
    render();
  };

  it('keeps a deep-linked destination that cannot reach the reading line at the end of the document', () => {
    vi.useFakeTimers();
    const { host, container, region, render } = setup('item-2');
    host.options.set({ anchorPrefixes: ['item-'], debounceTime: 500 });
    // Maximum scroll reached: the earlier anchor is fully contained above the requested one.
    region.querySelector<HTMLElement>('#item-1')!.getBoundingClientRect = () => rect(110);
    region.querySelector<HTMLElement>('#item-2')!.getBoundingClientRect = () => rect(400, 150);
    host.source.set([1]);
    render();

    settle(render, container);

    expect(host.scroll().activeAnchor()).toBe('item-2');
  });

  it('preserves the achieved displacement of a clamped restoration on resize', () => {
    vi.useFakeTimers();
    const { host, container, region, render, scroll, router } = setup('item-2');
    host.options.set({ anchorPrefixes: ['item-'], preserveOnResize: true, headerOffset: 10 });
    Object.defineProperty(container, 'scrollHeight', { configurable: true, value: 600 });
    const destination = region.querySelector<HTMLElement>('#item-2')!;
    destination.getBoundingClientRect = () => rect(410 - container.scrollTop);
    scroll.scroll.mockImplementationOnce(() => {
      container.scrollTop = container.scrollHeight - container.clientHeight;
      return true;
    });
    host.source.set([1]);
    render();
    settle(render, container);
    expect(scroll.scroll).toHaveBeenCalledTimes(1);
    expect(router.navigateByUrl).not.toHaveBeenCalled();

    // A larger scroll range now makes alignment possible, but the reading position must stay put.
    Object.defineProperty(container, 'clientHeight', { configurable: true, value: 300 });
    window.dispatchEvent(new Event('resize'));
    vi.advanceTimersToNextFrame();
    expect(scroll.scroll).toHaveBeenCalledTimes(2);
    expect(scroll.scroll).toHaveBeenLastCalledWith(
      'item-2',
      expect.objectContaining({ behavior: 'instant', displacement: 200 }),
    );
  });

  it.each([
    'unchanged layout',
    'layout shift',
    'layout shift at scroll limit',
    'unavailable destination',
    'scrollbar movement',
    'wheel intent',
  ])('distinguishes %s during the first instant restoration scroll event', (change) => {
    vi.useFakeTimers();
    const { host, container, region, render, routeFragment, scroll } = setup(null);
    host.options.set({ anchorPrefixes: ['item-'], headerOffset: 10, debounceTime: 500 });
    const destination = region.querySelector<HTMLElement>('#item-2')!;
    let top = 110;
    destination.getBoundingClientRect = () => rect(top, 600);
    host.source.set([1]);
    render();

    scroll.scroll.mockImplementationOnce(() => {
      container.scrollTop = 100;
      return true;
    });
    routeFragment.next('item-2');
    render();

    if (change !== 'unchanged layout') top += 2;
    if (change === 'scrollbar movement') container.scrollTop -= 2;
    if (change === 'wheel intent') container.dispatchEvent(new Event('wheel'));
    if (change === 'layout shift') {
      scroll.scroll.mockImplementationOnce(() => {
        container.scrollTop += 2;
        top -= 2;
        return true;
      });
    }
    if (change === 'unavailable destination') {
      top = -600;
      scroll.scroll.mockReturnValueOnce(false);
    }
    settle(render, container);

    if (change.startsWith('layout shift')) {
      expect(scroll.scroll).toHaveBeenCalledTimes(2);
      expect(scroll.scroll).toHaveBeenLastCalledWith(
        'item-2',
        expect.objectContaining({ behavior: 'instant', topOffset: 10, displacement: 0 }),
      );
      settle(render, container);
      expect(host.scroll().activeAnchor()).toBe('item-2');
    } else {
      expect(scroll.scroll).toHaveBeenCalledTimes(change === 'unavailable destination' ? 2 : 1);
      expect(host.scroll().activeAnchor()).toBe(
        change === 'unchanged layout' ? 'item-2' : 'item-1',
      );
    }
  });

  it('keeps a scrollTo destination whose nested anchor is fully contained', () => {
    vi.useFakeTimers();
    const { host, container, region, render, scroll } = setup(null);
    host.options.set({ anchorPrefixes: ['item-'], debounceTime: 500 });
    host.source.set([1]);
    render();
    // The section settles slightly above the reading line; its nested child is fully visible.
    region.querySelector<HTMLElement>('#item-1')!.getBoundingClientRect = () => rect(95, 400);
    region.querySelector<HTMLElement>('#item-2')!.getBoundingClientRect = () => rect(130);

    expect(host.scroll().scrollTo('item-1')).toBe(true);
    render();
    settle(render, container);

    expect(host.scroll().activeAnchor()).toBe('item-1');
    const calls = scroll.scroll.mock.calls.length;
    expect(host.scroll().scrollTo('item-1')).toBe(true);
    render();
    expect(host.scroll().activeAnchor()).toBe('item-1');
    expect(scroll.scroll).toHaveBeenCalledTimes(calls + 1);
  });

  it('releases the destination on user scroll intent', () => {
    vi.useFakeTimers();
    const { host, container, region, render } = setup('item-2');
    host.options.set({ anchorPrefixes: ['item-'], debounceTime: 500 });
    region.querySelector<HTMLElement>('#item-2')!.getBoundingClientRect = () => rect(400, 150);
    host.source.set([1]);
    render();

    container.dispatchEvent(new Event('wheel'));
    settle(render, container);

    expect(host.scroll().activeAnchor()).toBe('item-1');
  });

  it('releases the destination once it leaves the reading area', () => {
    vi.useFakeTimers();
    const { host, container, region, render } = setup('item-2');
    host.options.set({ anchorPrefixes: ['item-'], debounceTime: 500 });
    host.source.set([1]);
    render();
    region.querySelector<HTMLElement>('#item-2')!.getBoundingClientRect = () => rect(-400);
    settle(render, container);
    expect(host.scroll().activeAnchor()).toBe('item-1');

    // A released destination does not win again when it scrolls back into view.
    region.querySelector<HTMLElement>('#item-2')!.getBoundingClientRect = () => rect(400);
    settle(render, container);
    expect(host.scroll().activeAnchor()).toBe('item-1');
  });

  it('releases the destination when a scroll without gesture events moves it, e.g. a scrollbar drag', () => {
    vi.useFakeTimers();
    const { host, container, region, render } = setup(null);
    host.options.set({ anchorPrefixes: ['item-'], debounceTime: 500 });
    host.source.set([1]);
    render();
    region.querySelector<HTMLElement>('#item-2')!.getBoundingClientRect = () => rect(400, 150);

    expect(host.scroll().scrollTo('item-2', { behavior: 'instant' })).toBe(true);
    // Sub-pixel jitter keeps the destination.
    region.querySelector<HTMLElement>('#item-2')!.getBoundingClientRect = () => rect(400.5, 150);
    settle(render, container);
    expect(host.scroll().activeAnchor()).toBe('item-2');

    region.querySelector<HTMLElement>('#item-1')!.getBoundingClientRect = () => rect(130);
    region.querySelector<HTMLElement>('#item-2')!.getBoundingClientRect = () => rect(420, 150);
    settle(render, container);
    expect(host.scroll().activeAnchor()).toBe('item-1');
  });

  it('keeps the destination during smooth navigation and measures it again when it settles', () => {
    vi.useFakeTimers();
    const { host, container, region, render } = setup(null);
    host.options.set({ anchorPrefixes: ['item-'], debounceTime: 500 });
    host.source.set([1]);
    render();
    const item2 = region.querySelector<HTMLElement>('#item-2')!;

    expect(host.scroll().scrollTo('item-2', { behavior: 'smooth' })).toBe(true);
    // Mid-animation the destination may still be outside the reading area.
    item2.getBoundingClientRect = () => rect(-400);
    settle(render, container);
    expect(host.scroll().activeAnchor()).toBe('item-2');
    item2.getBoundingClientRect = () => rect(160);
    settle(render, container);
    expect(host.scroll().activeAnchor()).toBe('item-2');

    item2.getBoundingClientRect = () => rect(110);
    container.dispatchEvent(new Event('scrollend'));
    settle(render, container);
    expect(host.scroll().activeAnchor()).toBe('item-2');
  });

  it('falls back to geometry when a smooth navigation ends without a destination', () => {
    vi.useFakeTimers();
    const { host, container, render, scroll } = setup(null);
    host.options.set({ anchorPrefixes: ['item-'], debounceTime: 500 });
    host.source.set([1]);
    render();
    scroll.scroll.mockReturnValueOnce(false);

    expect(host.scroll().scrollTo('item-2', { behavior: 'smooth' })).toBe(false);
    container.dispatchEvent(new Event('scrollend'));
    settle(render, container);

    expect(host.scroll().activeAnchor()).toBe('item-1');
  });

  it('adopts the first visible displacement when the destination was not measurable at navigation time', () => {
    vi.useFakeTimers();
    const { host, container, region, render } = setup(null);
    host.options.set({ anchorPrefixes: ['item-'], debounceTime: 500 });
    host.source.set([1]);
    render();
    const item2 = region.querySelector<HTMLElement>('#item-2')!;
    item2.getBoundingClientRect = () => rect(-400);

    expect(host.scroll().scrollTo('item-2', { behavior: 'instant' })).toBe(true);
    item2.getBoundingClientRect = () => rect(400, 150);
    settle(render, container);
    expect(host.scroll().activeAnchor()).toBe('item-2');

    settle(render, container);
    expect(host.scroll().activeAnchor()).toBe('item-2');
  });

  it('evaluates document scrolling without a window against the root client height', () => {
    vi.useFakeTimers();
    const { host, region, render } = setup('item-2');
    host.options.set({ anchorPrefixes: ['item-'], debounceTime: 500, preserveOnResize: false });
    host.overflow.set('visible');
    host.source.set([1]);
    render();
    const doc = TestBed.inject(DOCUMENT);
    doc.defaultView?.dispatchEvent(new Event('resize'));
    region.querySelector<HTMLElement>('#item-1')!.getBoundingClientRect = () => rect(0);
    region.querySelector<HTMLElement>('#item-2')!.getBoundingClientRect = () => rect(200);
    const originalView = doc.defaultView;
    try {
      // jsdom reports a zero root client height, so the destination is outside the reading area.
      Object.defineProperty(doc, 'defaultView', { value: null, configurable: true });
      doc.dispatchEvent(new Event('scroll'));
    } finally {
      Object.defineProperty(doc, 'defaultView', { value: originalView, configurable: true });
    }
    vi.advanceTimersByTime(500);
    render();

    expect(host.scroll().activeAnchor()).toBe('item-1');
  });

  it('discards a publication scheduled before a deliberate navigation', () => {
    vi.useFakeTimers();
    const { host, container, region, render } = setup(null);
    host.options.set({ anchorPrefixes: ['item-'], debounceTime: 500 });
    host.source.set([1]);
    render();
    container.dispatchEvent(new Event('scroll'));

    // The navigation target leaves the reading area again before the stale timer would fire.
    expect(host.scroll().scrollTo('item-2')).toBe(true);
    region.querySelector<HTMLElement>('#item-2')!.getBoundingClientRect = () => rect(-400);
    vi.advanceTimersByTime(500);
    render();

    expect(host.scroll().activeAnchor()).toBe('item-2');
  });

  it('discardPendingPublication drops only the pending publication', () => {
    vi.useFakeTimers();
    const { host, container, region, render } = setup('item-1');
    host.options.set({ anchorPrefixes: ['item-'], debounceTime: 500 });
    host.source.set([1]);
    render();
    region.querySelector<HTMLElement>('#item-1')!.getBoundingClientRect = () => rect(-400);
    region.querySelector<HTMLElement>('#item-2')!.getBoundingClientRect = () => rect(110);

    container.dispatchEvent(new Event('scroll'));
    host.scroll().discardPendingPublication();
    vi.advanceTimersByTime(500);
    render();
    expect(host.scroll().activeAnchor()).toBe('item-1');

    settle(render, container);
    expect(host.scroll().activeAnchor()).toBe('item-2');
  });

  it('suspendPublication holds URL publication until every suspension is resumed', () => {
    vi.useFakeTimers();
    const { host, container, region, render } = setup('item-1');
    host.options.set({ anchorPrefixes: ['item-'], debounceTime: 500 });
    host.source.set([1]);
    render();
    region.querySelector<HTMLElement>('#item-1')!.getBoundingClientRect = () => rect(-400);
    region.querySelector<HTMLElement>('#item-2')!.getBoundingClientRect = () => rect(110);

    const resumeOuter = host.scroll().suspendPublication();
    const resumeInner = host.scroll().suspendPublication();
    settle(render, container);
    expect(host.scroll().activeAnchor()).toBe('item-1');

    resumeInner();
    resumeInner();
    settle(render, container);
    expect(host.scroll().activeAnchor()).toBe('item-1');

    resumeOuter();
    expect(host.scroll().activeAnchor()).toBe('item-1');
    settle(render, container);
    expect(host.scroll().activeAnchor()).toBe('item-2');
  });
});
