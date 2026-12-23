import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { LocalAnchorsExample } from './local-anchors-example';

it('starts with the editor closed and exposes the public article anchor', async () => {
  TestBed.configureTestingModule({
    imports: [LocalAnchorsExample],
    providers: [provideRouter([])],
  });
  const fixture = TestBed.createComponent(LocalAnchorsExample);
  fixture.detectChanges();
  await fixture.whenStable();

  expect(fixture.nativeElement.querySelector('#note-one')).toBeNull();
  expect(fixture.nativeElement.querySelector('#note-two')).toBeNull();
  expect(fixture.nativeElement.querySelector('#article')?.getAttribute('data-scroll-anchor')).toBe(
    '',
  );
  expect(
    fixture.nativeElement.querySelector('[aria-label="Live position target"]')?.textContent,
  ).toBe('None');
  expect(fixture.nativeElement.querySelector('[aria-label="URL fragment"]')?.textContent).toBe(
    'None',
  );
});

it('opens two labeled local fields without replacing their public article anchor', async () => {
  TestBed.configureTestingModule({
    imports: [LocalAnchorsExample],
    providers: [provideRouter([])],
  });
  const fixture = TestBed.createComponent(LocalAnchorsExample);
  fixture.detectChanges();
  await fixture.whenStable();

  const buttons = Array.from<HTMLButtonElement>(fixture.nativeElement.querySelectorAll('button'));
  buttons.find((button) => button.textContent?.trim() === 'Open editor')!.click();
  fixture.detectChanges();

  for (const [id, label] of [
    ['note-one', 'First note'],
    ['note-two', 'Second note'],
  ]) {
    const field = fixture.nativeElement.querySelector(`#${id}`) as HTMLTextAreaElement;
    expect(field.labels?.item(0)?.textContent?.trim()).toBe(label);
    expect(field.getAttribute('data-scroll-anchor')).toBe('');
    expect(field.getAttribute('data-scroll-anchor-visibility')).toBe('local');
  }
  expect(fixture.nativeElement.querySelector('#article')?.hasAttribute('data-scroll-anchor')).toBe(
    true,
  );
  expect(buttons[0].getAttribute('aria-pressed')).toBe('true');
});
