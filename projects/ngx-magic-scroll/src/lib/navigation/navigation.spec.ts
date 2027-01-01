import { Component, ElementRef, inject, signal, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  ActivatedRoute,
  DefaultUrlSerializer,
  NavigationCancel,
  NavigationCancellationCode,
  NavigationEnd,
  NavigationError,
  NavigationSkipped,
  NavigationStart,
  provideRouter,
  Route,
  Router,
  type Event as AngularRouterEvent,
  type Navigation,
  type RouterEvent,
  type UrlTree,
} from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { BehaviorSubject, filter, firstValueFrom, Subject } from 'rxjs';
import { ScrollService } from './scroll-service';
import { NearestAnchorProvider } from './nearest-anchor.provider';
import { injectedHeaderHeight } from './inject-header-size';
import { injectScrollableParentElement } from './inject-scrollable-parent';
import {
  isMagicScrollPublication,
  MagicScrollDirective,
  ScrollAnchorDirective,
} from '../../public-api';
import { linkedRouteFragment } from './linked-route-fragment';
import { NearestAnchorScrollHook } from './nearest-anchor-scroll-hook';
import { PreserveVisibleAnchorOnResize } from './preserve-visible-anchor-on-resize.directive';
import { ScrollToFragmentOnFirstDataDirective } from './scroll-to-fragment-on-first-data.directive';
import { ScrollToFragmentOnDataChangeDirective } from './scroll-to-fragment-on-data-change.directive';

const rect = (top: number, bottom = top + 30) => ({
  top,
  bottom,
  height: bottom - top,
  left: 0,
  right: 100,
  width: 100,
  x: 0,
  y: top,
  toJSON() {
    return {};
  },
});

function element(id: string, top: number, bottom?: number) {
  const el = document.createElement('div');
  el.id = id;
  el.getBoundingClientRect = () => rect(top, bottom);
  document.body.append(el);
  return el;
}

function renderedElement(id: string, top: number, bottom?: number) {
  const el = element(id, top, bottom);
  Object.defineProperty(el, 'getClientRects', {
    configurable: true,
    value: () => ({ length: 1 }) as DOMRectList,
  });
  return el;
}

function overrideProperty(target: object, key: string, value: unknown) {
  const original = Object.getOwnPropertyDescriptor(target, key);
  Object.defineProperty(target, key, { configurable: true, writable: true, value });
  return () => {
    if (original) Object.defineProperty(target, key, original);
    else Reflect.deleteProperty(target, key);
  };
}

beforeEach(() => {
  document.body.innerHTML = '';
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

type PendingNavigationPhase =
  'canDeactivate' | 'canActivate' | 'canMatch' | 'resolver' | 'loadComponent' | 'loadChildren';

function createNavigationGate() {
  let markStarted!: () => void;
  let complete!: (allowed: boolean) => void;
  const started = new Promise<void>((resolve) => {
    markStarted = resolve;
  });
  const result = new Promise<boolean>((resolve) => {
    complete = resolve;
  });
  return {
    started,
    result,
    start: () => markStarted(),
    complete: (allowed: boolean) => complete(allowed),
  };
}

@Component({ selector: 'fragment-navigation-host', template: '' })
class FragmentNavigationHost {
  readonly fragment = linkedRouteFragment();
}

@Component({
  imports: [MagicScrollDirective, ScrollAnchorDirective],
  template: `<div magicScroll>
    <section id="item-1">
      <textarea id="note" scrollAnchor scrollAnchorVisibility="local"></textarea>
    </section>
    <section id="item-2"></section>
  </div>`,
})
class PublicationDirectiveHost {
  readonly scroll = viewChild.required(MagicScrollDirective);
}

@Component({ template: '<h1>Target</h1>' })
class PendingNavigationTarget {}

@Component({ selector: 'fragment-writer-host', template: '' })
class FragmentWriterHost {
  readonly fragment = linkedRouteFragment();
}

function createNavigation(
  url: string,
  extras: Navigation['extras'] = {},
  trigger: Navigation['trigger'] = 'imperative',
): Navigation {
  const tree = new DefaultUrlSerializer().parse(url);
  return {
    id: 1,
    initialUrl: tree,
    extractedUrl: tree,
    trigger,
    extras,
    previousNavigation: null,
    abort: () => {},
  };
}

function createWriterRouter() {
  const serializer = new DefaultUrlSerializer();
  return {
    currentNavigation: signal<Navigation | null>(null),
    events: new Subject<RouterEvent>(),
    url: '/a?old=1',
    parseUrl: (url: string) => serializer.parse(url),
    serializeUrl: (tree: UrlTree) => serializer.serialize(tree),
    createUrlTree: vi.fn(() => 'tree'),
    navigateByUrl: vi.fn(() => Promise.resolve(true)),
  };
}

function setupWriter(
  initialFragment = 'original',
  canPublish?: (value: string | null | undefined) => boolean,
) {
  const routeFragment = new BehaviorSubject<string | null>(initialFragment);
  const router = createWriterRouter();
  TestBed.configureTestingModule({
    providers: [
      {
        provide: ActivatedRoute,
        useValue: { fragment: routeFragment, snapshot: { fragment: initialFragment } },
      },
      { provide: Router, useValue: router },
    ],
  });
  const fragment = TestBed.runInInjectionContext(() => linkedRouteFragment(canPublish));
  TestBed.tick();
  return { fragment, routeFragment, router };
}

async function setupPendingNavigation(
  phase: PendingNavigationPhase,
  gate: ReturnType<typeof createNavigationGate>,
) {
  const sourceRoute: Route = { path: 'a', component: FragmentNavigationHost };
  const targetRoute: Route = { path: 'b', component: PendingNavigationTarget };
  const wait = () => {
    gate.start();
    return gate.result;
  };

  switch (phase) {
    case 'canDeactivate':
      sourceRoute.canDeactivate = [wait];
      break;
    case 'canActivate':
      targetRoute.canActivate = [wait];
      break;
    case 'canMatch':
      targetRoute.canMatch = [wait];
      break;
    case 'resolver':
      targetRoute.resolve = { result: wait };
      break;
    case 'loadComponent':
      delete targetRoute.component;
      targetRoute.loadComponent = async () => {
        await wait();
        return PendingNavigationTarget;
      };
      break;
    case 'loadChildren':
      delete targetRoute.component;
      targetRoute.loadChildren = async () => {
        await wait();
        return [{ path: '', component: PendingNavigationTarget }];
      };
      break;
  }

  TestBed.configureTestingModule({ providers: [provideRouter([sourceRoute, targetRoute])] });
  const harness = await RouterTestingHarness.create();
  const host = await harness.navigateByUrl('/a#original', FragmentNavigationHost);
  return { harness, host, router: TestBed.inject(Router) };
}

describe('ScrollService', () => {
  it('aligns the exact element inside a bordered scrollport without looking up its ID', () => {
    const service = TestBed.inject(ScrollService);
    element('duplicate', 1000);
    const container = element('scrollport', 100, 600);
    const target = element('duplicate', 147.5);
    container.append(target);
    Object.defineProperties(container, {
      clientTop: { value: 5 },
      clientHeight: { value: 500 },
      scrollHeight: { value: 1000 },
      scrollTop: { value: 200 },
    });
    container.scrollTo = vi.fn();
    const lookup = vi.spyOn(document, 'getElementById');

    expect(service.scrollElement(target, { scrollable: container, displacement: -7.25 })).toBe(
      true,
    );
    expect(container.scrollTo).toHaveBeenCalledWith({ top: 229.75, behavior: 'instant' });
    expect(lookup).not.toHaveBeenCalled();
  });

  it('handles missing targets and applies offsets in a single instant or smooth document scroll', () => {
    const service = TestBed.inject(ScrollService);
    expect(service.scroll('missing')).toBe(false);
    element('target', 200);
    document.documentElement.scrollTo = vi.fn();
    expect(service.scroll('#target')).toBe(true);
    expect(document.documentElement.scrollTo).toHaveBeenCalledWith({
      top: 180,
      behavior: 'instant',
    });
    service.scroll('target', { behavior: 'smooth', topOffset: 8 });
    expect(document.documentElement.scrollTo).toHaveBeenLastCalledWith({
      top: 192,
      behavior: 'smooth',
    });
  });

  it('restores anchor-relative displacement and clamps target scroll within scrollable bounds', () => {
    const service = TestBed.inject(ScrollService);
    const container = element('container', 100, 600);
    Object.defineProperty(container, 'clientHeight', { value: 500, configurable: true });
    Object.defineProperty(container, 'scrollHeight', { value: 2000, configurable: true });
    Object.defineProperty(container, 'scrollTop', {
      value: 400,
      writable: true,
      configurable: true,
    });
    container.scrollTo = vi.fn();

    // Target is currently at top: -100 relative to document, so rect.top = -100.
    // containerTop = 100, topOffset = 20.
    // currentDisplacement = -100 - 100 - 20 = -220.
    // If target displacement is -300: delta = -220 - (-300) = +80.
    // targetScrollTop = 400 + 80 = 480.
    element('card-long', -100, 1100);
    expect(
      service.scroll('card-long', {
        scrollable: container,
        topOffset: 20,
        displacement: -300,
        behavior: 'instant',
      }),
    ).toBe(true);
    expect(container.scrollTo).toHaveBeenCalledWith({
      top: 480,
      behavior: 'instant',
    });

    // Test clamping at top bound (0)
    expect(
      service.scroll('card-long', {
        scrollable: container,
        topOffset: 20,
        displacement: 1000, // Large positive displacement would compute negative scrollTop
      }),
    ).toBe(true);
    expect(container.scrollTo).toHaveBeenLastCalledWith({
      top: 0,
      behavior: 'instant',
    });

    // Test clamping at bottom bound (scrollHeight - clientHeight = 2000 - 500 = 1500)
    expect(
      service.scroll('card-long', {
        scrollable: container,
        topOffset: 20,
        displacement: -5000, // Large negative displacement would exceed maxScrollTop
      }),
    ).toBe(true);
    expect(container.scrollTo).toHaveBeenLastCalledWith({
      top: 1500,
      behavior: 'instant',
    });
  });

  it('corrects instant scroll offsets larger than half a pixel in either direction', () => {
    const service = TestBed.inject(ScrollService);

    for (const delta of [0.875, -0.875]) {
      const container = element(`fractional-container-${delta}`, 100, 600);
      Object.defineProperties(container, {
        clientHeight: { configurable: true, value: 500 },
        scrollHeight: { configurable: true, value: 2000 },
        scrollTop: { configurable: true, writable: true, value: 200 },
      });
      container.scrollTo = vi.fn();
      const target = element(`fractional-target-${delta}`, 120 + delta);

      expect(service.scroll(target.id, { scrollable: container, topOffset: 20 })).toBe(true);
      expect(container.scrollTo).toHaveBeenCalledWith({
        top: 200 + delta,
        behavior: 'instant',
      });
    }
  });

  it('skips redundant scrollTo when container is already aligned within half a pixel', () => {
    const service = TestBed.inject(ScrollService);
    const container = element('container', 100, 600);
    Object.defineProperty(container, 'clientHeight', { value: 500, configurable: true });
    Object.defineProperty(container, 'scrollHeight', { value: 2000, configurable: true });
    Object.defineProperty(container, 'scrollTop', {
      value: 200,
      writable: true,
      configurable: true,
    });
    container.scrollTo = vi.fn();

    // The target is within half a pixel of containerTop (100) + topOffset (20) = 120.
    element('aligned-target', 120.375, 150.375);
    expect(
      service.scroll('aligned-target', {
        scrollable: container,
        topOffset: 20,
      }),
    ).toBe(true);
    expect(container.scrollTo).not.toHaveBeenCalled();
  });

  it('reveals a partially obscured element instantly and returns the actual position', () => {
    const service = TestBed.inject(ScrollService);
    const container = element('reveal-container', 100, 600);
    Object.defineProperty(container, 'clientHeight', { configurable: true, value: 500 });
    Object.defineProperty(container, 'scrollHeight', { configurable: true, value: 2000 });
    Object.defineProperty(container, 'scrollTop', {
      configurable: true,
      writable: true,
      value: 200,
    });
    const scrollTo = vi.fn(() => {
      container.scrollTop = 780;
    });
    container.scrollTo = scrollTo;
    const target = renderedElement('reveal-target', 700, 740);
    target.getBoundingClientRect = () => ({ ...rect(700, 740), height: 0 });

    expect(
      service.revealElement(target, {
        scrollable: container,
        topOffset: 20,
        bottomOffset: 40,
      }),
    ).toEqual({ scrollable: container, scrollTop: 780, moved: true });
    expect(scrollTo).toHaveBeenCalledWith({ top: 780, behavior: 'instant' });
  });

  it('does not move fully visible or area-filling large elements and respects empty viewports', () => {
    const service = TestBed.inject(ScrollService);
    const container = element('reveal-container', 100, 600);
    Object.defineProperty(container, 'clientHeight', { configurable: true, value: 500 });
    Object.defineProperty(container, 'scrollHeight', { configurable: true, value: 2000 });
    Object.defineProperty(container, 'scrollTop', {
      configurable: true,
      writable: true,
      value: 200,
    });
    const scrollTo = vi.fn();
    container.scrollTo = scrollTo;
    const visible = renderedElement('visible-reveal-target', 130, 180);
    const large = renderedElement('large-reveal-target', 100, 700);

    expect(service.revealElement(visible, { scrollable: container, topOffset: 20 })).toEqual({
      scrollable: container,
      scrollTop: 200,
      moved: false,
    });
    expect(service.revealElement(large, { scrollable: container, topOffset: 20 })).toEqual({
      scrollable: container,
      scrollTop: 200,
      moved: false,
    });
    expect(
      service.revealElement(visible, {
        scrollable: container,
        topOffset: 600,
        bottomOffset: 40,
      }),
    ).toEqual({ scrollable: container, scrollTop: 200, moved: false });
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('keeps navigation and saved displacement relative to the inner scrollport', () => {
    const service = TestBed.inject(ScrollService);
    const container = element('bordered-scroll-container', 100, 600);
    Object.defineProperties(container, {
      clientTop: { configurable: true, value: 10 },
      clientHeight: { configurable: true, value: 480 },
      scrollHeight: { configurable: true, value: 2000 },
      scrollTop: { configurable: true, writable: true, value: 200 },
    });
    container.scrollTo = vi.fn();
    element('shifted-target', 165, 225);

    expect(
      service.scroll('shifted-target', { scrollable: container, topOffset: 20, displacement: 5 }),
    ).toBe(true);
    expect(container.scrollTo).toHaveBeenCalledWith({ top: 230, behavior: 'instant' });
  });

  it('uses the inner scrollport edges when deciding whether a target is visible', () => {
    const service = TestBed.inject(ScrollService);
    const container = element('bordered-scroll-container', 100, 600);
    Object.defineProperties(container, {
      clientTop: { configurable: true, value: 10 },
      clientHeight: { configurable: true, value: 480 },
      scrollHeight: { configurable: true, value: 2000 },
      scrollTop: { configurable: true, writable: true, value: 200 },
    });
    const scrollTo = vi.fn();
    container.scrollTo = scrollTo;
    element('target-behind-border', 105, 135);
    element('target-inside-viewport', 112, 142);

    expect(
      service.scroll('target-behind-border', {
        scrollable: container,
        topOffset: 0,
        ignoreWhenInView: 'top',
      }),
    ).toBe(true);
    expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 195, behavior: 'instant' });
    expect(
      service.scroll('target-inside-viewport', {
        scrollable: container,
        topOffset: 0,
        ignoreWhenInView: 'top',
      }),
    ).toBe(false);
    expect(scrollTo).toHaveBeenCalledTimes(1);
  });

  it('uses the inner scrollport bottom when revealing a target near its lower edge', () => {
    const service = TestBed.inject(ScrollService);
    const container = element('bordered-reveal-container', 100, 600);
    Object.defineProperties(container, {
      clientTop: { configurable: true, value: 10 },
      clientHeight: { configurable: true, value: 480 },
      scrollHeight: { configurable: true, value: 2000 },
      scrollTop: { configurable: true, writable: true, value: 200 },
    });
    const scrollTo = vi.fn(() => {
      container.scrollTop = 630;
    });
    container.scrollTo = scrollTo;
    const target = renderedElement('target-behind-bottom-border', 560, 595);

    expect(service.revealElement(target, { scrollable: container })).toEqual({
      scrollable: container,
      scrollTop: 630,
      moved: true,
    });
    expect(scrollTo).toHaveBeenCalledWith({ top: 630, behavior: 'instant' });
  });

  it('aligns oversized targets when they do not fill the usable area and reports clamped no-ops', () => {
    const service = TestBed.inject(ScrollService);
    const container = element('reveal-container', 100, 600);
    Object.defineProperty(container, 'clientHeight', { configurable: true, value: 500 });
    Object.defineProperty(container, 'scrollHeight', { configurable: true, value: 1500 });
    Object.defineProperty(container, 'scrollTop', {
      configurable: true,
      writable: true,
      value: 200,
    });
    const scrollTo = vi.fn(() => {
      container.scrollTop = 580;
    });
    container.scrollTo = scrollTo;
    const oversized = renderedElement('oversized-reveal-target', 500, 1100);

    expect(service.revealElement(oversized, { scrollable: container, topOffset: 20 })).toEqual({
      scrollable: container,
      scrollTop: 580,
      moved: true,
    });
    expect(scrollTo).toHaveBeenCalledWith({ top: 580, behavior: 'instant' });

    container.scrollTop = 1000;
    scrollTo.mockClear();
    const beyondLimit = renderedElement('limited-reveal-target', 1700, 1750);
    expect(service.revealElement(beyondLimit, { scrollable: container, topOffset: 20 })).toEqual({
      scrollable: container,
      scrollTop: 1000,
      moved: false,
    });
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('uses the document scrolling element and viewport coordinates with default offsets', () => {
    const service = TestBed.inject(ScrollService);
    const root = document.documentElement;
    const restoreRootHeight = overrideProperty(root, 'clientHeight', 500);
    const restoreRootScrollHeight = overrideProperty(root, 'scrollHeight', 1500);
    const restoreRootScrollTop = overrideProperty(root, 'scrollTop', 0);
    const rootScrollTo = vi.fn(() => {
      root.scrollTop = 680;
    });
    const restoreRootScrollTo = overrideProperty(root, 'scrollTo', rootScrollTo);
    const restoreScrollingElement = overrideProperty(document, 'scrollingElement', root);

    try {
      const target = renderedElement('document-reveal-target', 700, 740);
      expect(service.revealElement(target, { bottomOffset: 40 })).toEqual({
        scrollable: root,
        scrollTop: 680,
        moved: true,
      });
      expect(rootScrollTo).toHaveBeenCalledWith({ top: 680, behavior: 'instant' });

      restoreScrollingElement();
      const restoreBodyScrollHeight = overrideProperty(document.body, 'scrollHeight', 2000);
      const restoreBodyScrollTop = overrideProperty(document.body, 'scrollTop', 0);
      const bodyScrollTo = vi.fn(() => {
        document.body.scrollTop = 680;
      });
      const restoreBodyScrollTo = overrideProperty(document.body, 'scrollTo', bodyScrollTo);
      const restoreBodyScrollingElement = overrideProperty(
        document,
        'scrollingElement',
        document.body,
      );
      try {
        const bodyTarget = renderedElement('body-reveal-target', 700, 740);
        expect(service.revealElement(bodyTarget)).toEqual({
          scrollable: document.body,
          scrollTop: 680,
          moved: true,
        });
        expect(bodyScrollTo).toHaveBeenCalledWith({ top: 680, behavior: 'instant' });
      } finally {
        restoreBodyScrollingElement();
        restoreBodyScrollTo();
        restoreBodyScrollTop();
        restoreBodyScrollHeight();
      }

      const restoreNullScrollingElement = overrideProperty(document, 'scrollingElement', null);
      try {
        root.scrollTop = 0;
        rootScrollTo.mockClear();
        rootScrollTo.mockImplementation(() => {
          root.scrollTop = 780;
        });
        const fallbackTarget = renderedElement('fallback-root-target', 800, 840);
        expect(service.revealElement(fallbackTarget)).toEqual({
          scrollable: root,
          scrollTop: 780,
          moved: true,
        });
        expect(rootScrollTo).toHaveBeenCalledWith({ top: 780, behavior: 'instant' });
      } finally {
        restoreNullScrollingElement();
      }
    } finally {
      restoreScrollingElement();
      restoreRootScrollTo();
      restoreRootScrollTop();
      restoreRootScrollHeight();
      restoreRootHeight();
    }
  });

  it('reports no movement when the browser does not reach the requested position', () => {
    const service = TestBed.inject(ScrollService);
    const container = element('unmoving-container', 100, 600);
    Object.defineProperty(container, 'clientHeight', { configurable: true, value: 500 });
    Object.defineProperty(container, 'scrollHeight', { configurable: true, value: 2000 });
    Object.defineProperty(container, 'scrollTop', {
      configurable: true,
      writable: true,
      value: 200,
    });
    const scrollTo = vi.fn();
    container.scrollTo = scrollTo;
    const target = renderedElement('unmoving-target', 700, 740);

    expect(service.revealElement(target, { scrollable: container, topOffset: 20 })).toEqual({
      scrollable: container,
      scrollTop: 200,
      moved: false,
    });
    expect(scrollTo).toHaveBeenCalledWith({ top: 780, behavior: 'instant' });
  });

  it('rejects disconnected, foreign, hidden, and non-rendered targets and is SSR-safe', () => {
    const service = TestBed.inject(ScrollService);
    const disconnected = document.createElement('div');
    const foreignDocument = document.implementation.createHTMLDocument();
    const foreign = foreignDocument.createElement('div');
    foreignDocument.body.append(foreign);
    const noLayout = element('no-layout-reveal-target', 100);
    const displayNone = renderedElement('display-none-reveal-target', 100);
    displayNone.style.display = 'none';
    const visibilityHidden = renderedElement('hidden-reveal-target', 100);
    visibilityHidden.style.visibility = 'hidden';
    const visibilityCollapse = renderedElement('collapsed-reveal-target', 100);
    visibilityCollapse.style.visibility = 'collapse';

    expect(service.revealElement(disconnected)).toBeUndefined();
    expect(service.revealElement(foreign)).toBeUndefined();
    expect(service.revealElement(noLayout)).toBeUndefined();
    expect(service.revealElement(displayNone)).toBeUndefined();
    expect(service.revealElement(visibilityHidden)).toBeUndefined();
    expect(service.revealElement(visibilityCollapse)).toBeUndefined();

    const restoreDefaultView = overrideProperty(document, 'defaultView', null);
    try {
      expect(service.revealElement(displayNone)).toBeUndefined();
    } finally {
      restoreDefaultView();
    }
  });
  it.each([
    ['none', 120, 180, true],
    ['top', 120, 180, false],
    ['top', 109.5, 180, false],
    ['top', 80, 180, true],
    ['top', 700, 730, true],
    ['full', 120, 180, false],
    ['full', 120, 700, true],
    ['full', 80, 180, true],
    ['always', 80, 180, false],
    ['always', 120, 700, false],
    ['always', 80, 700, true],
    ['always', 20, 80, true],
  ] as const)('visibility %s (%i,%i)', (mode, top, bottom, expected) => {
    const container = element('container', 100, 600);
    Object.defineProperty(container, 'clientHeight', { value: 500 });
    container.scrollTo = vi.fn();
    const el = element('target', top, bottom);
    el.scrollIntoView = vi.fn();
    expect(
      TestBed.inject(ScrollService).scroll('target', {
        scrollable: container,
        ignoreWhenInView: mode,
        topOffset: 10,
      }),
    ).toBe(expected);
  });
});
it('measures header height and handles absent headers', () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  expect(injectedHeaderHeight('.missing', document)).toBe(0);
  element('header', 10, 70);
  expect(injectedHeaderHeight('#header', document)).toBe(60);
});
it('finds the nearest auto or scroll ancestor, including injection and missing parents', () => {
  const outer = element('outer', 0);
  outer.style.overflowY = 'auto';
  const middle = document.createElement('div');
  const child = document.createElement('div');
  outer.append(middle);
  middle.append(child);
  expect(injectScrollableParentElement(child)).toBe(outer);
  middle.style.overflowY = 'scroll';
  expect(injectScrollableParentElement(child)).toBe(middle);
  TestBed.configureTestingModule({
    providers: [{ provide: ElementRef, useValue: new ElementRef(child) }],
  });
  expect(TestBed.runInInjectionContext(() => injectScrollableParentElement())).toBe(middle);
  expect(injectScrollableParentElement(outer)).toBeUndefined();
  expect(injectScrollableParentElement(document.createElement('div'))).toBeUndefined();
});
it('selects visible anchors with defaults, prefixes, header offsets and container coordinates', () => {
  TestBed.configureTestingModule({ providers: [NearestAnchorProvider] });
  const provider = TestBed.inject(NearestAnchorProvider);
  expect(provider.getNearestAnchor()).toBeUndefined();
  const a = element('a', 80, 110),
    b = element('b', 40, 70),
    c = element('c', -10, 20);
  // Under hybrid model, b and a are fully contained in [0, 768]; topmost is b
  expect(provider.getNearestAnchor()).toBe('b');
  element('far', 200, 230);
  expect(provider.getNearestAnchor()).toBe('b');
  // With headerOffset: 60, topBoundary is 60. b (40..70) is obscured/not fully contained. a (80..110) is fully contained.
  expect(provider.getNearestAnchor({ headerOffset: 60 })).toBe('a');
  element('header', 0, 50);
  // With header 50px, boundary is 50. a (80..110) is fully contained and selected.
  expect(
    provider.getNearestAnchor({ selector: '[id="a"], [id="b"]', headerSelector: '#header' }),
  ).toBe('a');
  const container = element('container', 100, 400);
  Object.defineProperty(container, 'clientTop', { configurable: true, value: 0 });
  Object.defineProperty(container, 'clientHeight', { configurable: true, value: 300 });
  container.style.overflowY = 'auto';
  const host = document.createElement('div');
  container.append(host);
  host.append(a, b, c);
  // In container [100, 400]: a (80..110), b (40..70), c (-10..20) are none fully contained. Reading line picks a (top 80 <= 100).
  expect(provider.getNearestAnchor({ hostElement: host })).toBe('a');
  // Move a to 110..140: a is now fully contained in container [100, 400].
  a.getBoundingClientRect = () => rect(110, 140);
  expect(provider.getNearestAnchor({ hostElement: host })).toBe('a');
});

it('selects anchors below a sticky header using the inner scrollport boundaries', () => {
  TestBed.configureTestingModule({ providers: [NearestAnchorProvider] });
  const provider = TestBed.inject(NearestAnchorProvider);
  element('sticky-header', 0, 40);
  const container = element('framed-scrollport', 100, 400);
  Object.defineProperty(container, 'clientTop', { configurable: true, value: 10 });
  Object.defineProperty(container, 'clientHeight', { configurable: true, value: 280 });
  container.style.overflowY = 'auto';
  const host = document.createElement('div');
  const underHeader = element('under-header', 145, 175);
  const visible = element('visible', 160, 190);
  container.append(host);
  host.append(underHeader, visible);

  expect(provider.getNearestAnchor({ hostElement: host, headerSelector: '#sticky-header' })).toBe(
    visible.id,
  );
});

it('does not promote an anchor clipped by the inner scrollport bottom over the active anchor', () => {
  TestBed.configureTestingModule({ providers: [NearestAnchorProvider] });
  const provider = TestBed.inject(NearestAnchorProvider);
  const container = element('bottom-framed-scrollport', 100, 400);
  Object.defineProperty(container, 'clientTop', { configurable: true, value: 10 });
  Object.defineProperty(container, 'clientHeight', { configurable: true, value: 240 });
  container.style.overflowY = 'auto';
  const host = document.createElement('div');
  const active = element('active', 90, 360);
  const clipped = element('bottom-clipped', 340, 370);
  container.append(host);
  host.append(active, clipped);

  expect(provider.getNearestAnchor({ hostElement: host })).toBe(active.id);
});

it('prioritizes fully contained sections over partially visible preceding sections (full containment elevation)', () => {
  TestBed.configureTestingModule({ providers: [NearestAnchorProvider] });
  const provider = TestBed.inject(NearestAnchorProvider);

  // sec1 is partially scrolled past top (tail is visible [0..100])
  // sec2 is 100% visible inside viewport [0..768] (top 120, bottom 320)
  element('sec-1', -300, 100);
  element('sec-2', 120, 320);

  expect(provider.getNearestAnchor()).toBe('sec-2');
});

it.each([0, 0.75])('chooses the first overlapping card at a %s px row offset', (offset) => {
  TestBed.configureTestingModule({ providers: [NearestAnchorProvider] });
  const provider = TestBed.inject(NearestAnchorProvider);
  const first = element('card-first', 0);
  const second = element('card-second', 0);
  const next = element('card-next', 0);
  let shift = 0;
  const measure = vi
    .spyOn(first, 'getBoundingClientRect')
    .mockImplementation(() => rect(30 + offset - shift, 830 - shift));
  second.getBoundingClientRect = () => ({ ...rect(30 - shift, 80 - shift), left: 120, right: 220 });
  next.getBoundingClientRect = () => rect(850 - shift, 950 - shift);

  expect(provider.getNearestAnchor()).toBe('card-first');
  expect(measure).toHaveBeenCalledTimes(1);
  shift = 200; // The first row has passed the reading line; its tall card still overlaps.
  expect(provider.getNearestAnchor()).toBe('card-next'); // A later fully contained row wins.
  shift = 100;
  next.getBoundingClientRect = () => rect(1000 - shift, 1100 - shift);
  expect(provider.getNearestAnchor()).toBe('card-first');
  shift = 0;
  expect(provider.getNearestAnchor()).toBe('card-first');
});

it('does not chain row tolerance or treat overlapping and nested anchors as row siblings', () => {
  TestBed.configureTestingModule({ providers: [NearestAnchorProvider] });
  const provider = TestBed.inject(NearestAnchorProvider);
  const outside = element('outside', 0);
  const host = element('grid', 0);
  const far = element('card-far', 0);
  const overlapping = element('card-overlapping', 20.5);
  const parent = element('card-parent', 20.6, 900);
  const nested = element('card-nested', 0);
  const seed = element('card-seed', 20);
  far.getBoundingClientRect = () => ({ ...rect(21.5), left: 400, right: 500 });
  nested.getBoundingClientRect = () => ({ ...rect(20.7), left: 260, right: 360 });
  parent.append(seed);
  host.append(far, overlapping, nested, parent);
  expect(provider.getNearestAnchor()).toBe(outside.id);
  expect(provider.getNearestAnchor({ hostElement: host })).toBe(nested.id);
  parent.insertBefore(nested, seed);
  expect(provider.getNearestAnchor({ hostElement: host, anchors: [seed, nested] })).toBe(nested.id);
  nested.append(seed);
  expect(provider.getNearestAnchor({ hostElement: host, anchors: [nested, seed] })).toBe(seed.id);
});

it('does not extend the row past one pixel when the fully contained seed is in the middle', () => {
  TestBed.configureTestingModule({ providers: [NearestAnchorProvider] });
  const provider = TestBed.inject(NearestAnchorProvider);
  const lower = element('lower', 21.5, 900);
  const upper = element('upper', 0);
  const seed = element('seed', 0);
  upper.getBoundingClientRect = () => ({ ...rect(20, 900), left: 240, right: 340 });
  seed.getBoundingClientRect = () => ({ ...rect(20.75), left: 120, right: 220 });
  expect(provider.getNearestAnchor({ anchors: [lower, upper, seed] })).toBe(upper.id);
});

it('selects the topmost fully contained section when multiple sections are completely visible', () => {
  TestBed.configureTestingModule({ providers: [NearestAnchorProvider] });
  const provider = TestBed.inject(NearestAnchorProvider);

  element('sec-1', -200, 50); // partially above
  element('sec-2', 80, 200); // fully contained
  element('sec-3', 250, 400); // fully contained
  element('sec-4', 450, 600); // fully contained

  // Among sec-2, sec-3, sec-4 (all fully contained), sec-2 has smallest top
  expect(provider.getNearestAnchor()).toBe('sec-2');
});

it('falls back to reading-line position when no section is fully contained (tall sections exceeding viewport)', () => {
  TestBed.configureTestingModule({ providers: [NearestAnchorProvider] });
  const provider = TestBed.inject(NearestAnchorProvider);

  // Both sections are taller than viewport (height 1400 > 768)
  element('sec-1', -400, 1000);
  element('sec-2', 1000, 2400);

  // sec1 crosses reading line (top -400 <= 0 + 1) and neither is fully contained
  expect(provider.getNearestAnchor()).toBe('sec-1');
});

it('selects the first anchor when no anchor has crossed the boundary yet and none is fully contained', () => {
  TestBed.configureTestingModule({ providers: [NearestAnchorProvider] });
  const provider = TestBed.inject(NearestAnchorProvider);

  // Viewport is [0, 768], topBoundary is 0, bottomBoundary is 768.
  // Both anchors start below triggerLine (top > 1) and extend beyond bottomBoundary (bottom > 769), so neither is fully contained or passed.
  // We place sec-2 before sec-1 and sec-3 after to exercise both branches of reduce.
  element('sec-2', 300, 1200);
  element('sec-1', 100, 1000);
  element('sec-3', 500, 1400);

  expect(provider.getNearestAnchor()).toBe('sec-1');
});

it('falls back to documentElement clientHeight when defaultView is null', () => {
  TestBed.configureTestingModule({ providers: [NearestAnchorProvider] });
  const provider = TestBed.inject(NearestAnchorProvider);

  element('sec-1', 0, 100);
  const spy = vi.spyOn(document, 'defaultView', 'get').mockReturnValue(null);
  expect(provider.getNearestAnchor()).toBe('sec-1');
  spy.mockRestore();
});

it('respects sticky headers and offsets when evaluating full containment', () => {
  TestBed.configureTestingModule({ providers: [NearestAnchorProvider] });
  const provider = TestBed.inject(NearestAnchorProvider);

  element('header', 0, 80); // 80px sticky header
  element('sec-1', 40, 140); // top 40 is behind header (< 80 + 20 offset)
  element('sec-2', 110, 250); // top 110, bottom 250 -> fully contained below header

  expect(
    provider.getNearestAnchor({
      headerSelector: '#header',
      headerOffset: 20,
    }),
  ).toBe('sec-2');
});

it('evaluates full containment within scrollable container boundaries', () => {
  TestBed.configureTestingModule({ providers: [NearestAnchorProvider] });
  const provider = TestBed.inject(NearestAnchorProvider);

  const container = element('container', 100, 500);
  Object.defineProperty(container, 'clientTop', { configurable: true, value: 0 });
  Object.defineProperty(container, 'clientHeight', { configurable: true, value: 400 });
  container.style.overflowY = 'auto';
  const host = document.createElement('div');
  container.append(host);

  const sec1 = element('sec-1', 50, 180); // top 50 < container top 100 (partially above)
  const sec2 = element('sec-2', 150, 300); // fully contained in [100, 500]
  host.append(sec1, sec2);

  expect(provider.getNearestAnchor({ hostElement: host })).toBe('sec-2');
});

it('adjusts the bottom boundary when bottomOffset is specified', () => {
  TestBed.configureTestingModule({ providers: [NearestAnchorProvider] });
  const provider = TestBed.inject(NearestAnchorProvider);

  // Document viewport is [0, 768]
  element('sec-1', -100, 200); // top -100 (partially above)
  element('sec-2', 600, 750); // top 600, bottom 750 (inside [0, 768])

  // Without bottomOffset, sec-2 is fully contained in [0, 768] and wins
  expect(provider.getNearestAnchor()).toBe('sec-2');

  // With bottomOffset: 100, bottomBoundary becomes 768 - 100 = 668.
  // sec-2 (bottom 750) is no longer fully contained in [0, 668], so sec-1 (reading line top <= 0) wins
  expect(provider.getNearestAnchor({ bottomOffset: 100 })).toBe('sec-1');
});

it('applies bottomOffset within scrollable containers', () => {
  TestBed.configureTestingModule({ providers: [NearestAnchorProvider] });
  const provider = TestBed.inject(NearestAnchorProvider);

  const container = element('container', 100, 500);
  Object.defineProperty(container, 'clientTop', { configurable: true, value: 0 });
  Object.defineProperty(container, 'clientHeight', { configurable: true, value: 400 });
  container.style.overflowY = 'auto';
  const host = document.createElement('div');
  container.append(host);

  const sec1 = element('sec-1', 50, 200);
  const sec2 = element('sec-2', 380, 480);
  host.append(sec1, sec2);

  // In container [100, 500]: sec-2 is fully contained
  expect(provider.getNearestAnchor({ hostElement: host })).toBe('sec-2');

  // With bottomOffset: 50, container bottomBoundary is 500 - 50 = 450.
  // sec-2 (bottom 480 > 450) is excluded from full containment, falling back to sec-1
  expect(provider.getNearestAnchor({ hostElement: host, bottomOffset: 50 })).toBe('sec-1');
});

it('clamps negative bottomOffset so off-screen anchors below viewport are not treated as contained', () => {
  TestBed.configureTestingModule({ providers: [NearestAnchorProvider] });
  const provider = TestBed.inject(NearestAnchorProvider);

  // Document viewport is [0, 768]
  element('sec-1', -100, 200); // partially visible, crossed triggerLine (0)
  element('sec-2', 800, 850); // completely below viewport

  // Negative bottomOffset should be clamped to 0, keeping bottomBoundary at 768.
  // sec-2 (bottom 850 > 768) must not be treated as fully contained.
  expect(provider.getNearestAnchor({ bottomOffset: -100 })).toBe('sec-1');
});

it('clamps bottomOffset when offset exceeds available height so bottomBoundary does not fall below topBoundary', () => {
  TestBed.configureTestingModule({ providers: [NearestAnchorProvider] });
  const provider = TestBed.inject(NearestAnchorProvider);

  const container = element('container', 100, 500); // top 100, bottom 500 (height 400)
  Object.defineProperty(container, 'clientTop', { configurable: true, value: 0 });
  Object.defineProperty(container, 'clientHeight', { configurable: true, value: 400 });
  container.style.overflowY = 'auto';
  const host = document.createElement('div');
  container.append(host);

  const sec1 = element('sec-1', 50, 300);
  const sec2 = element('sec-2', 140, 600);
  host.append(sec1, sec2);

  // topBoundary = 100 + 50 (headerOffset) = 150
  // bottomOffset = 600 (exceeds container height 400).
  // Clamped bottomBoundary = max(150, 500 - 600) = 150.
  // triggerLine = 150 + (150 - 150) * 0.5 = 150.
  // sec-2 top 140 <= 150, so sec-2 crossed the trigger line and wins.
  expect(
    provider.getNearestAnchor({
      hostElement: host,
      headerOffset: 50,
      bottomOffset: 600,
      activationThreshold: 0.5,
    }),
  ).toBe('sec-2');
});

it('applies activationThreshold to shift the trigger line relative to the reading area', () => {
  TestBed.configureTestingModule({ providers: [NearestAnchorProvider] });
  const provider = TestBed.inject(NearestAnchorProvider);

  // Document viewport is [0, 768]
  const sec1 = element('section-1', -200, 800);
  const sec2 = element('section-2', 400, 1400);

  // With default threshold (0), trigger line is 0. sec2 top 400 > 0, so sec1 wins
  expect(provider.getNearestAnchor()).toBe('section-1');

  // With activationThreshold: 0.5, triggerLine = 0 + (768 - 0) * 0.5 = 384.
  // sec2 top 400 > 384 -> sec1 is still active
  expect(provider.getNearestAnchor({ activationThreshold: 0.5 })).toBe('section-1');

  // When sec2 scrolls up to top 350 (<= 384): sec2 crosses the 50% trigger line and becomes active
  sec1.getBoundingClientRect = () => rect(-250, 750);
  sec2.getBoundingClientRect = () => rect(350, 1350);
  expect(provider.getNearestAnchor({ activationThreshold: 0.5 })).toBe('section-2');
});

it('applies activationThreshold combined with container bounds, header offset, and bottom offset', () => {
  TestBed.configureTestingModule({ providers: [NearestAnchorProvider] });
  const provider = TestBed.inject(NearestAnchorProvider);

  const container = element('container', 100, 600); // top 100, bottom 600
  Object.defineProperty(container, 'clientTop', { configurable: true, value: 0 });
  Object.defineProperty(container, 'clientHeight', { configurable: true, value: 500 });
  container.style.overflowY = 'auto';
  const host = document.createElement('div');
  container.append(host);

  const sec1 = element('sec-1', 50, 1000);
  const sec2 = element('sec-2', 300, 1500);
  host.append(sec1, sec2);

  // topBoundary = 100 + 20 (headerOffset) = 120
  // bottomBoundary = 600 - 80 (bottomOffset) = 520
  // visible reading area = 520 - 120 = 400
  // triggerLine = 120 + 400 * 0.25 = 220
  // sec2 top 300 > 220 -> sec1 active
  expect(
    provider.getNearestAnchor({
      hostElement: host,
      headerOffset: 20,
      bottomOffset: 80,
      activationThreshold: 0.25,
    }),
  ).toBe('sec-1');

  // Scroll sec2 to top 200 (<= 220) -> sec2 becomes active
  sec2.getBoundingClientRect = () => rect(200, 1400);
  expect(
    provider.getNearestAnchor({
      hostElement: host,
      headerOffset: 20,
      bottomOffset: 80,
      activationThreshold: 0.25,
    }),
  ).toBe('sec-2');
});

it('keeps the active section while scrolling through a long section until the next section crosses the activation boundary', () => {
  TestBed.configureTestingModule({ providers: [NearestAnchorProvider] });
  const provider = TestBed.inject(NearestAnchorProvider);
  const sec1 = element('section-1', 0, 1000),
    sec2 = element('section-2', 1000, 2000),
    sec3 = element('section-3', 2000, 3000);

  // At top: section-1 is active
  expect(provider.getNearestAnchor()).toBe('section-1');

  // Scrolled 400px down: section-1 heading is above top (-400), section-2 is at +600 (not crossed yet)
  sec1.getBoundingClientRect = () => rect(-400, 600);
  sec2.getBoundingClientRect = () => rect(600, 1600);
  sec3.getBoundingClientRect = () => rect(1600, 2600);
  expect(provider.getNearestAnchor()).toBe('section-1');

  // Scrolled further: section-2 reaches boundary (0)
  sec1.getBoundingClientRect = () => rect(-1000, 0);
  sec2.getBoundingClientRect = () => rect(0, 1000);
  sec3.getBoundingClientRect = () => rect(1000, 2000);
  expect(provider.getNearestAnchor()).toBe('section-2');

  // Scrolled into section-2: section-2 heading is at -300, section-3 is at +700
  sec1.getBoundingClientRect = () => rect(-1300, -300);
  sec2.getBoundingClientRect = () => rect(-300, 700);
  sec3.getBoundingClientRect = () => rect(700, 1700);
  expect(provider.getNearestAnchor()).toBe('section-2');

  // Scrolling backwards up: section-2 heading goes back below top (+100)
  sec1.getBoundingClientRect = () => rect(-900, 100);
  sec2.getBoundingClientRect = () => rect(100, 1100);
  sec3.getBoundingClientRect = () => rect(1100, 2100);
  expect(provider.getNearestAnchor()).toBe('section-1');
});

describe('route fragment', () => {
  it.each([
    'canDeactivate',
    'canActivate',
    'canMatch',
    'resolver',
    'loadComponent',
    'loadChildren',
  ] as const)('does not cancel a user navigation waiting in %s', async (phase) => {
    const gate = createNavigationGate();
    const { harness, host, router } = await setupPendingNavigation(phase, gate);
    const cancellations: NavigationCancel[] = [];
    router.events.subscribe((event) => {
      if (event instanceof NavigationCancel) cancellations.push(event);
    });

    const navigation = router.navigateByUrl('/b');
    await gate.started;
    host.fragment.set('during-navigation');
    TestBed.tick();
    gate.complete(true);
    await navigation;
    await harness.fixture.whenStable();

    expect(router.url).toBe('/b');
    expect(cancellations).toHaveLength(0);
  });

  it('re-publishes after an actual CanDeactivate cancellation', async () => {
    const gate = createNavigationGate();
    const { harness, host, router } = await setupPendingNavigation('canDeactivate', gate);
    const canceledNavigation = firstValueFrom(
      router.events.pipe(
        filter((event): event is NavigationCancel => event instanceof NavigationCancel),
      ),
    );
    const fragmentNavigation = firstValueFrom(
      router.events.pipe(
        filter(
          (event): event is NavigationEnd =>
            event instanceof NavigationEnd && event.urlAfterRedirects === '/a#after-cancel',
        ),
      ),
    );
    const navigation = router.navigateByUrl('/b');
    await gate.started;
    host.fragment.set('after-cancel');
    TestBed.tick();
    gate.complete(false);

    expect(await navigation).toBe(false);
    await canceledNavigation;
    await fragmentNavigation;
    await harness.fixture.whenStable();

    expect(router.url).toBe('/a#after-cancel');
  });

  it('does not supersede the navigation started by a guard redirect', async () => {
    const redirectGate = createNavigationGate();
    const targetGate = createNavigationGate();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'a', component: FragmentNavigationHost },
          {
            path: 'b',
            component: PendingNavigationTarget,
            canActivate: [
              () => {
                const router = inject(Router);
                redirectGate.start();
                return redirectGate.result.then(() => router.parseUrl('/c'));
              },
            ],
          },
          {
            path: 'c',
            component: PendingNavigationTarget,
            canActivate: [
              () => {
                targetGate.start();
                return targetGate.result;
              },
            ],
          },
        ]),
      ],
    });
    const harness = await RouterTestingHarness.create();
    const host = await harness.navigateByUrl('/a#original', FragmentNavigationHost);
    const router = TestBed.inject(Router);
    const cancellations: NavigationCancel[] = [];
    router.events.subscribe((event) => {
      if (event instanceof NavigationCancel) cancellations.push(event);
    });

    const navigation = router.navigateByUrl('/b');
    await redirectGate.started;
    host.fragment.set('during-redirect');
    TestBed.tick();
    redirectGate.complete(true);
    await targetGate.started;
    await Promise.resolve();
    targetGate.complete(true);
    await navigation;
    await harness.fixture.whenStable();

    expect(router.url).toBe('/c');
    expect(cancellations.map((event) => event.code)).toEqual([NavigationCancellationCode.Redirect]);
  });

  it('starts the deferred same-path fragment navigation after the real query navigation ends', async () => {
    const gate = createNavigationGate();
    let waitForQueryChange = false;
    const sourceRoute: Route = {
      path: 'a',
      component: FragmentNavigationHost,
      runGuardsAndResolvers: 'always',
      canActivate: [
        () => {
          if (!waitForQueryChange) return true;
          gate.start();
          return gate.result;
        },
      ],
    };
    TestBed.configureTestingModule({ providers: [provideRouter([sourceRoute])] });
    const harness = await RouterTestingHarness.create();
    const host = await harness.navigateByUrl('/a?before=1#original', FragmentNavigationHost);
    const router = TestBed.inject(Router);
    const events: AngularRouterEvent[] = [];
    router.events.subscribe((event) => events.push(event));
    const fragmentNavigation = firstValueFrom(
      router.events.pipe(
        filter(
          (event): event is NavigationEnd =>
            event instanceof NavigationEnd && event.urlAfterRedirects === '/a?after=2#after-query',
        ),
      ),
    );

    waitForQueryChange = true;
    const queryNavigation = router.navigateByUrl('/a?after=2#original');
    await gate.started;
    host.fragment.set('after-query');
    TestBed.tick();
    gate.complete(true);
    await queryNavigation;
    await fragmentNavigation;
    await harness.fixture.whenStable();

    const userNavigationEnd = events.findIndex(
      (event) =>
        event instanceof NavigationEnd && event.urlAfterRedirects === '/a?after=2#original',
    );
    const fragmentNavigationStart = events.findIndex(
      (event) => event instanceof NavigationStart && event.url === '/a?after=2#after-query',
    );
    expect(router.url).toBe('/a?after=2#after-query');
    expect(fragmentNavigationStart).toBeGreaterThan(userNavigationEnd);
    expect(events.some((event) => event instanceof NavigationCancel)).toBe(false);
  });

  it.each([
    { target: 'item-2', fragment: 'item-2' },
    { target: 'note', fragment: 'item-1' },
  ])('classifies scrollTo($target) at the real NavigationStart', async ({ target, fragment }) => {
    TestBed.configureTestingModule({
      providers: [provideRouter([{ path: 'a', component: PublicationDirectiveHost }])],
    });
    const harness = await RouterTestingHarness.create();
    const host = await harness.navigateByUrl('/a#original', PublicationDirectiveHost);
    const router = TestBed.inject(Router);
    const starts: boolean[] = [];
    const subscription = router.events.subscribe((event) => {
      if (event instanceof NavigationStart) {
        starts.push(isMagicScrollPublication(router.currentNavigation()));
      }
    });
    const settled = firstValueFrom(
      router.events.pipe(
        filter(
          (event): event is NavigationEnd =>
            event instanceof NavigationEnd && event.urlAfterRedirects === `/a#${fragment}`,
        ),
      ),
    );

    expect(host.scroll().scrollTo(target, { behavior: 'instant' })).toBe(true);
    TestBed.tick();
    await settled;
    await harness.fixture.whenStable();
    subscription.unsubscribe();

    expect(starts).toEqual([true]);
    expect(router.url).toBe(`/a#${fragment}`);
  });

  it.each(
    (() => {
      const marker = Object.freeze({ __ngx_magic_scroll_origin: 'scroll-spy' });
      const foreign = Object.freeze({ __ngx_magic_scroll_origin: 'application' });
      const replacement = {
        info: marker,
        state: marker,
        replaceUrl: true,
      } satisfies Navigation['extras'];
      return [
        { name: 'missing navigation', navigation: undefined, expected: false },
        { name: 'null navigation', navigation: null, expected: false },
        {
          name: 'matching imperative replacement',
          navigation: createNavigation('/a#chapter', replacement),
          expected: true,
        },
        {
          name: 'explicitly disabled skip-location option',
          navigation: createNavigation('/a#chapter', { ...replacement, skipLocationChange: false }),
          expected: true,
        },
        {
          name: 'missing extras markers',
          navigation: createNavigation('/a#chapter'),
          expected: false,
        },
        {
          name: 'info marker only',
          navigation: createNavigation('/a#chapter', { info: marker, replaceUrl: true }),
          expected: false,
        },
        {
          name: 'state marker only',
          navigation: createNavigation('/a#chapter', { state: marker, replaceUrl: true }),
          expected: false,
        },
        {
          name: 'mismatched markers',
          navigation: createNavigation('/a#chapter', { ...replacement, state: foreign }),
          expected: false,
        },
        {
          name: 'foreign markers',
          navigation: createNavigation('/a#chapter', {
            info: foreign,
            state: foreign,
            replaceUrl: true,
          }),
          expected: false,
        },
        {
          name: 'copied state on an app replacement',
          navigation: createNavigation('/a#chapter', { state: marker, replaceUrl: true }),
          expected: false,
        },
        {
          name: 'app push with both markers',
          navigation: createNavigation('/a#chapter', { ...replacement, replaceUrl: false }),
          expected: false,
        },
        {
          name: 'skip-location replacement',
          navigation: createNavigation('/a#chapter', { ...replacement, skipLocationChange: true }),
          expected: false,
        },
        {
          name: 'popstate with old markers',
          navigation: createNavigation('/a#chapter', replacement, 'popstate'),
          expected: false,
        },
        {
          name: 'hashchange with old markers',
          navigation: createNavigation('/a#chapter', replacement, 'hashchange'),
          expected: false,
        },
        {
          name: 'non-imperative trigger takes precedence over marker fields',
          navigation: createNavigation(
            '/a#chapter',
            {
              get replaceUrl(): boolean {
                throw new Error('extras must not be inspected for a non-imperative trigger');
              },
            },
            'popstate',
          ),
          expected: false,
        },
      ] satisfies readonly {
        readonly name: string;
        readonly navigation: Navigation | null | undefined;
        readonly expected: boolean;
      }[];
    })(),
  )('classifies $name', ({ navigation, expected }) => {
    expect(isMagicScrollPublication(navigation)).toBe(expected);
  });

  it('is repeatable and leaves navigation and browser history unchanged', () => {
    const marker = Object.freeze({ __ngx_magic_scroll_origin: 'scroll-spy' });
    const extras = Object.freeze({ info: marker, state: marker, replaceUrl: true });
    const navigation = Object.freeze(createNavigation('/a#chapter', extras));
    const currentUrl = window.location.href;
    const historyLength = window.history.length;
    const pushState = vi.spyOn(window.history, 'pushState');
    const replaceState = vi.spyOn(window.history, 'replaceState');

    expect(isMagicScrollPublication(navigation)).toBe(true);
    expect(isMagicScrollPublication(navigation)).toBe(true);
    expect(navigation.extras).toEqual(extras);
    expect(window.location.href).toBe(currentUrl);
    expect(window.history.length).toBe(historyLength);
    expect(pushState).not.toHaveBeenCalled();
    expect(replaceState).not.toHaveBeenCalled();
  });

  it('publishes a fragment when its publication guard allows the target', () => {
    const canPublish = vi.fn((value: string | null | undefined) => value === 'allowed');
    const { fragment, router } = setupWriter('original', canPublish);

    fragment.setScrollSpy('allowed');
    TestBed.tick();

    expect(canPublish).toHaveBeenCalledExactlyOnceWith('allowed');
    expect(router.navigateByUrl).toHaveBeenCalledOnce();
  });

  it('discards a denied fragment write and restores the current route fragment', () => {
    const canPublish = vi.fn(() => false);
    const { fragment, routeFragment, router } = setupWriter('original', canPublish);

    fragment.setScrollSpy('denied');
    TestBed.tick();

    expect(canPublish).toHaveBeenCalledExactlyOnceWith('denied');
    expect(fragment()).toBe('original');
    expect(routeFragment.value).toBe('original');
    expect(router.navigateByUrl).not.toHaveBeenCalled();
  });

  it('rechecks a deferred fragment write when a foreign navigation completes', async () => {
    const canPublish = vi.fn(() => false);
    const { fragment, routeFragment, router } = setupWriter('original', canPublish);
    router.currentNavigation.set(createNavigation(router.url));

    fragment.setScrollSpy('deferred-denied');
    TestBed.tick();
    expect(canPublish).not.toHaveBeenCalled();

    router.currentNavigation.set(null);
    router.events.next(new NavigationCancel(1, router.url, 'navigation cancelled'));
    await Promise.resolve();
    TestBed.tick();

    expect(canPublish).toHaveBeenCalledExactlyOnceWith('deferred-denied');
    expect(fragment()).toBe('original');
    expect(routeFragment.value).toBe('original');
    expect(router.navigateByUrl).not.toHaveBeenCalled();
  });

  it('discards a pending spy signal write but preserves an intentional fragment write', () => {
    const { fragment, routeFragment, router } = setupWriter();

    fragment.setScrollSpy('discarded-spy');
    fragment.discardPendingScrollSpyPublication();
    TestBed.tick();
    expect(fragment()).toBe('original');
    expect(routeFragment.value).toBe('original');
    expect(router.navigateByUrl).not.toHaveBeenCalled();

    fragment.setIntentional('explicit-target');
    fragment.discardPendingScrollSpyPublication();
    TestBed.tick();
    expect(router.createUrlTree).toHaveBeenCalledExactlyOnceWith(
      [],
      expect.objectContaining({ fragment: 'explicit-target' }),
    );
    expect(router.navigateByUrl).toHaveBeenCalledExactlyOnceWith(
      'tree',
      expect.objectContaining({ info: { __ngx_magic_scroll_origin: 'scroll-spy' } }),
    );
  });

  it('discards a deferred spy signal before the blocked Router navigation completes', async () => {
    const { fragment, router } = setupWriter();
    router.currentNavigation.set(createNavigation(router.url));

    fragment.setScrollSpy('deferred-spy');
    TestBed.tick();
    expect(router.navigateByUrl).not.toHaveBeenCalled();

    fragment.discardPendingScrollSpyPublication();
    router.currentNavigation.set(null);
    router.events.next(new NavigationCancel(1, router.url, 'navigation cancelled'));
    await Promise.resolve();
    TestBed.tick();

    expect(fragment()).toBe('original');
    expect(router.navigateByUrl).not.toHaveBeenCalled();
  });

  it('drops a deferred write when the Router fragment already matches before publication', async () => {
    const { fragment, routeFragment, router } = setupWriter();
    router.currentNavigation.set(createNavigation(router.url));

    fragment.setScrollSpy('deferred-current');
    TestBed.tick();
    router.currentNavigation.set(null);
    router.events.next(new NavigationCancel(1, router.url, 'navigation cancelled'));
    routeFragment.next('deferred-current');
    TestBed.tick();
    await Promise.resolve();
    TestBed.tick();

    expect(fragment()).toBe('deferred-current');
    expect(router.navigateByUrl).not.toHaveBeenCalled();
  });

  it('preserves a newer intentional value when discarding a deferred spy write', () => {
    const { fragment, router } = setupWriter();
    router.currentNavigation.set(createNavigation(router.url));

    fragment.setScrollSpy('deferred-spy');
    TestBed.tick();
    fragment.setIntentional('explicit-value');
    fragment.discardPendingScrollSpyPublication();
    router.currentNavigation.set(null);
    TestBed.tick();

    expect(router.createUrlTree).toHaveBeenCalledExactlyOnceWith(
      [],
      expect.objectContaining({ fragment: 'explicit-value' }),
    );
    expect(router.navigateByUrl).toHaveBeenCalledExactlyOnceWith(
      'tree',
      expect.objectContaining({ info: { __ngx_magic_scroll_origin: 'scroll-spy' } }),
    );
  });

  it('preserves a newer intentional write that repeats the deferred spy value', async () => {
    const { fragment, router } = setupWriter();
    router.currentNavigation.set(createNavigation(router.url));

    fragment.setScrollSpy('deferred-spy');
    TestBed.tick();
    fragment.setIntentional('deferred-spy');
    fragment.discardPendingScrollSpyPublication();
    router.currentNavigation.set(null);
    router.events.next(new NavigationCancel(1, router.url, 'navigation cancelled'));
    await Promise.resolve();

    expect(fragment()).toBe('deferred-spy');
    expect(router.createUrlTree).toHaveBeenCalledExactlyOnceWith(
      [],
      expect.objectContaining({ fragment: 'deferred-spy' }),
    );
  });

  it('does not rewind a spy value that has become the current Router fragment', () => {
    const { fragment, routeFragment, router } = setupWriter();
    router.currentNavigation.set(createNavigation(router.url));

    fragment.setScrollSpy('already-current');
    TestBed.tick();
    routeFragment.next('already-current');
    fragment.discardPendingScrollSpyPublication();
    TestBed.tick();

    expect(fragment()).toBe('already-current');
    expect(router.navigateByUrl).not.toHaveBeenCalled();
  });

  it('does not retract a spy write after the Router has accepted it', () => {
    const { fragment, router } = setupWriter();

    fragment.setScrollSpy('already-submitted');
    TestBed.tick();
    expect(router.navigateByUrl).toHaveBeenCalledOnce();

    fragment.discardPendingScrollSpyPublication();
    expect(router.navigateByUrl).toHaveBeenCalledOnce();
  });

  it('starts only one navigation when its own currentNavigation signal changes', async () => {
    TestBed.configureTestingModule({
      providers: [provideRouter([{ path: 'a', component: FragmentNavigationHost }])],
    });
    const harness = await RouterTestingHarness.create();
    const host = await harness.navigateByUrl('/a#original', FragmentNavigationHost);
    const router = TestBed.inject(Router);
    const navigateSpy = vi.spyOn(router, 'navigateByUrl');
    const completion = firstValueFrom(
      router.events.pipe(
        filter(
          (event): event is NavigationEnd =>
            event instanceof NavigationEnd && event.urlAfterRedirects === '/a#single-update',
        ),
      ),
    );

    host.fragment.set('single-update');
    TestBed.tick();
    await completion;
    await harness.fixture.whenStable();

    expect(router.url).toBe('/a#single-update');
    expect(navigateSpy).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['cancel', (url: string) => new NavigationCancel(1, url, 'guard rejected')],
    ['error', (url: string) => new NavigationError(1, url, new Error('resolver failed'))],
    ['skipped', (url: string) => new NavigationSkipped(1, url, 'same URL')],
  ] as const)('publishes the latest deferred fragment after %s', async (_name, createEvent) => {
    const { fragment, router } = setupWriter();
    router.currentNavigation.set(createNavigation(router.url));

    fragment.set('first');
    TestBed.tick();
    fragment.set('latest');
    TestBed.tick();
    expect(router.navigateByUrl).not.toHaveBeenCalled();

    // Like the real Router, the navigation is no longer current once its terminal event is seen.
    router.currentNavigation.set(null);
    router.events.next(createEvent(router.url));
    await Promise.resolve();

    expect(router.createUrlTree).toHaveBeenCalledExactlyOnceWith(
      [],
      expect.objectContaining({ fragment: 'latest', queryParamsHandling: 'preserve' }),
    );
    expect(router.navigateByUrl).toHaveBeenCalledExactlyOnceWith(
      'tree',
      expect.objectContaining({
        replaceUrl: true,
        info: { __ngx_magic_scroll_origin: 'scroll-spy' },
      }),
    );
  });

  it('publishes after NavigationEnd on the same path despite query changes', async () => {
    const { fragment, router } = setupWriter();
    router.currentNavigation.set(createNavigation(router.url));
    fragment.set('deferred');
    TestBed.tick();

    router.currentNavigation.set(null);
    router.events.next(new NavigationEnd(1, '/a?new=2', '/a?new=2'));
    await Promise.resolve();

    expect(router.navigateByUrl).toHaveBeenCalledExactlyOnceWith(
      'tree',
      expect.objectContaining({ info: { __ngx_magic_scroll_origin: 'scroll-spy' } }),
    );
    expect(router.createUrlTree).toHaveBeenCalledWith(
      [],
      expect.objectContaining({ fragment: 'deferred' }),
    );
  });

  it('drops a deferred fragment when NavigationEnd changes the path', async () => {
    const { fragment, router } = setupWriter();
    router.currentNavigation.set(createNavigation(router.url));
    fragment.set('deferred');
    TestBed.tick();

    router.events.next(new NavigationEnd(1, '/b?new=2', '/b?new=2'));
    await Promise.resolve();

    expect(router.navigateByUrl).not.toHaveBeenCalled();
  });

  it('keeps deferring when another user navigation starts before the queued publication', async () => {
    const { fragment, router } = setupWriter();
    router.currentNavigation.set(createNavigation(router.url));
    fragment.set('deferred');
    TestBed.tick();

    router.events.next(new NavigationCancel(1, router.url, 'redirect'));
    router.currentNavigation.set(createNavigation('/a?redirected=1'));
    await Promise.resolve();
    expect(router.navigateByUrl).not.toHaveBeenCalled();

    router.currentNavigation.set(null);
    router.events.next(new NavigationEnd(2, '/a?redirected=1', '/a?redirected=1'));
    await Promise.resolve();

    expect(router.navigateByUrl).toHaveBeenCalledOnce();
    expect(router.createUrlTree).toHaveBeenCalledExactlyOnceWith(
      [],
      expect.objectContaining({ fragment: 'deferred' }),
    );
  });

  it('does not overwrite a fragment supplied by the completed user navigation', async () => {
    const { fragment, routeFragment, router } = setupWriter();
    router.currentNavigation.set(createNavigation(router.url));
    fragment.set('deferred');
    TestBed.tick();
    routeFragment.next('user-fragment');
    TestBed.tick();

    router.events.next(new NavigationEnd(1, '/a#user-fragment', '/a#user-fragment'));
    await Promise.resolve();

    expect(router.navigateByUrl).not.toHaveBeenCalled();
  });

  it('drops the deferred spy value when history restores the same fragment', async () => {
    const { fragment, router } = setupWriter();
    const url = '/a?old=2#original';
    router.currentNavigation.set(createNavigation(url, {}, 'popstate'));
    fragment.set('stale-spy');
    TestBed.tick();
    router.events.next(new NavigationEnd(1, url, url));
    router.currentNavigation.set(null);
    await Promise.resolve();
    TestBed.tick();

    expect(fragment()).toBe('original');
    expect(router.navigateByUrl).not.toHaveBeenCalled();
  });

  it('does not publish a queued fragment after the owning view is destroyed', async () => {
    const routeFragment = new BehaviorSubject<string | null>('original');
    const router = createWriterRouter();
    TestBed.configureTestingModule({
      imports: [FragmentWriterHost],
      providers: [
        {
          provide: ActivatedRoute,
          useValue: { fragment: routeFragment, snapshot: { fragment: 'original' } },
        },
        { provide: Router, useValue: router },
      ],
    });
    const fixture = TestBed.createComponent(FragmentWriterHost);
    fixture.detectChanges();
    router.currentNavigation.set(createNavigation(router.url));
    fixture.componentInstance.fragment.set('deferred');
    TestBed.tick();
    router.events.next(new NavigationSkipped(1, router.url, 'same URL'));
    fixture.destroy();
    await Promise.resolve();

    expect(router.navigateByUrl).not.toHaveBeenCalled();
  });

  it.each(['currentNavigation', 'events'] as const)(
    'warns once and retains immediate writes when router mock lacks %s',
    (missingField) => {
      const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const completeRouter = createWriterRouter();
      const router =
        missingField === 'currentNavigation'
          ? { ...completeRouter, currentNavigation: undefined }
          : { ...completeRouter, events: undefined };
      const routeFragment = new BehaviorSubject<string | null>('original');
      TestBed.configureTestingModule({
        providers: [
          {
            provide: ActivatedRoute,
            useValue: { fragment: routeFragment, snapshot: { fragment: 'original' } },
          },
          { provide: Router, useValue: router },
        ],
      });
      const fragment = TestBed.runInInjectionContext(linkedRouteFragment);
      TestBed.tick();
      fragment.set('first');
      TestBed.tick();
      fragment.set('second');
      TestBed.tick();

      expect(warning).toHaveBeenCalledExactlyOnceWith(
        expect.stringContaining('protection against in-flight navigation is disabled'),
      );
      expect(completeRouter.navigateByUrl).toHaveBeenCalledTimes(2);
    },
  );

  it('publishes safely when the global history object is unavailable', () => {
    vi.stubGlobal('history', undefined);
    const { fragment, router } = setupWriter();

    fragment.set('server-rendered');
    TestBed.tick();

    expect(router.navigateByUrl).toHaveBeenCalledWith(
      'tree',
      expect.objectContaining({ state: { __ngx_magic_scroll_origin: 'scroll-spy' } }),
    );
  });

  it('continues publishing while a library-tagged navigation is active', () => {
    const { fragment, router } = setupWriter();
    router.currentNavigation.set(
      createNavigation(router.url, {
        replaceUrl: true,
        info: { __ngx_magic_scroll_origin: 'scroll-spy' },
        state: { __ngx_magic_scroll_origin: 'scroll-spy' },
      }),
    );

    fragment.set('internal-replacement');
    TestBed.tick();

    expect(router.navigateByUrl).toHaveBeenCalledTimes(1);
  });

  it('reads external changes, preserves parameters, tags internal navigation, clears fragments and handles failed navigation', async () => {
    const fragment = new BehaviorSubject<string | null>('a');
    const snapshot = { fragment: 'a' };
    const router = {
      createUrlTree: vi.fn(() => 'tree'),
      navigateByUrl: vi.fn(() => Promise.resolve(true)),
      currentNavigation: () => null,
      events: new Subject<RouterEvent>(),
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: ActivatedRoute, useValue: { fragment, snapshot } },
        { provide: Router, useValue: router },
      ],
    });
    const value = TestBed.runInInjectionContext(linkedRouteFragment);
    TestBed.tick();
    expect(router.navigateByUrl).not.toHaveBeenCalled();
    value.set('b');
    TestBed.tick();
    expect(router.createUrlTree).toHaveBeenLastCalledWith([], {
      relativeTo: expect.anything(),
      fragment: 'b',
      queryParamsHandling: 'preserve',
    });
    expect(router.navigateByUrl).toHaveBeenLastCalledWith('tree', {
      replaceUrl: true,
      state: { __ngx_magic_scroll_origin: 'scroll-spy' },
      info: { __ngx_magic_scroll_origin: 'scroll-spy' },
    });
    snapshot.fragment = 'c';
    fragment.next('c');
    TestBed.tick();
    expect(value()).toBe('c');
    vi.spyOn(console, 'log').mockImplementation(() => {});
    router.navigateByUrl.mockRejectedValueOnce(new Error('failed'));
    value.set(null);
    TestBed.tick();
    await Promise.resolve();
    expect(router.createUrlTree).toHaveBeenLastCalledWith([], {
      relativeTo: expect.anything(),
      fragment: undefined,
      queryParamsHandling: 'preserve',
    });
    expect(console.log).toHaveBeenCalled();
  });

  it('preserves existing developer history state when updating fragment', () => {
    const fragment = new BehaviorSubject<string | null>('a');
    const snapshot = { fragment: 'a' };
    const router = {
      createUrlTree: vi.fn(() => 'tree'),
      navigateByUrl: vi.fn(() => Promise.resolve(true)),
      currentNavigation: () => null,
      events: new Subject<RouterEvent>(),
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: ActivatedRoute, useValue: { fragment, snapshot } },
        { provide: Router, useValue: router },
      ],
    });
    window.history.replaceState({ developerData: 'custom-state', keepMe: 123 }, '');
    try {
      const value = TestBed.runInInjectionContext(linkedRouteFragment);
      TestBed.tick();
      value.set('b');
      TestBed.tick();
      expect(router.navigateByUrl).toHaveBeenLastCalledWith('tree', {
        replaceUrl: true,
        state: {
          developerData: 'custom-state',
          keepMe: 123,
          __ngx_magic_scroll_origin: 'scroll-spy',
        },
        info: { __ngx_magic_scroll_origin: 'scroll-spy' },
      });
    } finally {
      window.history.replaceState(null, '');
    }
  });
});

@Component({
  imports: [
    NearestAnchorScrollHook,
    PreserveVisibleAnchorOnResize,
    ScrollToFragmentOnFirstDataDirective,
    ScrollToFragmentOnDataChangeDirective,
  ],
  template: ` <div style="overflow-y:auto">
    <div
      appNearestAnchorScrollHook
      [selectorPrefix]="prefix()"
      [debounceTime]="debounce()"
      [preserveSelectorPrefix]="resizePrefix()"
      (appNearestAnchorScrollHook)="anchor = $event"
      appPreserveVisibleAnchorOnResize
      [appScrollingOnFirstData]="source"
      [appScrollingOnDataChange]="source"
    >
      <div id="item-1"></div>
    </div>
  </div>`,
})
class Host {
  prefix = signal('item-');
  debounce = signal(500);
  resizePrefix = signal('');
  anchor = '';
  data = signal<unknown>(undefined);
  loading = signal(true);
  source = { data: this.data, isLoading: this.loading };
}

describe('directives', () => {
  function setup(fragment: string | null = 'item-1') {
    const routeFragment = new BehaviorSubject(fragment);
    const scroll = { scroll: vi.fn() };
    TestBed.configureTestingModule({
      imports: [Host],
      providers: [
        NearestAnchorProvider,
        { provide: ScrollService, useValue: scroll },
        { provide: ActivatedRoute, useValue: { fragment: routeFragment, snapshot: { fragment } } },
        {
          provide: Router,
          useValue: {
            createUrlTree: vi.fn(),
            navigateByUrl: vi.fn(() => Promise.resolve(true)),
            currentNavigation: () => null,
            events: new Subject<RouterEvent>(),
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    return { fixture, scroll, routeFragment };
  }

  it('waits for loaded data, scrolls initially once, restores on changes, emits anchors and resizes', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { fixture, scroll, routeFragment } = setup();
    const host = fixture.componentInstance;
    host.data.set([1]);
    fixture.detectChanges();
    expect(scroll.scroll).not.toHaveBeenCalled();
    host.loading.set(false);
    fixture.detectChanges();
    vi.runOnlyPendingTimers();
    expect(scroll.scroll).toHaveBeenCalledTimes(1);
    host.data.set([1, 2]);
    fixture.detectChanges();
    vi.runOnlyPendingTimers();
    expect(scroll.scroll).toHaveBeenCalledTimes(2);
    window.dispatchEvent(new Event('resize'));
    expect(scroll.scroll).toHaveBeenCalledTimes(3);
    const container = fixture.nativeElement.firstElementChild as HTMLElement;
    container.dispatchEvent(new Event('scroll'));
    TestBed.tick();
    await vi.advanceTimersByTimeAsync(600);
    fixture.detectChanges();
    expect(host.anchor).toBe('item-1');
    vi.spyOn(TestBed.inject(NearestAnchorProvider), 'getNearestAnchor').mockReturnValueOnce(
      undefined,
    );
    host.prefix.set('missing-');
    fixture.detectChanges();
    TestBed.tick();
    container.dispatchEvent(new Event('scroll'));
    TestBed.tick();
    await vi.advanceTimersByTimeAsync(600);
    fixture.detectChanges();
    expect(host.anchor).toBe('item-1');
    host.prefix.set('');
    fixture.detectChanges();
    container.dispatchEvent(new Event('scroll'));
    TestBed.tick();
    await vi.advanceTimersByTimeAsync(600);
    fixture.detectChanges();
    host.data.set([8]);
    fixture.detectChanges();
    routeFragment.next(null);
    vi.runOnlyPendingTimers();
    expect(scroll.scroll).toHaveBeenLastCalledWith('', expect.anything());
    fixture.detectChanges();
    window.dispatchEvent(new Event('resize'));
    host.data.set([3]);
    fixture.detectChanges();
    vi.runOnlyPendingTimers();
    const calls = scroll.scroll.mock.calls.length;
    fixture.destroy();
    container.dispatchEvent(new Event('scroll'));
    vi.runOnlyPendingTimers();
    expect(scroll.scroll).toHaveBeenCalledTimes(calls);
  });
  it('respects bound debounce times and later updates, and filters resize restoration by prefix', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { fixture, scroll } = setup();
    const host = fixture.componentInstance;
    const provider = vi
      .spyOn(TestBed.inject(NearestAnchorProvider), 'getNearestAnchor')
      .mockReturnValue('item-1');
    host.debounce.set(25);
    host.resizePrefix.set('other-');
    fixture.detectChanges();
    TestBed.tick();
    window.dispatchEvent(new Event('resize'));
    expect(scroll.scroll).not.toHaveBeenCalled();
    host.resizePrefix.set('item-');
    fixture.detectChanges();
    window.dispatchEvent(new Event('resize'));
    expect(scroll.scroll).toHaveBeenCalledOnce();
    const container = fixture.nativeElement.firstElementChild as HTMLElement;
    container.dispatchEvent(new Event('scroll'));
    TestBed.tick();
    await vi.advanceTimersByTimeAsync(24);
    fixture.detectChanges();
    expect(host.anchor).toBe('');
    await vi.advanceTimersByTimeAsync(1);
    fixture.detectChanges();
    expect(host.anchor).toBe('item-1');
    host.debounce.set(400);
    fixture.detectChanges();
    TestBed.tick();
    provider.mockReturnValue('item-2');
    container.dispatchEvent(new Event('scroll'));
    TestBed.tick();
    await vi.advanceTimersByTimeAsync(399);
    fixture.detectChanges();
    expect(host.anchor).toBe('item-1');
    await vi.advanceTimersByTimeAsync(1);
    fixture.detectChanges();
    expect(host.anchor).toBe('item-2');
    fixture.destroy();
  });
  it('restarts the debounce on each scroll and cancels pending work when destroyed', async () => {
    vi.useFakeTimers();
    const { fixture } = setup();
    const host = fixture.componentInstance;
    host.debounce.set(100);
    fixture.detectChanges();
    const provider = vi
      .spyOn(TestBed.inject(NearestAnchorProvider), 'getNearestAnchor')
      .mockReturnValue('item-1');
    const container = fixture.nativeElement.firstElementChild as HTMLElement;
    container.dispatchEvent(new Event('scroll'));
    TestBed.tick();
    await vi.advanceTimersByTimeAsync(75);
    container.dispatchEvent(new Event('scroll'));
    TestBed.tick();
    await vi.advanceTimersByTimeAsync(99);
    fixture.detectChanges();
    expect(host.anchor).toBe('');
    expect(provider).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    fixture.detectChanges();
    expect(host.anchor).toBe('item-1');
    expect(provider).toHaveBeenCalledOnce();

    container.dispatchEvent(new Event('scroll'));
    TestBed.tick();
    fixture.destroy();
    container.dispatchEvent(new Event('scroll'));
    await vi.runAllTimersAsync();
    expect(provider).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });
  it('handles an absent initial fragment and absent scroll parents', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const listen = vi.spyOn(document, 'addEventListener');
    const remove = vi.spyOn(document, 'removeEventListener');
    TestBed.overrideComponent(Host, {
      set: {
        template: `<div appNearestAnchorScrollHook [appScrollingOnFirstData]="source" [appScrollingOnDataChange]="source"></div>`,
      },
    });
    const { fixture, scroll } = setup(null);
    fixture.componentInstance.data.set([]);
    fixture.componentInstance.loading.set(false);
    fixture.detectChanges();
    expect(scroll.scroll).not.toHaveBeenCalled();
    expect(listen).toHaveBeenCalledWith('scroll', expect.any(Function));
    fixture.destroy();
    expect(remove).toHaveBeenCalledWith('scroll', expect.any(Function));
  });
});

it('handles root viewport visibility and documents using body as scrolling element', () => {
  const target = element('root-target', 100, 160);
  target.scrollIntoView = vi.fn();
  document.body.scrollTo = vi.fn();
  vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(500);
  const original = Object.getOwnPropertyDescriptor(document, 'scrollingElement');
  Object.defineProperty(document, 'scrollingElement', { configurable: true, value: document.body });
  const service = TestBed.inject(ScrollService);
  expect(service.scroll('root-target', { ignoreWhenInView: 'full' })).toBe(false);
  expect(service.scroll('root-target', { scrollable: document.body })).toBe(true);
  expect(document.body.scrollTo).toHaveBeenCalledWith({ top: 80, behavior: 'instant' });
  if (original) Object.defineProperty(document, 'scrollingElement', original);
  else Reflect.deleteProperty(document, 'scrollingElement');
});
it('can destroy a scroll hook before its view has initialized', () => {
  TestBed.configureTestingModule({
    providers: [
      NearestAnchorProvider,
      { provide: ElementRef, useValue: new ElementRef(document.body) },
    ],
  });
  const directive = TestBed.runInInjectionContext(() => new NearestAnchorScrollHook());
  directive.ngOnDestroy();
});

it('keeps anchors aligned with fractional header heights despite browser scroll rounding', () => {
  TestBed.configureTestingModule({ providers: [NearestAnchorProvider] });
  element('aligned', 104);
  element('next', 544);
  expect(TestBed.inject(NearestAnchorProvider).getNearestAnchor({ headerOffset: 104.5 })).toBe(
    'aligned',
  );
});

it('scrolls only the selected container without moving its ancestors', () => {
  const container = element('scroller', 100, 600);
  container.scrollTop = 30;
  container.scrollTo = vi.fn();
  const target = element('scoped', 250);
  target.scrollIntoView = vi.fn();
  TestBed.inject(ScrollService).scroll('scoped', {
    scrollable: container,
    topOffset: 20,
    behavior: 'smooth',
  });
  expect(container.scrollTo).toHaveBeenCalledWith({ top: 160, behavior: 'smooth' });
  expect(target.scrollIntoView).not.toHaveBeenCalled();
});

it('uses explicitly selected anchors and root viewport coordinates in the facade', () => {
  TestBed.configureTestingModule({ providers: [NearestAnchorProvider] });
  const first = element('first', 16);
  element('unselected', 0);
  const root = document.documentElement;
  root.getBoundingClientRect = () => rect(-500);
  const provider = TestBed.inject(NearestAnchorProvider);
  expect(provider.getNearestAnchor({ anchors: [first], scrollable: root, headerOffset: 16 })).toBe(
    'first',
  );
  expect(
    provider.getNearestAnchor({ anchors: [first], scrollable: document.body, headerOffset: 16 }),
  ).toBe('first');
  expect(provider.getNearestAnchor({ anchors: [], scrollable: root })).toBeUndefined();
  Reflect.deleteProperty(root, 'getBoundingClientRect');
});
