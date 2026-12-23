import { getAnchorElements, getNearestPublicAnchor } from './anchor-rules';

const options = {
  anchorPrefixes: ['item-'],
  anchorSelection: 'all' as const,
};

function createRegion(markup: string): HTMLElement {
  const host = document.createElement('div');
  host.setAttribute('magicScroll', '');
  host.innerHTML = markup;
  return host;
}

it('selects prefixed and explicit anchors owned by this region only', () => {
  const host = createRegion(`
    <div id="item-one"></div>
    <div id="explicit" data-scroll-anchor></div>
    <div id="excluded"></div>
    <div id=""></div>
    <section magicScroll><div id="item-nested"></div></section>
  `);

  expect(getAnchorElements(host, options).map((element) => element.id)).toEqual([
    'item-one',
    'explicit',
  ]);
});

it('includes only explicit anchors when the prefix list is empty', () => {
  const host = createRegion(`
    <div id="item-one"></div>
    <div id="explicit" data-scroll-anchor></div>
  `);

  expect(
    getAnchorElements(host, { ...options, anchorPrefixes: [] }).map((element) => element.id),
  ).toEqual(['explicit']);
});

it('uses explicit markers only when explicit selection is configured', () => {
  const host = createRegion(`
    <div id="item-one"></div>
    <div id="explicit" data-scroll-anchor></div>
  `);

  expect(
    getAnchorElements(host, { ...options, anchorSelection: 'explicit' }).map(
      (element) => element.id,
    ),
  ).toEqual(['explicit']);
});

it('resolves a local target to its nearest eligible public ancestor', () => {
  const host = createRegion(`
    <section id="article" data-scroll-anchor>
      <div id="ignored" data-scroll-anchor data-scroll-anchor-visibility="local">
        <textarea id="note" data-scroll-anchor data-scroll-anchor-visibility="local"></textarea>
      </div>
    </section>
  `);
  const target = host.querySelector<HTMLElement>('#note')!;

  expect(getAnchorElements(host, options).map((element) => element.id)).toEqual([
    'article',
    'ignored',
    'note',
  ]);
  expect(getNearestPublicAnchor(target, host, options)?.id).toBe('article');
});

it('returns a public target itself and excludes the region host or missing ancestors', () => {
  const host = createRegion(`
    <section id="article" data-scroll-anchor></section>
    <textarea id="note" data-scroll-anchor data-scroll-anchor-visibility="local"></textarea>
  `);
  const article = host.querySelector<HTMLElement>('#article')!;
  const note = host.querySelector<HTMLElement>('#note')!;

  expect(getNearestPublicAnchor(article, host, options)).toBe(article);
  expect(getNearestPublicAnchor(note, host, { ...options, anchorPrefixes: [] })).toBeUndefined();
});
