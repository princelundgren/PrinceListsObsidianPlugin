import { NO_LIT_TAGS } from '../core/tags';
import { dismissCard } from './card';
import type { PrinceListView } from './list-view';
import { setActiveRow } from './row-focus';
import { dropTextEditor } from './text-editor';

/**
 * Resets the view to an empty, unfiltered list for TextFileView's per-file `clear()`. Nothing here
 * writes: an empty new item stays when the file switches (spec, "Selecting and adding").
 */
export function clearList(view: PrinceListView): void {
	view.addMenu?.close(false);
	for (const modal of Array.from(view.activeModals)) modal.close();
	view.activeModals.clear();
	view.openModals = 0;
	dismissCard(view);
	dropTextEditor(view);
	view.editing.reset();
	view.editing.text = '';
	view.listTitle = null;
	view.endListNote();
	view.dropListNoteEditor();
	view.listNoteEl = null;
	view.headingField = null;
	view.showArchived = false;
	view.starredOnly = false;
	view.sortBy = 'none';
	view.litTags = NO_LIT_TAGS;
	view.tagStripExpanded = false;
	view.filter = null;
	view.filterField = null;
	view.collapsed.clear();
	view.selection.clear();
	setActiveRow(view, null);
	view.outsideChanges++;
	// Nothing of the old file stays, not even a field with focus, which render() would keep.
	view.listSizerEl.empty();
	// A different file opens at the top; render() keeps the scroll position otherwise.
	view.listScrollEl.scrollTop = 0;
}
