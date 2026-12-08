---
princelists: true
princelists-view: gallery
tags: [test, gallery]
---
Gallery view test list. Toggle **Gallery view** in the pane menu or run **Toggle gallery view** to compare grid and row layouts.

## Photo cards #photos

Full-width text block above the first gallery grid.

- [ ] Photo card with star and date ⭐ ⏳ 2026-10-30 #curry #veggie

	![[chickpea-curry.webp]]

	Click this tile to open the centered modal card.

	- [ ] Check image capping in modal
	- [ ] Edit title or notes and close modal
- [ ] Photo card with timed reminder ⏰ 2026-10-28 18:00 ⏳ 2026-10-28 #fish #quick

	![[lemon-salmon.webp]]

	Tests bottom-left date + time corner badge.
- [ ] Photo card with repeat and reminder ⏰ 2026-11-01 09:30 🔁 every 2 weeks ⏳ 2026-11-01 #breakfast

	![[pancakes.webp]]

	Tests repeat icon alongside date and time on the media badge.
- [ ] Overdue starred photo card with a deliberately long title that wraps across three lines to test ellipsis clamping ⭐ ⏳ 2026-10-26 #soup #veggie #long-title #extra-tag

	![[lentil-soup.webp]]

	Tests overdue color, 3-line title clamp, and multi-tag wrapping in the card body.
- [ ] Plain photo card #veggie

	![[mushroom-risotto.webp]]

	No star, no date — clean top-left checkbox badge only.
- [x] Recently ticked photo card ✔ 2026-10-28 09:00 #quick

	![[black-bean-tacos.webp]]

	Tests done dimming on a gallery tile.

## Video and animated GIF cards #media

- [ ] Vault video card with play badge ⭐ ⏳ 2026-10-29 #video

	![[kettlebell-swing.mp4]]

	Tests vault `.mp4` poster preview, centered play badge, and non-autoplay scrolling.
- [ ] Animated GIF card #gif

	![[party-sparkle.gif]]

	Tests animated `.gif` playback in a gallery tile.

## Placeholders and edge cases #edge

- [ ] Placeholder card with no photo ⭐ ⏳ 2026-10-31 #placeholder

	Has notes, star, and date, but no image — should render a quiet placeholder surface at 4:3.
- [ ] Broken image link fallback #broken

	![[does-not-exist-gallery-test.png]]

	Points to a missing file — should fall back cleanly to the placeholder card.
- [ ] Code fence image ignored #code

	```markdown
	![[chickpea-curry.webp]]
	```

	Image inside a fenced code block must NOT become the card's thumbnail.
