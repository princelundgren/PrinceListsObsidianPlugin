import { edgeStep, MOVE_TOLERANCE_PX, overGrid, overRow } from '../core/touch-drag';
import { targetOf } from './dom';
import type { RowDragHost } from './drag-host';
import { ADD_KIND_ATTR, aimFor, applyDrop, kindOf, showAim, type AddDrop, type AddMenuDrag, type DraggableAddKind } from './drag-add-menu';
import { GALLERY_TILE_CLASS } from './gallery-tile';
import type { PrinceListView } from './list-view';
import { shownRows } from './move';
import { ownElements } from './own-rows';
import { LINE_ATTR, lineOf } from './render-list';
import { clickSwallower } from './swallow-click';

const LIFTED_CLASS = 'princelists-new-item-lifted';
const DRAGGING_MENU_CLASS = 'princelists-add-menu-dragging';

interface TouchPress {
	kind: DraggableAddKind;
	pill: HTMLElement;
	pointerId: number;
	startX: number;
	startY: number;
	x: number;
	y: number;
	armed: boolean;
	leftEdge: boolean;
	frame: number | null;
	drop: AddDrop | null;
	marked: HTMLElement | null;
}

/** Touch drag-to-place for speed-dial pills on mobile, with edge scrolling and click guarding. */
export function enableTouchDragMenu(
	view: PrinceListView,
	menuEl: HTMLElement,
	edgeScroll: RowDragHost['edgeScroll'],
	closeMenu: () => void,
): AddMenuDrag {
	const rowsEl = view.listScrollEl;
	const swallow = clickSwallower();
	let press: TouchPress | null = null;

	const endPress = (): void => {
		if (!press) return;
		if (press.frame !== null) window.cancelAnimationFrame(press.frame);
		showAim(rowsEl, press, null);
		press.pill.removeClass(LIFTED_CLASS);
		press.pill.setCssProps({ '--princelists-lift-x': '', '--princelists-lift-y': '' });
		menuEl.removeClass(DRAGGING_MENU_CLASS);
		press = null;
		swallow.releaseSoon();
	};

	const update = (current: TouchPress): void => {
		current.pill.setCssProps({ '--princelists-lift-x': `${current.x - current.startX}px`, '--princelists-lift-y': `${current.y - current.startY}px` });
		if (!current.armed) return;
		const list = rowsEl.getBoundingClientRect();
		const bottom = edgeScroll ? edgeScroll.visibleBottomEl.getBoundingClientRect().top : list.bottom;
		const inList = current.x >= list.left && current.x <= list.right && current.y >= list.top && current.y <= bottom;
		const boxes = ownElements(rowsEl, `[${LINE_ATTR}]`).map((el) => {
			const { top, bottom: end, left, right } = el.getBoundingClientRect();
			return { line: lineOf(el) as number, top, bottom: end, left, right, horizontal: el.hasClass(GALLERY_TILE_CLASS) };
		});
		const over = boxes.some((b) => b.horizontal) ? overGrid(boxes, current.x, current.y) : overRow(boxes, current.y);
		showAim(rowsEl, current, inList ? aimFor(current.kind, shownRows(rowsEl), over) : null);
	};

	const step = (current: TouchPress): number =>
		edgeScroll ? edgeStep(current.y, edgeScroll.scrollEl.getBoundingClientRect().top, edgeScroll.visibleBottomEl.getBoundingClientRect().top) : 0;

	const keepScrolling = (current: TouchPress): void => {
		if (step(current) === 0) current.leftEdge = true;
		if (!edgeScroll || !current.armed || !current.leftEdge || current.frame !== null || step(current) === 0) return;
		current.frame = window.requestAnimationFrame(() => {
			current.frame = null;
			if (press !== current) return;
			const before = edgeScroll.scrollEl.scrollTop;
			edgeScroll.scrollEl.scrollTop += step(current);
			update(current);
			if (edgeScroll.scrollEl.scrollTop !== before) keepScrolling(current);
		});
	};

	view.registerDomEvent(menuEl, 'pointerdown', (evt) => {
		if (evt.pointerType !== 'touch' || !evt.isPrimary) return;
		swallow.reset();
		const pill = targetOf(evt)?.closest<HTMLElement>(`[${ADD_KIND_ATTR}]`) ?? null;
		const kind = kindOf(pill);
		if (!pill || !kind) return;
		endPress();
		pill.setPointerCapture(evt.pointerId);
		press = {
			kind,
			pill,
			pointerId: evt.pointerId,
			startX: evt.clientX,
			startY: evt.clientY,
			x: evt.clientX,
			y: evt.clientY,
			armed: false,
			leftEdge: false,
			frame: null,
			drop: null,
			marked: null,
		};
	});

	view.registerDomEvent(menuEl, 'pointermove', (evt) => {
		if (!press || press.pointerId !== evt.pointerId) return;
		press.x = evt.clientX;
		press.y = evt.clientY;
		if (!press.armed && Math.hypot(press.x - press.startX, press.y - press.startY) > MOVE_TOLERANCE_PX) {
			press.armed = true;
			swallow.set();
			press.pill.addClass(LIFTED_CLASS);
			menuEl.addClass(DRAGGING_MENU_CLASS);
		}
		update(press);
		keepScrolling(press);
	});

	view.registerDomEvent(menuEl, 'pointerup', (evt) => {
		if (!press || press.pointerId !== evt.pointerId) return;
		press.x = evt.clientX;
		press.y = evt.clientY;
		update(press);
		const armed = press.armed;
		const dropped = armed ? press.drop : null;
		endPress();
		if (armed) {
			closeMenu();
			if (dropped) applyDrop(view, dropped);
		}
	});

	for (const ending of ['pointercancel', 'lostpointercapture'] as const) {
		view.registerDomEvent(menuEl, ending, (evt) => {
			if (press?.pointerId === evt.pointerId) endPress();
		});
	}

	view.registerDomEvent(
		menuEl,
		'touchmove',
		(evt) => {
			if (!press) return;
			evt.preventDefault();
			evt.stopPropagation();
		},
		{ passive: false },
	);

	// Suppress Obsidian's long-press context menu on mobile pills.
	view.registerDomEvent(menuEl, 'contextmenu', (evt) => {
		evt.preventDefault();
		evt.stopPropagation();
	});

	view.register(() => {
		swallow.reset();
		endPress();
	});

	return {
		swallowsClick: () => swallow.take(),
		cancel: () => {
			if (!press) return;
			swallow.reset();
			endPress();
		},
	};
}
