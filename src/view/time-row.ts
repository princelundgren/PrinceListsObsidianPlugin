import { getLanguage, Platform, setIcon } from 'obsidian';
import { formatTime } from '../core/reminder';
import { labelBy } from './dom';

export const ADD_TIME_CLASS = 'princelists-add-time';
export const REMOVE_TIME_CLASS = 'princelists-remove-time';
const TIME_ROW_CLASS = 'princelists-time-row';
const TIME_FIELD_CLASS = 'princelists-time-field';

/** A time row's controls, which its owner shows or hides as the lines read. */
export interface TimeRow {
	row: HTMLElement;
	addTime: HTMLElement;
	/** On desktop a text field, on a phone or tablet the platform's time input. */
	time: HTMLInputElement;
	removeTime: HTMLElement;
	/** "Mixed" between the label and the box, hidden until its owner shows it. */
	mixed: HTMLElement;
}

/**
 * Adds a "Time" label, a hidden "Mixed", and one box that holds Add time, or the time
 * field and ×, so adding or removing a time resizes nothing.
 */
export function buildTimeRow(parent: HTMLElement): TimeRow {
	const row = parent.createDiv({ cls: TIME_ROW_CLASS });
	const timeLabel = row.createSpan({ cls: 'princelists-time-label', text: 'Time' });
	const mixed = row.createSpan({ cls: 'princelists-time-mixed', text: 'Mixed' });
	mixed.hide();
	const timeBox = row.createDiv({ cls: 'princelists-time-box' });
	const addTime = timeBox.createEl('button', { cls: ADD_TIME_CLASS, text: 'Add time' });
	const time = timeBox.createEl('input', {
		cls: TIME_FIELD_CLASS,
		type: Platform.isMobile ? 'time' : 'text',
		attr: { autocomplete: 'off', spellcheck: 'false' },
	});
	labelBy(time, timeLabel);
	const removeTime = timeBox.createEl('button', { cls: REMOVE_TIME_CLASS, attr: { 'aria-label': 'Remove time' } });
	setIcon(removeTime, 'x');
	return { row, addTime, time, removeTime, mixed };
}

/** Shows `time`, HH:MM, as the time input holds it, or in the text field as a row's time label writes it. */
export function showTime(field: HTMLInputElement, time: string): void {
	field.value = field.type === 'time' ? time : formatTime(time, getLanguage());
}
