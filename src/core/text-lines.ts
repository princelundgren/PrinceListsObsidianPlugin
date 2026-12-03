import { blockKeys, modelBlockKeys, replaceRun, UnsafeEditError } from './edit-check';
import { listNoteUnclosedBlock } from './edit-list-note';
import { dominantEol, type Line } from './lines';
import { fileRun, planWrite, type NotesChange, type NotesSpan } from './notes-lines';
import type { ListModel } from './parse';

/**
 * Saves `change` to a text's lines, which may become other blocks as typed, such as a second
 * paragraph, an item or a heading; every block outside them must read as it did. Emptying them keeps
 * the empty lines around them. `from` is the first line it wrote. Throws UnsafeEditError when the blocks
 * around them wouldn't read as they did, or when the lines leave a block open, which would hide the
 * items below.
 */
export function saveTextLines(
	lines: readonly Line[],
	model: ListModel,
	span: NotesSpan,
	change: NotesChange,
): { lines: Line[]; span: NotesSpan; from: number } {
	const write = planWrite(lines, span, change);
	const { from, to, run } = fileRun(lines, write.from, write.to, write.texts);
	const { start, end } = span.range;
	const saved = [...textsOf(lines.slice(start, from)), ...run, ...textsOf(lines.slice(to, end))];
	const text = saved.join('\n');
	if (listNoteUnclosedBlock(text)) throw new UnsafeEditError();
	const eol = dominantEol(lines);
	const asLines = (texts: readonly string[]) => texts.map((line) => ({ text: line, eol }));
	const removed = modelBlockKeys(lines, model).filter((block) => block.start >= start && block.end <= end);
	const edited = replaceRun(lines, model, from, to, asLines(run), {
		removed: removed.map((block) => block.key),
		added: blockKeys(asLines(saved), 0).map((block) => block.key),
	});
	return { lines: edited, span: { ...span, range: write.range }, from };
}

const textsOf = (lines: readonly Line[]) => lines.map((line) => line.text);
