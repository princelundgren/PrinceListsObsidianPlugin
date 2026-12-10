import type { ShownRow } from '../core/drop';
import type { TrackedLine } from '../core/editing';
import { edgeStep, HOLD_MS, MOVE_TOLERANCE_PX } from '../core/touch-drag';
import { CARD_CLASS } from './card';
import { COLLAPSE_CLASS } from './collapse';
import { targetOf } from './dom';
import { carry, COUNT_ATTR, liftInPlace, type RowDragHost } from './drag-host';
import { createShuffleSession, hitOver, measureBoxes, type MeasuredBox, type ShuffleSession } from './drag-shuffle-dom';
import { GALLERY_TILE_CLASS } from './gallery-tile';
import { aimCarried, shownRows, type RowDrop } from './move';
import { ownClosest } from './own-rows';
import { forgetDrawn, HEADING_CLASS, ITEM_CLASS, lineOf, TEXT_CLASS } from './render-list';
import { onElementWindow } from './window-return';

const LIFTED_CLASS = 'princelists-lifted';
// From the finger going down until the hold, a scroll or the release, so the hold shows from its start.
const PRESSED_CLASS = 'princelists-pressed';
const LIFT_OFFSET = '--princelists-lift';
const LIFT_OFFSET_X = '--princelists-lift-x';
// Outlasts async compatibility click synthesis after touch/pen pointerup on mobile WebViews.
const CLICK_SWALLOW_FALLBACK_MS = 500;

interface Lift {
	/** The dragged item's title line, heading's line or text's first, as the drawn rows number it; null once it can't drop. */
	item: TrackedLine;
	/** The other selected rows a dragged selection carries, as `item` is tracked, empty for one; null for a row that isn't selected, and until armed. */
	others: TrackedLine[] | null;
	kind: ShownRow['kind'];
	/** Every row, heading and text with its 2D extent at the lift, in the scroller's content coordinates. */
	boxes: MeasuredBox[];
	/** Live-shuffle session once the drag is armed (or lifted for a text). */
	shuffle: ShuffleSession | null;
	/** Whether the dragged element is a gallery tile that should translate along X as well as Y. */
	gallery: boolean;
	scrollAtLift: number;
	/** How far the finger sits below the row's own slot, because the scroller couldn't absorb all of a closed card's shift. */
	shift: number;
	drop: RowDrop | null;
	frame: number | null;
	/** Where the finger was at the lift. */
	fromX: number;
	fromY: number;
	/** Set once the finger or pen has moved past the tolerance since the lift: only then may an edge scroll start, and the release drop. */
	armed: boolean;
	captured: boolean;
}

interface Press {
	pointerId: number;
	isPen: boolean;
	row: HTMLElement;
	startX: number;
	startY: number;
	/** The finger's latest position. */
	x: number;
	y: number;
	/** The hold's timer, until it fires or the finger moves too far. */
	timer: number | null;
	lift: Lift | null;
	swallowed: boolean;
}

// Dragging items, headings and texts with a finger or pen, on mobile only (spec, "Dragging" and
// "Touch on mobile"). The listeners are registered once and read the press, instead of being added
// for each drag. The view's capture-phase contextmenu cancel and click swallow (registerFieldEvents)
// serve this drag too. Without edgeScroll, as in a note, whose scroller is Obsidian's, nothing scrolls
// at the edges.
export function enableTouchDrag(host: RowDragHost): void {
	const { component, rowsEl, edgeScroll } = host;
	const scrollEl = edgeScroll?.scrollEl ?? null;
	const scrollTop = (): number => scrollEl?.scrollTop ?? 0;
	const originTop = (): number => (scrollEl ?? rowsEl).getBoundingClientRect().top;
	const originLeft = (): number => (scrollEl ?? rowsEl).getBoundingClientRect().left;
	let press: Press | null = null;
	let flushSettle: (() => void) | null = null;
	let swallowTimer: number | null = null;

	const cancelClickSwallowTimer = (): void => {
		if (swallowTimer === null) return;
		rowsEl.win.clearTimeout(swallowTimer);
		swallowTimer = null;
	};

	const releaseClickSwallow = (delayMs = 0): void => {
		cancelClickSwallowTimer();
		swallowTimer = rowsEl.win.setTimeout(() => {
			swallowTimer = null;
			host.swallowNextClick = false;
		}, delayMs);
	};

	const clearPendingSettle = (): void => {
		const run = flushSettle;
		flushSettle = null;
		run?.();
	};

	const untrackLift = (lift: Lift): void => {
		host.untrack(lift.item);
		for (const other of lift.others ?? []) host.untrack(other);
	};

	const releasePointer = (ending: Press, lift: Lift): void => {
		if (lift.frame !== null) rowsEl.win.cancelAnimationFrame(lift.frame);
		if (lift.captured && typeof rowsEl.releasePointerCapture === 'function') {
			try {
				if (rowsEl.hasPointerCapture(ending.pointerId)) rowsEl.releasePointerCapture(ending.pointerId);
			} catch {
				// Pointer capture already released.
			}
		}
	};

	const endLift = (ending: Press): void => {
		const lift = ending.lift;
		if (!lift) return;
		ending.lift = null;
		releasePointer(ending, lift);
		untrackLift(lift);
		ending.row.removeAttribute(COUNT_ATTR);
		lift.shuffle?.clear();
		ending.row.removeClass(LIFTED_CLASS);
		ending.row.setCssProps({ [LIFT_OFFSET]: '', [LIFT_OFFSET_X]: '' });
	};

	const endPress = (): void => {
		clearPendingSettle();
		if (!press) return;
		if (press.timer !== null) rowsEl.win.clearTimeout(press.timer);
		press.row.removeClass(PRESSED_CLASS);
		endLift(press);
		press = null;
	};

	// The row follows the finger plus how far the list has scrolled since the lift, and the drop is
	// the one for the finger's place in the list. A redraw detached the row: the drag ends, unmoved.
	const update = (current: Press): void => {
		const lift = current.lift;
		if (!lift) return;
		if (!current.row.isConnected) {
			endLift(current);
			return;
		}
		const scrolled = scrollTop() - lift.scrollAtLift;
		current.row.setCssProps({
			[LIFT_OFFSET]: `${current.y - current.startY + scrolled}px`,
			[LIFT_OFFSET_X]: lift.gallery ? `${current.x - current.startX}px` : '0px',
		});
		const line = lift.item.line;
		const y = current.y - lift.shift - originTop() + scrollTop();
		const over = line === null ? null : hitOver(lift.boxes, line, lift.others, current.x - originLeft(), y);
		lift.drop = line === null || !over ? null : aimCarried(shownRows(rowsEl), { line, kind: lift.kind }, lift.others, over);
		lift.shuffle?.update(line, lift.others, lift.drop, true);
	};

	// Read on each move and frame: closing the card at the lift can put the keyboard away.
	const step = (current: Press, scroll: NonNullable<RowDragHost['edgeScroll']>): number =>
		edgeStep(current.y, scroll.scrollEl.getBoundingClientRect().top, scroll.visibleBottomEl.getBoundingClientRect().top);

	const keepScrolling = (current: Press): void => {
		const lift = current.lift;
		if (!edgeScroll || !lift?.armed || lift.frame !== null || step(current, edgeScroll) === 0) return;
		lift.frame = rowsEl.win.requestAnimationFrame(() => {
			lift.frame = null;
			if (current.lift !== lift) return;
			const by = step(current, edgeScroll);
			if (by === 0) return;
			const before = edgeScroll.scrollEl.scrollTop;
			edgeScroll.scrollEl.scrollTop += by;
			update(current);
			if (edgeScroll.scrollEl.scrollTop !== before) keepScrolling(current);
		});
	};

	// Only now is the lift a drag, so only now does it take the selection, which the lift's hold joined.
	const arm = (current: Press, lift: Lift): void => {
		lift.armed = true;
		current.row.addClass(LIFTED_CLASS);
		const line = lift.item.line;
		if (line === null || !current.row.isConnected) return;
		lift.others = carry(host, line, current.row);
		if (!lift.others) host.endSelection();
		if (!lift.shuffle) lift.shuffle = createShuffleSession(rowsEl, current.row, lift.boxes);
	};

	const lift = (current: Press): void => {
		current.timer = null;
		current.row.removeClass(PRESSED_CLASS);
		const rowTop = current.row.getBoundingClientRect().top;
		const kind = current.row.hasClass(HEADING_CLASS) ? 'heading' : current.row.hasClass(TEXT_CLASS) ? 'text' : 'item';
		if (host.sorted && (!host.selectsOnHold || kind === 'text')) return;
		// The hold selects as the row lifts (selecting several rows, "Starting to select"), before the
		// rows are measured, as the bar taking the "+"'s place can move them. A text can't be selected.
		liftInPlace(host.liftScrollEl, current.row, () => {
			host.beforeLift(true);
			const held = lineOf(current.row);
			if (current.row.isConnected && held !== null && kind !== 'text') host.selectHold(held);
		});
		if (host.sorted) {
			cancelClickSwallowTimer();
			host.swallowNextClick = true;
			current.swallowed = true;
			return;
		}
		const line = lineOf(current.row);
		if (!current.row.isConnected || line === null) return;
		const shift = rowTop - current.row.getBoundingClientRect().top;
		const boxes = measureBoxes(rowsEl, originLeft(), originTop(), scrollTop());
		const immediateLift = !host.selectsOnHold || kind === 'text';
		let captured = false;
		if (current.isPen && typeof rowsEl.setPointerCapture === 'function') {
			try {
				rowsEl.setPointerCapture(current.pointerId);
				captured = true;
			} catch {
				captured = false;
			}
		}
		current.lift = {
			item: host.track(line),
			others: null,
			kind,
			boxes,
			shuffle: immediateLift ? createShuffleSession(rowsEl, current.row, boxes) : null,
			gallery: current.row.hasClass(GALLERY_TILE_CLASS),
			scrollAtLift: scrollTop(),
			shift,
			drop: null,
			frame: null,
			fromX: current.x,
			fromY: current.y,
			armed: false,
			captured,
		};
		// A row the hold selected shows as selected, and lifts once the finger moves it (arm).
		if (immediateLift) current.row.addClass(LIFTED_CLASS);
		// So a redraw detaches it, which ends the drag.
		forgetDrawn(current.row);
		// The release of a lifted press is never a tap.
		cancelClickSwallowTimer();
		host.swallowNextClick = true;
		current.swallowed = true;
		update(current);
	};

	component.registerDomEvent(rowsEl, 'pointerdown', (evt) => {
		if ((evt.pointerType !== 'touch' && evt.pointerType !== 'pen') || !evt.isPrimary) return;
		const isPen = evt.pointerType === 'pen';
		if (isPen && (evt.button !== 0 || evt.shiftKey || evt.ctrlKey || evt.metaKey || evt.altKey)) return;
		// A heading or a text lifts alone, and so does a dragged selection's held row; the other rows stay
		// until the drop redraws.
		const target = targetOf(evt);
		const rows = host.dragsHeadings ? `.${ITEM_CLASS}, .${HEADING_CLASS}, .${TEXT_CLASS}` : `.${ITEM_CLASS}, .${TEXT_CLASS}`;
		const row = target && ownClosest(rowsEl, target, rows);
		if (!row || row.hasClass(CARD_CLASS) || target?.closest(`.${COLLAPSE_CLASS}`) || target?.closest('textarea')) return;
		if (host.sorted && (!host.selectsOnHold || row.hasClass(TEXT_CLASS))) return;
		const started: Press = { pointerId: evt.pointerId, isPen, row, startX: evt.clientX, startY: evt.clientY, x: evt.clientX, y: evt.clientY, timer: null, lift: null, swallowed: false };
		started.timer = rowsEl.win.setTimeout(() => lift(started), HOLD_MS);
		row.addClass(PRESSED_CLASS);
		press = started;
	});
	onElementWindow(component, rowsEl, (win) => {
		component.registerDomEvent(
			win,
			'pointerdown',
			(evt) => {
				if (rowsEl.win !== win) return;
				if (swallowTimer !== null) {
					cancelClickSwallowTimer();
					host.swallowNextClick = false;
				}
				// A press whose release never reached the view is over, and any settling drop finishes first.
				if (evt.isPrimary) {
					if (press?.swallowed) host.swallowNextClick = false;
					endPress();
				}
			},
			{ capture: true },
		);
		component.registerDomEvent(win, 'pointermove', (evt) => {
			if (rowsEl.win !== win || !press || press.pointerId !== evt.pointerId) return;
			press.x = evt.clientX;
			press.y = evt.clientY;
			if (press.lift) {
				if (!press.lift.armed && Math.hypot(press.x - press.lift.fromX, press.y - press.lift.fromY) > MOVE_TOLERANCE_PX) arm(press, press.lift);
				update(press);
				if (press?.lift) keepScrolling(press);
			} else if (press.timer !== null && Math.hypot(evt.clientX - press.startX, evt.clientY - press.startY) > MOVE_TOLERANCE_PX) {
				// The touch or pen move is a scroll. The press stays open until release.
				rowsEl.win.clearTimeout(press.timer);
				press.timer = null;
				press.row.removeClass(PRESSED_CLASS);
			}
		});
		component.registerDomEvent(win, 'pointerup', (evt) => {
			if (rowsEl.win !== win || !press || press.pointerId !== evt.pointerId) return;
			const ending = press;
			const lift = ending.lift;
			if (ending.swallowed) releaseClickSwallow(CLICK_SWALLOW_FALLBACK_MS);
			if (!lift || !lift.armed || !lift.shuffle) {
				endPress();
				return;
			}
			const line = lift.item.line;
			const drop = lift.drop;
			const stillThere = ending.row.isConnected;
			if (ending.timer !== null) rowsEl.win.clearTimeout(ending.timer);
			ending.row.removeClass(PRESSED_CLASS);
			press = null;
			ending.lift = null;
			releasePointer(ending, lift);
			// A redraw since the last move or during settle means the drop's lines may be stale.
			const onDrop =
				line !== null && drop && stillThere
					? () => {
							if (!ending.row.isConnected || lift.item.line !== line) return;
							host.drop(line, drop);
						}
					: null;
			let cleaned = false;
			let flush: (() => void) | null = null;
			const cleanup = (): void => {
				cleaned = true;
				if (flush && flushSettle === flush) flushSettle = null;
				untrackLift(lift);
				ending.row.removeAttribute(COUNT_ATTR);
				ending.row.removeClass(LIFTED_CLASS);
				ending.row.setCssProps({ [LIFT_OFFSET]: '', [LIFT_OFFSET_X]: '' });
			};
			flush = lift.shuffle.settle(onDrop, cleanup);
			if (!cleaned) flushSettle = flush;
		});
		component.registerDomEvent(win, 'pointercancel', (evt) => {
			if (rowsEl.win !== win || press?.pointerId !== evt.pointerId) return;
			if (press.swallowed) releaseClickSwallow();
			endPress();
		});
		component.registerDomEvent(win, 'blur', () => {
			if (rowsEl.win !== win) return;
			if (press?.swallowed) releaseClickSwallow();
			endPress();
		});
	});
	component.registerDomEvent(rowsEl, 'lostpointercapture', (evt) => {
		if (evt.target === rowsEl && press?.lift?.captured && press.pointerId === evt.pointerId) {
			releaseClickSwallow();
			endPress();
		}
	});
	// Non-passive, to stop the scroll once a row is lifted. It cancels nothing before that, so a swipe
	// still scrolls.
	component.registerDomEvent(
		rowsEl,
		'touchmove',
		(evt) => {
			if (!press?.lift) return;
			evt.preventDefault();
			evt.stopPropagation();
		},
		{ passive: false },
	);
	component.register(() => {
		cancelClickSwallowTimer();
		endPress();
	});
}
