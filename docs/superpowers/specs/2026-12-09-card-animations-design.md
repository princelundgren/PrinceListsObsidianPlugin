# PrinceLists for Obsidian: card open and close animations

**Status:** Design agreed; implemented in `src/view/card-animate.ts`, `src/view/card.ts`, `src/view/notes-widgets.ts`, `src/obsidian/settings.ts`, `src/main.ts`, and `styles.css`.

Item cards animate smoothly when opening and closing across list views, embedded `princelists` code blocks, and gallery view's centered modal dialog.

## Goals and decisions

- **Inline cards expand and collapse smoothly (owner).** Opening a row expands it from its row height to the card's natural height while the card surface (border, shadow) and newly revealed parts (notes, tools, reminder note) fade in. Closing a card collapses it back to its row height while its elevated surface fades out and rows below glide into place.
- **Gallery modal fades and scales smoothly (owner).** Opening a gallery item fades in the modal backdrop and scales/fades in the centered dialog; closing reverses the motion before removing the overlay.
- **Snappy pacing (owner).** Opening runs for `160ms` and closing runs for `140ms`, both with `cubic-bezier(0.2, 0, 0, 1)`, matching the drag-and-drop shuffle easing.
- **State stays synchronous (call).** `openCard`, `closeCard`, and `dismissCard` keep `view.card`, `view.editing`, focus, and DOM replacement synchronous so keyboard navigation, selection, drag-and-drop, and redraws never race an in-flight animation.
- **No animation on instant teardown (call).** `dismissCard` (file change, view close, list switch), drag lift (`beforeLift` / drag-to-add), and selection entry (`closeCardForSelection`) close without animating so row geometry is immediately settled for hit-testing and selection highlights.
- **Settings toggle (owner).** An **Appearance → Card animations** toggle (default on) lets users turn off inline and gallery card animations independently without adding per-micro-animation clutter. OS `prefers-reduced-motion: reduce` still disables all animations automatically.

## Inline card animation (list view and embedded blocks)

### Opening
1. Before replacing the row with the card, measure the row's border-box height (`fromHeight`). For a newly inserted or previously hidden item with no existing row, start from the card's own title-row height (`border-top + padding-top + title height + padding-top + border-bottom`) so the checkbox and title are immediately in place with no downward slide.
2. Mount the card, populate its fields, and size the title textarea (`fitHeight`). If the notes contain unloaded `<img>` elements, hold the card at its starting height for up to `80ms` while images load and decode (with `decoding="async"` on note pictures) so the measured target height includes local images without stuttering or snapping mid-animation; otherwise animate immediately.
3. Measure the card's natural border-box height (`toHeight`) and computed `margin-bottom`, `box-shadow`, and `border-color`.
4. Add `.princelists-card-animating` (`box-sizing: border-box; overflow: clip;` — `overflow: clip` prevents iOS WebKit from internally scrolling the card when the title takes focus mid-expand) for the duration of the animation and animate `card.el` with the Web Animations API (`160ms`, `cubic-bezier(0.2, 0, 0, 1)`):
   - From `height: startHeight`, `margin-bottom: 0`, `border-color: transparent`, `box-shadow: none` to the card's computed resting values, keeping `padding-top` fixed so the checkbox and title never move.
   - Fade the newly revealed inner elements (`.princelists-card-notes`, `.princelists-card-tools`, `.princelists-card-reminder-note`) from `opacity: 0` to `1`.
5. Do not apply `transform` on `card.el` itself so `position: fixed` card popovers (date, repeat, tag) are never trapped or clipped if opened immediately via a quick menu.
6. Remove `.princelists-card-animating` when the animation finishes or is canceled.

### Closing
1. Before tearing down the card, capture the card's border-box height (`fromHeight`) and computed `margin-bottom`, `background-color`, and `box-shadow`.
2. Run `endCard` and `putRowBack` synchronously so `view.card` is `null` and the replacement `rowEl` is immediately interactive in the DOM.
3. If a visible `rowEl` replaced the card and `fromHeight` differs from `rowEl`'s height (`toHeight`), add `.princelists-row-closing` (`--princelists-reach: var(--size-4-2); box-sizing: border-box; overflow: clip; border-radius: var(--radius-m);`) so the closing surface keeps the card's horizontal alignment without shifting the checkbox or title.
4. Animate `rowEl` (`140ms`, `cubic-bezier(0.2, 0, 0, 1)`) from `height: fromHeight`, `margin-bottom: cardMarginBottom`, `background-color: cardBg`, `box-shadow: cardShadow` to `height: toHeight`, `margin-bottom: rowMarginBottom`, `background-color: rowBg`, `box-shadow: none`.
5. Remove `.princelists-row-closing` on finish or cancel. Re-opening `rowEl` mid-close measures its current mid-animation height and smoothly reverses back up without jumping.

## Gallery modal animation

- **Opening:** Declarative CSS `@starting-style` transitions `.princelists-gallery-overlay` from `opacity: 0` to `1` and `.princelists-gallery-dialog` from `opacity: 0; transform: scale(0.96) translateY(6px)` to `opacity: 1; transform: none` over `160ms cubic-bezier(0.2, 0, 0, 1)` (using `transform: none` at rest so `position: fixed` card popovers are not trapped inside the dialog).
- **Closing:** Before destroying the notes editor, freeze the notes container's `min-height` (via `--princelists-notes-frozen-height`) so the dialog does not collapse mid-fade. Blur any focused descendant, mark the overlay `inert`, `aria-hidden="true"`, and `data-closing` (`pointer-events: none`), remove `inert` from background content synchronously, and wait for the overlay and dialog's `140ms` exit transitions via `getAnimations()` (with a failsafe timeout) before calling `overlay.remove()`. Any in-flight closing overlay is removed immediately if another card opens or `dismissCard` runs.

## Devices and accessibility

- **Desktop, tablet, and phone:** Uses Web Animations API (`Element.animate`) for inline height/surface transitions and `@starting-style` + CSS transitions for the gallery modal, both supported across Obsidian's Electron/Chromium (desktop, Android) and WebKit (iOS/iPadOS) engines, with clean instant fallback when an API is unavailable.
- **On-screen keyboard and focus:** Focus placement is unchanged and runs synchronously on open and close; the card's checkbox and title stay pixel-aligned throughout the transition.
- **Reduced motion:** All JS animations check `el.win.matchMedia('(prefers-reduced-motion: reduce)').matches` and skip immediately when enabled; CSS transitions are disabled inside `@media (prefers-reduced-motion: reduce)`.
- **Screen readers:** Closing gallery overlays blur focused descendants and set `inert` and `aria-hidden="true"` while clearing background `inert` immediately, so assistive technology and keyboard focus return to the list without waiting for the exit fade.
