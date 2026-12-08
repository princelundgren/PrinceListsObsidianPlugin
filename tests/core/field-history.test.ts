import { describe, expect, test } from 'vitest';
import { FieldHistory, type FieldState } from '../../src/core/field-history';
import { HISTORY_LIMIT } from '../../src/core/history';

// A field holding `value` with the caret at its end.
function at(value: string): FieldState {
	return { value, start: value.length, end: value.length };
}

describe('FieldHistory', () => {
	test('undoes a run of typing in one step, and redoes it', () => {
		const history = new FieldHistory();
		history.changed(at(''), at('a'), 'insertText');
		history.changed(at('a'), at('ab'), 'insertText');
		expect(history.undo(at('ab'))).toEqual(at(''));
		expect(history.undo(at(''))).toBeNull();
		expect(history.redo(at(''))).toEqual(at('ab'));
		expect(history.redo(at('ab'))).toBeNull();
	});

	test('starts a new step when the kind of change differs', () => {
		const history = new FieldHistory();
		history.changed(at(''), at('ab'), 'insertText');
		history.changed(at('ab'), at('a'), 'deleteContentBackward');
		expect(history.undo(at('a'))).toEqual(at('ab'));
		expect(history.undo(at('ab'))).toEqual(at(''));
	});

	test('starts a new step when typing goes on somewhere else', () => {
		const history = new FieldHistory();
		history.changed(at(''), at('ab'), 'insertText');
		const moved = { value: 'ab', start: 0, end: 0 };
		history.changed(moved, { value: 'xab', start: 1, end: 1 }, 'insertText');
		expect(history.undo({ value: 'xab', start: 1, end: 1 })).toEqual(moved);
		expect(history.undo(moved)).toEqual(at(''));
	});

	test('keeps each format a step of its own', () => {
		const history = new FieldHistory();
		history.changed(at('a'), at('**a**'), 'format');
		history.changed(at('**a**'), at('**a**b'), 'format');
		expect(history.undo(at('**a**b'))).toEqual(at('**a**'));
	});

	test('drops what could be redone once something new changes', () => {
		const history = new FieldHistory();
		history.changed(at(''), at('a'), 'insertText');
		history.undo(at('a'));
		history.changed(at(''), at('b'), 'insertText');
		expect(history.redo(at('b'))).toBeNull();
	});

	test('starts a new step for typing after a redo', () => {
		const history = new FieldHistory();
		history.changed(at(''), at('a'), 'insertText');
		history.undo(at('a'));
		history.redo(at(''));
		history.changed(at('a'), at('ab'), 'insertText');
		expect(history.undo(at('ab'))).toEqual(at('a'));
	});

	test('pairs a change announced before it with the state after it', () => {
		const history = new FieldHistory();
		history.willChange(at('a'), 'insertText');
		history.didChange(at('ab'));
		expect(history.undo(at('ab'))).toEqual(at('a'));
	});

	test('keeps as many steps as the list history, dropping the oldest', () => {
		const history = new FieldHistory();
		for (let i = 0; i <= HISTORY_LIMIT; i++) history.changed(at(String(i)), at(String(i + 1)), 'script');
		let state: FieldState | null = at(String(HISTORY_LIMIT + 1));
		let undone = 0;
		while ((state = history.undo(state ?? at(''))) !== null) {
			undone++;
			expect(state).toEqual(at(String(HISTORY_LIMIT + 1 - undone)));
		}
		expect(undone).toBe(HISTORY_LIMIT);
	});

	test('records a change the view makes as one step, even after an announced change that never happened', () => {
		const history = new FieldHistory();
		history.willChange(at(''), 'deleteContentBackward');
		history.changed(at(''), at('**a**'), 'script');
		history.didChange(at('**a**'));
		expect(history.undo(at('**a**'))).toEqual(at(''));
		expect(history.undo(at(''))).toBeNull();
	});

	test('forgets a change that was announced but never happened', () => {
		// A Backspace at the start of a field sends beforeinput with no input after it.
		const history = new FieldHistory();
		history.changed(at(''), at('abc'), 'insertText');
		history.willChange({ value: 'abc', start: 0, end: 0 }, 'deleteContentBackward');
		expect(history.undo(at('abc'))).toEqual(at(''));
		history.didChange(at(''));
		expect(history.redo(at(''))).toEqual(at('abc'));
		expect(history.undo(at('abc'))).toEqual(at(''));
	});

	test('records nothing for a change that leaves the field as it was', () => {
		const history = new FieldHistory();
		history.changed(at('a'), at('a'), 'insertText');
		expect(history.undo(at('a'))).toBeNull();
	});

	test('undoes a WebKit IME composition sequence in one step (#659)', () => {
		const history = new FieldHistory();
		history.willChange(at(''), 'insertCompositionText');
		history.didChange(at('に'));
		history.willChange(at('に'), 'insertCompositionText');
		history.didChange(at('にほ'));
		history.willChange(at('にほ'), 'insertCompositionText');
		history.didChange(at('にほん'));
		history.willChange(at('にほん'), 'deleteCompositionText');
		history.didChange(at(''));
		history.willChange(at(''), 'insertFromComposition');
		history.didChange(at('日本'));

		expect(history.undo(at('日本'))).toEqual(at(''));
		expect(history.undo(at(''))).toBeNull();
	});

	test('undoes two WebKit IME words in a row in one step each (#659)', () => {
		const history = new FieldHistory();
		for (const [before, after, kind] of [
			[at(''), at('に'), 'insertCompositionText'],
			[at('に'), at('にほん'), 'insertCompositionText'],
			[at('にほん'), at(''), 'deleteCompositionText'],
			[at(''), at('日本'), 'insertFromComposition'],
			[at('日本'), at('日本ご'), 'insertCompositionText'],
			[at('日本ご'), at('日本'), 'deleteCompositionText'],
			[at('日本'), at('日本語'), 'insertFromComposition'],
		] as const) {
			history.willChange(before, kind);
			history.didChange(after);
		}

		expect(history.undo(at('日本語'))).toEqual(at('日本'));
		expect(history.undo(at('日本'))).toEqual(at(''));
		expect(history.undo(at(''))).toBeNull();
	});

	test('undoes a composition replacing selected text or reported only as insertCompositionText in one step (#659)', () => {
		const replaced = new FieldHistory();
		const selected: FieldState = { value: 'old', start: 0, end: 3 };
		replaced.changed(selected, at('に'), 'insertCompositionText');
		replaced.changed(at('に'), at(''), 'deleteCompositionText');
		replaced.changed(at(''), at('日本'), 'insertFromComposition');
		expect(replaced.undo(at('日本'))).toEqual(selected);
		expect(replaced.undo(selected)).toBeNull();

		const singleKind = new FieldHistory();
		singleKind.changed(at(''), at('に'), 'insertCompositionText');
		singleKind.changed(at('に'), at('にほ'), 'insertCompositionText');
		singleKind.changed(at('にほ'), at('にほん'), 'insertCompositionText');
		singleKind.changed(at('にほん'), at('日本'), 'insertCompositionText');
		expect(singleKind.undo(at('日本'))).toEqual(at(''));
		expect(singleKind.undo(at(''))).toBeNull();
	});

	test('leaves no undo step when a composition is canceled back to its starting state (#659)', () => {
		const history = new FieldHistory();
		history.changed(at(''), at('に'), 'insertCompositionText');
		history.changed(at('に'), at(''), 'deleteCompositionText');
		expect(history.undo(at(''))).toBeNull();
	});

	test('groups deleteByComposition with the rest of the composition (#659)', () => {
		const history = new FieldHistory();
		history.changed(at('にほん'), at(''), 'deleteByComposition');
		history.changed(at(''), at('にほ'), 'insertCompositionText');
		history.changed(at('にほ'), at(''), 'deleteCompositionText');
		history.changed(at(''), at('日本'), 'insertFromComposition');
		expect(history.undo(at('日本'))).toEqual(at('にほん'));
		expect(history.undo(at('にほん'))).toBeNull();
	});

	test('preserves earlier steps and starts a fresh step after a canceled composition (#659)', () => {
		const undone = new FieldHistory();
		undone.changed(at(''), at('a'), 'insertText');
		undone.changed(at('a'), at('aに'), 'insertCompositionText');
		undone.changed(at('aに'), at('a'), 'deleteCompositionText');
		expect(undone.undo(at('a'))).toEqual(at(''));
		expect(undone.undo(at(''))).toBeNull();

		const typed = new FieldHistory();
		typed.changed(at(''), at('a'), 'insertText');
		typed.changed(at('a'), at('aに'), 'insertCompositionText');
		typed.changed(at('aに'), at('a'), 'deleteCompositionText');
		typed.changed(at('a'), at('ab'), 'insertText');
		expect(typed.undo(at('ab'))).toEqual(at('a'));
		expect(typed.undo(at('a'))).toEqual(at(''));
		expect(typed.undo(at(''))).toBeNull();

		const recomposed = new FieldHistory();
		recomposed.changed(at(''), at('a'), 'insertText');
		recomposed.changed(at('a'), at('aに'), 'insertCompositionText');
		recomposed.changed(at('aに'), at('a'), 'deleteCompositionText');
		recomposed.changed(at('a'), at('aほ'), 'insertCompositionText');
		expect(recomposed.undo(at('aほ'))).toEqual(at('a'));
		expect(recomposed.undo(at('a'))).toEqual(at(''));
		expect(recomposed.undo(at(''))).toBeNull();
	});

	test('keeps selection-only composition updates linked to the same step (#659)', () => {
		const history = new FieldHistory();
		const highlighted: FieldState = { value: 'にほん', start: 0, end: 3 };
		history.changed(at(''), at('にほん'), 'insertCompositionText');
		history.changed(at('にほん'), highlighted, 'insertCompositionText');
		history.changed(highlighted, at(''), 'deleteCompositionText');
		history.changed(at(''), at('日本'), 'insertFromComposition');
		expect(history.undo(at('日本'))).toEqual(at(''));
		expect(history.undo(at(''))).toBeNull();
	});

	test('closes the composition run on a no-op insertFromComposition (#659)', () => {
		const history = new FieldHistory();
		history.changed(at(''), at('にほん'), 'insertCompositionText');
		history.changed(at('にほん'), at('にほん'), 'insertFromComposition');
		history.changed(at('にほん'), at('にほんご'), 'insertCompositionText');
		expect(history.undo(at('にほんご'))).toEqual(at('にほん'));
		expect(history.undo(at('にほん'))).toEqual(at(''));
	});

	test('drops a reconversion that returns to its starting state on a same-value update (#659)', () => {
		const highlighted: FieldState = { value: 'にほん', start: 0, end: 3 };
		for (const commitKind of ['insertFromComposition', 'insertCompositionText']) {
			const history = new FieldHistory();
			history.changed(at('にほん'), at(''), 'deleteByComposition');
			history.changed(at(''), highlighted, 'insertCompositionText');
			history.changed(highlighted, at('にほん'), commitKind);
			expect(history.undo(at('にほん'))).toBeNull();
		}
	});

	test('drops a composition that commits the same text as a replaced selection (#659)', () => {
		const history = new FieldHistory();
		const selected: FieldState = { value: '日本', start: 0, end: 2 };
		history.changed(selected, at('に'), 'insertCompositionText');
		history.changed(at('に'), at('にほん'), 'insertCompositionText');
		history.changed(at('にほん'), at(''), 'deleteCompositionText');
		history.changed(at(''), at('日本'), 'insertFromComposition');
		expect(history.undo(at('日本'))).toBeNull();
	});
});
