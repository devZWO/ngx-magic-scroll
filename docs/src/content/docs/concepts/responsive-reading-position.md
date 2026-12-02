---
title: Responsive reading position
description: Understand how row-based grids choose and preserve a reading anchor through resizing, sorting and history navigation.
sidebar:
  order: 5
---

A card's stable ID identifies the content the user is reading. Its column or row index does not. Use stable, document-unique IDs and render the cards in the same DOM order in which users are meant to read and tab through them.

## Scrolling selects a row; resizing keeps a card

On ordinary scrolling, the usual containment and reading-line rules pick the relevant row. Of the side-by-side cards in that row, the first card in DOM order that overlaps the reading area wins, even if a shorter neighbor is fully visible. Tops within one CSS pixel can share a row. The tolerance is not chained, and nested or horizontally overlapping anchors are not treated as side-by-side cards.

With `preserveOnResize` enabled (the default), a window, scroll viewport or measured header resize keeps the same card ID—even when the new column count places it behind another card. The library retains the card's pixel distance from the top reading boundary where the scroll limits allow. It does not move focus. The correction's own scroll event does not select a different card; the next user scroll resumes geometric selection. If the card disappears, the library measures what's visible instead of waiting for it to return.

## Sorting and history are different actions

An imperative change to query parameters on the same route with an unchanged fragment does not request fragment restoration. For passive sorting, disable both later data restoration and content-layout preservation on that region, while keeping resize preservation enabled. The scroll spy measures after the reorder, then updates the fragment with `replaceUrl`, preserving the query parameters. The application chooses whether the sort itself creates a history entry.

Deep links, reloads, explicit fragment changes, and Back/Forward with a target fragment do request restoration. The target can wait for the source and DOM to become ready, even when the history entries have the **same fragment** but different query state. A deliberate target at the end of the scroll range stays active while visible, even if it cannot reach the reading line.

```mermaid
flowchart TD
    Scroll[Ordinary scroll] --> Row[Choose row and its first visible DOM card]
    Resize[Viewport or header resize] --> Keep[Keep card ID and pixel distance within scroll limits]
    Sort[Passive query-only reorder] --> Measure[Measure rendered order without scrolling]
    Measure --> Replace[Replace current fragment and keep query state]
    Destination[Deep link, explicit fragment or browser history] --> Ready[Wait for data and target DOM]
    Ready --> Restore[Restore the target card]
```

This behavior applies to row-based grids in document scrolling or a supported scroll container. Masonry, visual order that differs from DOM order (for example CSS `order` or dense placement), and application-specific meanings of query parameters are outside this contract. A layout shift without any observed resize is not a viewport resize.

See the [responsive grid recipe](../../recipes/responsive-grid/) for the configuration and [position preservation](../position-preservation/) for the offset calculation. Try the [live demo](https://devzwo.github.io/ngx-magic-scroll/demo/#/responsive-grid).
