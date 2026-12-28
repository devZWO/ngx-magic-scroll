import { Component, inject } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { DOCUMENT_READING_SESSION } from './document-reading-session';

@Component({
  imports: [RouterLink],
  template: `<h1>{{ title }}</h1>
    <p>Use the browser’s Back command to return to the visit you just left.</p>
    <p>
      <a routerLink="/document" queryParamsHandling="preserve" [fragment]="fragment"
        >Start another visit to the same document link</a
      >
    </p>
    @if (missingExample) {
      <button type="button" (click)="removed.set(true)">Remove project from this view</button>
      <p role="status">
        {{
          removed()
            ? 'Removal confirmed. Use browser Back to see the fallback.'
            : 'The project is available.'
        }}
      </p>
    }`,
})
export class DocumentReadingDetail {
  private readonly route = inject(ActivatedRoute);
  readonly removed = inject(DOCUMENT_READING_SESSION);
  readonly missingExample = this.route.snapshot.queryParamMap.get('reading') === 'missing';
  readonly fragment = this.missingExample ? 'kapitel-3' : 'kapitel-project';
  readonly title =
    this.route.snapshot.paramMap.get('paragraph') === 'budget'
      ? 'Budget assumptions · Details'
      : 'Delivery risks · Details';
}
