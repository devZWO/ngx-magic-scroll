import { Routes } from '@angular/router';
import { DetailExample, DocumentExample, DrawerExample, NavigationExample } from './examples';
import { DestinationsExample } from './destinations-example';
import { leaveDelayGuard } from './leave-delay.guard';
import { MasterDetailExample } from './master-detail-example';
export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'document' },
  { path: 'master-detail', component: MasterDetailExample },
  { path: 'document', component: DocumentExample },
  {
    path: 'document/detail/:paragraph',
    loadComponent: () => import('./document-reading-detail').then((m) => m.DocumentReadingDetail),
  },
  { path: 'navigation', component: NavigationExample, canDeactivate: [leaveDelayGuard] },
  { path: 'navigation/detail/:id', component: DetailExample },
  { path: 'drawer', component: DrawerExample },
  { path: 'destinations', component: DestinationsExample },
  {
    path: 'responsive-grid/document',
    data: { continuous: true },
    loadComponent: () => import('./responsive-grid-example').then((m) => m.ResponsiveGridExample),
  },
  {
    path: 'responsive-grid',
    loadComponent: () => import('./responsive-grid-example').then((m) => m.ResponsiveGridExample),
  },
  { path: 'drawer/detail/:id', component: DetailExample },
  {
    path: 'slow-lazy',
    loadComponent: async () => {
      await new Promise<void>((resolve) => setTimeout(resolve, 1000));
      return (await import('./slow-lazy-example')).SlowLazyExample;
    },
  },
  {
    path: 'local-anchors',
    loadComponent: () => import('./local-anchors-example').then((m) => m.LocalAnchorsExample),
  },
  {
    path: 'reveal',
    loadComponent: () => import('./reveal-example').then((m) => m.RevealExample),
  },
];
