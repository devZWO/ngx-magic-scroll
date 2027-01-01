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
    @if (mode === 'missing') {
      <button type="button" (click)="session.set('removed')">Remove project from this view</button>
      <p role="status">
        {{
          session() === 'removed'
            ? 'Removal confirmed. Use browser Back to see the fallback.'
            : 'The project is available.'
        }}
      </p>
    } @else if (mode === 'refresh') {
      <button type="button" (click)="session.set('refreshing')">Start refresh</button>
      @if (session() === 'refreshing') {
        <p role="status">Refresh pending. Go Back to see the cached project.</p>
      }
    }`,
})
export class DocumentReadingDetail {
  private readonly route = inject(ActivatedRoute);
  readonly session = inject(DOCUMENT_READING_SESSION);
  readonly mode = this.route.snapshot.queryParamMap.get('reading');
  readonly fragment = this.mode === 'missing' ? 'kapitel-3' : 'kapitel-project';
  readonly title =
    this.route.snapshot.paramMap.get('paragraph') === 'budget'
      ? 'Budget assumptions · Details'
      : 'Delivery risks · Details';
}
