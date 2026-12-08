// @vitest-environment jsdom
import './obsidian-dom';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { EditorView } from '@codemirror/view';
import type { CardHost } from '../../src/view/card-host';
import type { NotesSource } from '../../src/view/notes-source';

vi.mock('obsidian', () => ({
	Platform: { isDesktop: true, isMobile: false, isPhone: false },
	Notice: class {},
	Modal: class {},
	Menu: class {},
	ItemView: class {},
	Component: class {},
	MarkdownRenderChild: class {},
	AbstractInputSuggest: class {},
	FuzzySuggestModal: class {},
	htmlToMarkdown: (html: string) => html,
	setIcon: () => {},
	setTooltip: () => {},
}));

vi.mock('../../src/view/notes-blocks', () => ({
	drawnBlocksField: () => [],
	NOTES_BLOCK_CLASS: 'princelists-notes-block',
}));

vi.mock('../../src/view/notes-drawing', () => ({
	notesDrawing: () => [],
}));

vi.mock('../../src/view/notes-picture-controls', () => ({
	clearSelectedPictures: () => {},
	handlePictureClick: () => false,
	handlePictureMouseDown: () => false,
	handlePicturePointerDown: () => false,
	pictureControlsLifecycle: () => [],
}));

vi.mock('../../src/view/format', () => ({
	buildFormatBar: () => {},
}));

const { showNotesEditor } = await import('../../src/view/notes-editor');

const migrationCallbacks = new WeakMap<HTMLElement, Set<(win: Window) => void>>();
const editors: EditorView[] = [];
let cleanups: Array<() => void> = [];
let restoreMigrate: (() => void) | null = null;

beforeEach(() => {
	vi.clearAllMocks();
	document.body.replaceChildren();
	cleanups = [];
	const spy = vi.spyOn(HTMLElement.prototype, 'onWindowMigrated').mockImplementation(function (
		this: HTMLElement,
		callback: (win: Window) => void,
	) {
		let set = migrationCallbacks.get(this);
		if (!set) {
			set = new Set();
			migrationCallbacks.set(this, set);
		}
		set.add(callback);
		return () => {
			set?.delete(callback);
		};
	});
	restoreMigrate = () => spy.mockRestore();
});

afterEach(() => {
	for (const editor of editors.splice(0)) editor.destroy();
	for (const cb of cleanups.splice(0)) cb();
	restoreMigrate?.();
	restoreMigrate = null;
});

function makeSource(): NotesSource {
	return {
		kind: 'notes',
		read: () => ({ markdown: 'Hello', from: 0, to: 1 }),
		open: () => 'Hello',
		visitStart: () => null,
		visitText: () => null,
		indentUnit: () => '\t',
		fits: () => true,
		save: () => ({ skipped: true }),
		close: () => {},
	} as unknown as NotesSource;
}

function makeHost(contentEl: HTMLElement): CardHost {
	return {
		contentEl,
		sourcePath: 'List.md',
		register(cb: () => void) {
			cleanups.push(cb);
		},
	} as unknown as CardHost;
}

function makeSecondWindow(): { secondWin: Window; secondDoc: Document } {
	const iframe = document.body.appendChild(document.createElement('iframe'));
	return { secondWin: iframe.contentWindow!, secondDoc: iframe.contentDocument! };
}

function fireMigrated(el: HTMLElement, targetWin: Window): void {
	for (const cb of migrationCallbacks.get(el) ?? []) cb(targetWin);
}

describe('showNotesEditor CodeMirror root (#650)', () => {
	test('uses view.contentEl.doc as root even when area is detached outside any document', () => {
		const { secondDoc } = makeSecondWindow();
		const contentEl = document.createElement('div');
		secondDoc.body.appendChild(contentEl);
		const view = makeHost(contentEl);

		// area is not in any document yet (same as openCard, redraw, openNewText).
		const area = document.createElement('div');
		const editor = showNotesEditor(view, makeSource(), area);
		editors.push(editor);

		expect(editor.root).toBe(secondDoc);

		contentEl.appendChild(area);
		editor.contentDOM.focus();
		expect(editor.hasFocus).toBe(true);
	});

	test('updates open editors root on window migration and migrating back', () => {
		const contentEl = document.body.appendChild(document.createElement('div'));
		const area = contentEl.appendChild(document.createElement('div'));
		const view = makeHost(contentEl);

		const editor = showNotesEditor(view, makeSource(), area);
		editors.push(editor);
		expect(editor.root).toBe(document);

		// Move contentEl to a pop-out window.
		const { secondWin, secondDoc } = makeSecondWindow();
		secondDoc.body.appendChild(contentEl);
		fireMigrated(contentEl, secondWin);

		expect(editor.root).toBe(secondDoc);
		editor.contentDOM.focus();
		expect(editor.hasFocus).toBe(true);

		// Move contentEl back to the main window.
		document.body.appendChild(contentEl);
		fireMigrated(contentEl, window);

		expect(editor.root).toBe(document);
		editor.contentDOM.focus();
		expect(editor.hasFocus).toBe(true);
	});

	test('does not call setRoot on a destroyed editor after window migration', () => {
		const contentEl = document.body.appendChild(document.createElement('div'));
		const area = contentEl.appendChild(document.createElement('div'));
		const view = makeHost(contentEl);

		const editor = showNotesEditor(view, makeSource(), area);
		const setRootSpy = vi.spyOn(editor, 'setRoot');
		editor.destroy();

		const { secondWin, secondDoc } = makeSecondWindow();
		secondDoc.body.appendChild(contentEl);
		fireMigrated(contentEl, secondWin);

		expect(setRootSpy).not.toHaveBeenCalled();
	});

	test('updates existing editor root on reuse when contentEl moved documents', () => {
		const contentEl = document.body.appendChild(document.createElement('div'));
		const area = contentEl.appendChild(document.createElement('div'));
		const view = makeHost(contentEl);

		const first = showNotesEditor(view, makeSource(), area);
		editors.push(first);
		expect(first.root).toBe(document);

		const { secondDoc } = makeSecondWindow();
		secondDoc.body.appendChild(contentEl);

		const reused = showNotesEditor(view, makeSource(), area);
		expect(reused).toBe(first);
		expect(reused.root).toBe(secondDoc);
	});

	test('re-registers window migration when the host reloads after unload', () => {
		const contentEl = document.body.appendChild(document.createElement('div'));
		const area = contentEl.appendChild(document.createElement('div'));
		const view = makeHost(contentEl);

		const first = showNotesEditor(view, makeSource(), area);
		first.destroy();
		for (const cb of cleanups.splice(0)) cb();

		const secondArea = contentEl.appendChild(document.createElement('div'));
		const second = showNotesEditor(view, makeSource(), secondArea);
		editors.push(second);

		const { secondWin, secondDoc } = makeSecondWindow();
		secondDoc.body.appendChild(contentEl);
		fireMigrated(contentEl, secondWin);

		expect(second.root).toBe(secondDoc);
	});
});
