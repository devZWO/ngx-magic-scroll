import { Component, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { bootstrapApplication } from '@angular/platform-browser';
import {
  ActivatedRoute,
  NavigationCancel,
  NavigationEnd,
  NavigationSkipped,
  NavigationStart,
  provideRouter,
  Router,
  RouterLink,
  RouterOutlet,
  withRouterConfig,
} from '@angular/router';
import { MagicScrollDirective } from '@devzwo/ngx-magic-scroll';

// Separate bootstrap for native PathLocationStrategy without changing the shipped hash demo.
const policy =
  new URLSearchParams(location.search).get('policy') === 'computed' ? 'computed' : 'replace';
const block = signal(false);
const reject = signal<(() => void) | null>(null);

@Component({
  imports: [MagicScrollDirective],
  styles: [
    '.reader { position: relative; }',
    '.reading-header { position: absolute; inset: 0 0 auto; background: white; }',
    '.port { height: 200px; overflow-y: auto; }',
    'article { height: 300px; }',
  ],
  template: ` <output id="visit">{{ params()['visit'] }}</output>
    <button (click)="paused.set(!paused())">{{ paused() ? 'Enable' : 'Disable' }} history</button>
    <div class="reader">
      <div class="reading-header"></div>
      <div class="port">
        <div
          magicScroll
          [scrollOptions]="{
            anchorPrefixes: ['part-'],
            debounceTime: 50,
            headerSelector: '.reading-header',
            historyPosition:
              paused() || params()['visit'] === 'off' ? false : { regionKey: 'book' },
          }"
        >
          @for (id of ['a', 'b', 'c', 'd']; track id) {
            <article [id]="'part-' + id">Chapter {{ id }}</article>
          }
        </div>
      </div>
    </div>`,
})
class Reader {
  readonly paused = signal(false);
  readonly params = toSignal(inject(ActivatedRoute).params, { requireSync: true });
}

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink],
  template: ` <button (click)="block.set(true)">Block next departure</button>
    <button [disabled]="!reject()" (click)="reject()?.()">Reject</button>
    <a routerLink="/reader/two" fragment="part-b">Second visit</a>
    <button (click)="copyState()">Visit with copied state</button>
    <a routerLink="/reader/off" fragment="part-a">Opt out</a>
    <input aria-label="Focus witness" />
    <output id="events">{{ events() }}</output>
    <router-outlet />`,
})
class App {
  readonly block = block;
  readonly reject = reject;
  readonly events = signal('');
  private readonly router = inject(Router);
  copyState(): void {
    void this.router.navigateByUrl('/reader/two#part-b', { state: { ...history.state } });
  }
  constructor() {
    this.router.events.subscribe((event) => {
      if (event instanceof NavigationCancel) {
        // A separate state owner can edit this physical entry during rollback.
        history.replaceState({ ...history.state, concurrent: 'kept' }, '');
        this.events.update((value) => value + ' cancel');
      } else if (event instanceof NavigationSkipped) this.events.update((value) => value + ' skip');
      else if (event instanceof NavigationEnd) this.events.update((value) => value + ' end');
      else if (event instanceof NavigationStart && this.router.currentNavigation()?.extras.info)
        this.events.update((value) => value + ' publication');
    });
  }
}

void bootstrapApplication(App, {
  providers: [
    provideRouter(
      [
        {
          path: 'reader/:visit',
          component: Reader,
          // Also exercise guard rejection on a fragment-only replacement.
          runGuardsAndResolvers: 'always',
          canActivate: [
            () => {
              if (!block()) return true;
              block.set(false);
              return new Promise<boolean>((resolve) =>
                reject.set(() => {
                  reject.set(null);
                  resolve(false);
                }),
              );
            },
          ],
        },
      ],
      withRouterConfig({ canceledNavigationResolution: policy }),
    ),
  ],
});
