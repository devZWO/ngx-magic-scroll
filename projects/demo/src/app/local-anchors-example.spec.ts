import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { signal } from '@angular/core';
import { provideRouter, Router } from '@angular/router';
import { MagicScrollDirective } from '@devzwo/ngx-magic-scroll';
import { LocalAnchorsExample } from './local-anchors-example';

afterEach(() => vi.restoreAllMocks());

async function setupExample() {
  TestBed.configureTestingModule({
    imports: [LocalAnchorsExample],
    providers: [provideRouter([])],
  });
  const fixture = TestBed.createComponent(LocalAnchorsExample);
  await settle(fixture);
  return fixture;
}

async function settle(fixture: ComponentFixture<LocalAnchorsExample>) {
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
}

function root(fixture: ComponentFixture<LocalAnchorsExample>): HTMLElement {
  return fixture.nativeElement as HTMLElement;
}

function button(fixture: ComponentFixture<LocalAnchorsExample>, label: string): HTMLButtonElement {
  return Array.from<HTMLButtonElement>(root(fixture).querySelectorAll('button')).find(
    (candidate) => candidate.textContent?.trim() === label,
  )!;
}

async function openEditor(fixture: ComponentFixture<LocalAnchorsExample>) {
  const button = root(fixture).querySelector<HTMLButtonElement>('button[aria-pressed="false"]')!;
  button.click();
  await settle(fixture);
}

async function selectTarget(fixture: ComponentFixture<LocalAnchorsExample>, target: string) {
  const select = root(fixture).querySelector<HTMLSelectElement>('#share-target')!;
  select.value = target;
  select.dispatchEvent(new Event('change', { bubbles: true }));
  await settle(fixture);
}

it('starts with the editor closed and exposes the public article anchor', async () => {
  const fixture = await setupExample();

  expect(root(fixture).querySelector('#note-one')).toBeNull();
  expect(root(fixture).querySelector('#note-two')).toBeNull();
  expect(root(fixture).querySelector('#orphan-note')).toBeNull();
  expect(root(fixture).querySelector('a[href]')).toBeNull();
  expect(root(fixture).querySelector('#article')?.getAttribute('data-scroll-anchor')).toBe('');
  expect(root(fixture).querySelector('[aria-label="Live position target"]')?.textContent).toBe(
    'None',
  );
  expect(root(fixture).querySelector('[aria-label="URL fragment"]')?.textContent).toBe('None');
});

it('shows a real public link for independently selected fields and clears it on close', async () => {
  const fixture = await setupExample();
  await openEditor(fixture);

  for (const [id, label] of [
    ['note-one', 'First note'],
    ['note-two', 'Second note'],
  ]) {
    const field = root(fixture).querySelector<HTMLTextAreaElement>(`#${id}`)!;
    expect(field.labels?.item(0)?.textContent?.trim()).toBe(label);
    expect(field.getAttribute('data-scroll-anchor')).toBe('');
    expect(field.getAttribute('data-scroll-anchor-visibility')).toBe('local');
  }
  expect(root(fixture).querySelector('#orphan-note')).not.toBeNull();
  expect(root(fixture).querySelector('#article')?.hasAttribute('data-scroll-anchor')).toBe(true);
  expect(root(fixture).querySelector('button[aria-pressed="true"]')).not.toBeNull();

  await selectTarget(fixture, 'note-one');
  const firstLink = root(fixture).querySelector<HTMLAnchorElement>('.share-preview a')!;
  const firstHref = firstLink.getAttribute('href');
  expect(firstHref).toContain('#article');
  expect(
    root(fixture).querySelector('[aria-label="Shareable section link URL"]')?.textContent,
  ).toBe(firstHref);
  const navigateByUrl = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
  firstLink.click();
  expect(navigateByUrl).toHaveBeenCalledOnce();
  expect(root(fixture).querySelector('[aria-label="Live position target"]')?.textContent).toBe(
    'None',
  );

  await selectTarget(fixture, 'note-two');
  const secondLink = root(fixture).querySelector<HTMLAnchorElement>('.share-preview a')!;
  expect(secondLink.getAttribute('href')).toContain('#article');
  expect(root(fixture).querySelector('[aria-label="Live position target"]')?.textContent).toBe(
    'None',
  );

  await selectTarget(fixture, '');
  expect(root(fixture).querySelector('.share-preview a')).toBeNull();

  await selectTarget(fixture, 'note-one');
  root(fixture).querySelector<HTMLButtonElement>('button[aria-pressed="true"]')!.click();
  await settle(fixture);
  expect(root(fixture).querySelector('#note-one')).toBeNull();
  expect(root(fixture).querySelector('.share-preview a')).toBeNull();
  expect(fixture.componentInstance.selectedShareTarget()).toBeNull();
});

it('keeps the displayed share URL in sync when route query parameters change', async () => {
  const fixture = await setupExample();
  const router = TestBed.inject(Router);
  await router.navigateByUrl('/?filter=one');
  await settle(fixture);
  await openEditor(fixture);
  await selectTarget(fixture, 'note-one');

  const link = root(fixture).querySelector<HTMLAnchorElement>('.share-preview a')!;
  const displayedUrl = () =>
    root(fixture).querySelector('[aria-label="Shareable section link URL"]')?.textContent;
  expect(link.getAttribute('href')).toContain('filter=one');
  expect(displayedUrl()).toBe(link.getAttribute('href'));

  await router.navigateByUrl('/?filter=two');
  await settle(fixture);
  expect(root(fixture).querySelector('.share-preview a')).toBe(link);
  expect(link.getAttribute('href')).toContain('filter=two');
  expect(displayedUrl()).toBe(link.getAttribute('href'));

  await router.navigateByUrl('/');
  await settle(fixture);
  expect(root(fixture).querySelector('.share-preview a')).toBe(link);
  expect(link.getAttribute('href')).not.toContain('filter=');
  expect(displayedUrl()).toBe(link.getAttribute('href'));
});

it('explains why an unattached local field has no shareable section link', async () => {
  const fixture = await setupExample();
  await openEditor(fixture);
  await selectTarget(fixture, 'orphan-note');

  expect(root(fixture).querySelector('.share-preview a')).toBeNull();
  expect(root(fixture).querySelector('[aria-label="Shareable section link URL"]')).toBeNull();
  expect(root(fixture).querySelector('.share-preview [role="status"]')?.textContent).toContain(
    'No shareable section link is available',
  );
  expect(fixture.componentInstance.shareableAnchor()).toBeNull();
});

it('resets the editor, inserted content, field selection, and link preview', async () => {
  const fixture = await setupExample();
  await openEditor(fixture);
  await selectTarget(fixture, 'note-one');
  expect(root(fixture).querySelector('.share-preview a')).not.toBeNull();

  fixture.componentInstance.insertedBeforeFirst.set(['temporary text']);
  fixture.componentInstance.insertedBeforeSecond.set(['temporary text']);
  Array.from<HTMLButtonElement>(root(fixture).querySelectorAll('button'))
    .find((button) => button.textContent?.trim() === 'Reset demo')!
    .click();
  await settle(fixture);

  expect(root(fixture).querySelector('#note-one')).toBeNull();
  expect(root(fixture).querySelector('.share-preview a')).toBeNull();
  expect(root(fixture).querySelector('.inserted-content')).toBeNull();
  expect(fixture.componentInstance.editorOpen()).toBe(false);
  expect(fixture.componentInstance.selectedShareTarget()).toBeNull();
  expect(fixture.componentInstance.insertedBeforeFirst()).toEqual([]);
  expect(fixture.componentInstance.insertedBeforeSecond()).toEqual([]);
  expect(root(fixture).querySelector('.instructions')?.textContent).toContain('The demo is reset');
});

it('keeps field scrolling separate from link selection and reports unavailable targets', async () => {
  const fixture = await setupExample();
  const directive = fixture.debugElement
    .query(By.directive(MagicScrollDirective))
    .injector.get(MagicScrollDirective);
  const scrollTo = vi.spyOn(directive, 'scrollTo');
  await openEditor(fixture);

  scrollTo.mockReturnValue(false);
  button(fixture, 'Scroll to first note').click();
  expect(fixture.componentInstance.instruction()).toContain('field is not available');

  scrollTo.mockReturnValue(true);
  button(fixture, 'Scroll to second note').click();
  expect(fixture.componentInstance.instruction()).toContain('The live target is note-two');
  button(fixture, 'Scroll to unattached note').click();
  expect(fixture.componentInstance.instruction()).toContain('The live target is orphan-note');
  button(fixture, 'Scroll to the next public section').click();
  expect(fixture.componentInstance.instruction()).toContain('next public section');
  expect(scrollTo).toHaveBeenLastCalledWith('next-section', { ignoreWhenInView: 'none' });
  expect(fixture.componentInstance.selectedShareTarget()).toBeNull();
});

it('inserts text above the selected live field and ignores unrelated positions', async () => {
  const fixture = await setupExample();
  const component = fixture.componentInstance;
  vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
  await openEditor(fixture);

  button(fixture, 'Scroll to first note').click();
  await settle(fixture);
  expect(component.liveAnchor()).toBe('note-one');
  expect(component.canInsertAboveCurrentTarget()).toBe(true);
  button(fixture, 'Add text above the current field').click();
  await settle(fixture);
  expect(component.insertedBeforeFirst()).toHaveLength(1);
  expect(root(fixture).querySelectorAll('.inserted-content')).toHaveLength(1);

  button(fixture, 'Scroll to second note').click();
  await settle(fixture);
  expect(component.liveAnchor()).toBe('note-two');
  expect(component.canInsertAboveCurrentTarget()).toBe(true);
  button(fixture, 'Add text above the current field').click();
  await settle(fixture);
  expect(component.insertedBeforeSecond()).toHaveLength(1);
  expect(root(fixture).querySelectorAll('.inserted-content')).toHaveLength(1);

  button(fixture, 'Scroll to the next public section').click();
  await settle(fixture);
  expect(component.liveAnchor()).toBe('next-section');
  expect(component.canInsertAboveCurrentTarget()).toBe(false);
  component.insertTextAboveCurrentTarget();
  expect(root(fixture).querySelectorAll('.inserted-content')).toHaveLength(0);
  expect(component.insertedBeforeFirst()).toHaveLength(1);
  expect(component.insertedBeforeSecond()).toHaveLength(1);
});

it('safely handles scrolling before the reader view child is rendered', async () => {
  TestBed.configureTestingModule({
    imports: [LocalAnchorsExample],
    providers: [provideRouter([])],
  });
  const fixture = TestBed.createComponent(LocalAnchorsExample);
  const component = fixture.componentInstance;
  Object.defineProperty(component, 'scroll', {
    configurable: true,
    value: signal<MagicScrollDirective | undefined>(undefined),
  });

  expect(component.liveAnchor()).toBeNull();
  expect(component.canInsertAboveCurrentTarget()).toBe(false);
  component.scrollToNote('note-one');
  expect(component.instruction()).toContain('field is not available');
  component.scrollToArticle('next-section');
  expect(component.instruction()).toContain('next public section');

  await settle(fixture);
  expect(component.liveAnchor()).toBeNull();
});
