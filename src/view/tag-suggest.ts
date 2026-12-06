import { AbstractInputSuggest, setIcon } from 'obsidian';
import { listStripTags } from '../core/display';
import { tagChoices, type TagChoice } from '../core/tag-choices';
import type { CardHost } from './card-host';

/** What a tag type-ahead serves: the tags it leaves out, and what choosing one does. */
export interface TagTarget {
	/** The tags to leave out of the suggestions, read each time they are computed. */
	tagsToLeaveOut(): readonly string[];
	/** Acts on the chosen tag. */
	choose(tag: string): void;
}

/** The list's tags as its strip shows them with nothing lit, the order the tag type-ahead and popovers follow. */
export function stripTagOrder(view: CardHost): string[] {
	const { lines, model, inherited } = view.parse();
	const shown = { showArchived: view.showArchived, archiveDelayMs: view.archiveDelay.ms };
	return listStripTags(lines, model, new Date(), shown, [], inherited);
}

/**
 * A tag type-ahead: the list's tags, as its strip shows them with nothing lit, and the typed tag as
 * new, less the target's tags to leave out. Choosing one calls the target's `choose`.
 */
export class TagSuggest extends AbstractInputSuggest<TagChoice> {
	constructor(
		private readonly listView: CardHost,
		textInputEl: HTMLInputElement,
		private readonly target: TagTarget,
	) {
		super(listView.app, textInputEl);
		// While the suggestions show, their scope takes the keys, and its parent is the app's, not the view's.
		if (listView.handleUndoKey) this.scope.register(['Mod'], 'z', (evt) => listView.handleUndoKey?.(evt) ?? true);
		if (listView.handleRedoKey) this.scope.register(['Mod', 'Shift'], 'z', (evt) => listView.handleRedoKey?.(evt) ?? true);
	}

	protected override getSuggestions(query: string): TagChoice[] {
		return tagChoices(stripTagOrder(this.listView), this.target.tagsToLeaveOut(), query);
	}

	// The icon and text are the plugin's own elements in Obsidian's row, so its styles reach only them.
	override renderSuggestion(choice: TagChoice, el: HTMLElement): void {
		setIcon(el.createSpan({ cls: 'princelists-tag-suggestion-icon' }), 'tag');
		el.createSpan({ text: choice.isNew ? `New tag: #${choice.tag}` : `#${choice.tag}` });
	}

	override selectSuggestion(choice: TagChoice): void {
		this.target.choose(choice.tag);
	}
}
