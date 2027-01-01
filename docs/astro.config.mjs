import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import starlightTypeDoc from 'starlight-typedoc';
import mermaid from 'astro-mermaid';

/** Configures the documentation site, TypeDoc API navigation, and recipe sidebar. */
export default defineConfig({
  site: 'https://devzwo.github.io',
  base: '/ngx-magic-scroll',
  integrations: [
    mermaid(),
    starlight({
      title: 'ngx-magic-scroll',
      favicon: '/ngx-magic-scroll-maskotchen_128x128.ico',
      logo: {
        src: './src/assets/ngx-magic-scroll-maskotchen.png',
      },
      social: [
        {
          icon: 'github',
          label: 'GitHub',
          href: 'https://github.com/devZWO/ngx-magic-scroll',
        },
      ],
      plugins: [
        starlightTypeDoc({
          entryPoints: ['../projects/ngx-magic-scroll/src/public-api.ts'],
          tsconfig: '../projects/ngx-magic-scroll/tsconfig.lib.json',
          typeDoc: { disableSources: true },
        }),
      ],
      sidebar: [
        { label: 'Overview', slug: 'index' },
        { label: 'Getting started', slug: 'getting-started' },
        { label: 'AI Agent Guide', slug: 'ai/usage' },
        { label: 'Live demo', link: '/demo/' },
        {
          label: 'Concepts',
          items: [{ autogenerate: { directory: 'concepts' } }],
        },
        {
          label: 'Recipes',
          items: [
            {
              label: 'Navigation',
              items: [
                { slug: 'recipes/scroll-to-anchor' },
                { slug: 'recipes/wait-for-anchor' },
                { slug: 'recipes/local-anchors' },
                { slug: 'recipes/return-to-list' },
                { slug: 'recipes/history-reading-position' },
              ],
            },
            {
              label: 'Data sources',
              items: [
                { slug: 'recipes/rx-resource' },
                { slug: 'recipes/ngrx-signal-store' },
                { slug: 'recipes/tanstack-query' },
              ],
            },
            {
              label: 'Layouts and changing content',
              items: [
                { slug: 'recipes/sticky-master-detail' },
                { slug: 'recipes/responsive-grid' },
                { slug: 'recipes/reading-position' },
                { slug: 'recipes/material-drawer' },
                { slug: 'recipes/paginated-lists' },
              ],
            },
          ],
        },
        {
          label: 'Migrations',
          items: [{ autogenerate: { directory: 'migrations' } }],
        },
        {
          label: 'API',
          items: [
            { label: 'readme', slug: 'api/readme' },
            {
              label: 'Directives',
              items: [{ autogenerate: { directory: 'api/classes' } }],
            },
            {
              label: 'Navigation',
              items: [{ slug: 'api/functions/ismagicscrollpublication' }],
            },
            {
              label: 'Providers',
              items: [{ slug: 'api/functions/providemagicscroll' }],
            },
            {
              label: 'Options',
              items: [
                { slug: 'api/interfaces/magicscrolloptions' },
                { slug: 'api/type-aliases/magicscrolltooptions' },
                { slug: 'api/type-aliases/magicscrollwaitforanchoroptions' },
                { slug: 'api/interfaces/magicscrollrestorepositionoptions' },
              ],
            },
            {
              label: 'Reading positions',
              items: [
                { slug: 'api/interfaces/magicscrollposition' },
                { slug: 'api/type-aliases/magicscrollrestorepositionresult' },
              ],
            },
            {
              label: 'Data sources',
              items: [
                { slug: 'api/type-aliases/scrollsource' },
                { slug: 'api/interfaces/scrollresource' },
                { slug: 'api/interfaces/scrolldatasource' },
              ],
            },
          ],
        },
        { label: 'Maintainers', slug: 'maintainers' },
      ],
    }),
  ],
});
