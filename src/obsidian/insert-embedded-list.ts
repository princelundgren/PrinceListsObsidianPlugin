import { FuzzySuggestModal, Notice, type App, type Editor, type TFile } from 'obsidian';
import { formatEmbeddedListBlock } from '../core/block-source';
import { isMarkerValue } from '../core/frontmatter';

class EmbeddedListPickerModal extends FuzzySuggestModal<TFile> {
	private readonly duplicateNames: Set<string>;

	constructor(
		app: App,
		private readonly lists: readonly TFile[],
		private readonly onPick: (file: TFile) => void,
	) {
		super(app);
		this.setPlaceholder('Choose a list to embed');
		const counts = new Map<string, number>();
		for (const file of lists) counts.set(file.basename, (counts.get(file.basename) ?? 0) + 1);
		this.duplicateNames = new Set(Array.from(counts.entries()).filter(([, count]) => count > 1).map(([name]) => name));
	}

	getItems(): TFile[] {
		return [...this.lists];
	}

	getItemText(file: TFile): string {
		const folder = file.parent?.path;
		return this.duplicateNames.has(file.basename) && folder && folder !== '/' ? `${file.basename} (${folder})` : file.basename;
	}

	onChooseItem(file: TFile): void {
		this.onPick(file);
	}
}

/**
 * Opens a fuzzy picker of every PrinceLists note in the vault (excluding `sourcePath`) and inserts
 * a `princelists` code block linking the chosen list at the editor's cursor.
 */
export function openInsertEmbeddedList(app: App, editor: Editor, sourcePath: string): void {
	const lists = app.vault
		.getMarkdownFiles()
		.filter((file) => file.path !== sourcePath && isMarkerValue(app.metadataCache.getFileCache(file)?.frontmatter))
		.sort((a, b) => a.basename.localeCompare(b.basename) || a.path.localeCompare(b.path));
	if (lists.length === 0) {
		new Notice('No lists to insert.');
		return;
	}
	new EmbeddedListPickerModal(app, lists, (file) => {
		const linkText = app.metadataCache.fileToLinktext(file, sourcePath, true);
		const block = formatEmbeddedListBlock(linkText, editor.getCursor('from').ch === 0);
		editor.replaceSelection(block);
	}).open();
}
