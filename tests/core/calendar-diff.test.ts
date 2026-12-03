import { describe, expect, test } from 'vitest';
import {
	diffFileEvents,
	diffServerEvents,
	type RecordedEvent,
	type ServerEventSummary,
} from '../../src/core/calendar-diff';
import type { DesiredEvent } from '../../src/core/calendar-items';

const desired = (overrides: Partial<DesiredEvent> = {}): DesiredEvent => ({
	id: 'pl1-aaa',
	summary: 'Buy milk',
	day: '2026-12-05',
	time: '09:00',
	atDefaultHour: true,
	description: 'obsidian://open?vault=V&file=List.md',
	pastDays: -1,
	...overrides,
});

const recorded = (overrides: Partial<RecordedEvent> = {}): RecordedEvent => ({
	id: 'pl1-aaa',
	summary: 'Buy milk',
	day: '2026-12-05',
	time: '09:00',
	atDefaultHour: true,
	description: 'obsidian://open?vault=V&file=List.md',
	...overrides,
});

const serverEvent = (overrides: Partial<ServerEventSummary> = {}): ServerEventSummary => ({
	id: 'pl1-aaa',
	summary: 'Buy milk',
	day: '2026-12-05',
	time: '09:00',
	description: 'obsidian://open?vault=V&file=List.md',
	triggerSeconds: 0,
	hasAlarm: true,
	...overrides,
});

describe('diffFileEvents', () => {
	test('creates new events unless pastDays > 2 (edge case 5)', () => {
		const ops = diffFileEvents(
			[
				desired({ id: 'pl1-two-days-past', pastDays: 2 }),
				desired({ id: 'pl1-three-days-past', pastDays: 3 }),
			],
			undefined,
		);
		expect(ops).toEqual([{ kind: 'create', event: desired({ id: 'pl1-two-days-past', pastDays: 2 }) }]);
	});

	test('keeps already-recorded past events synced even when pastDays > 2', () => {
		const ev = desired({ id: 'pl1-old', summary: 'Edited', pastDays: 10 });
		const rec = { 'pl1-old': recorded({ id: 'pl1-old', summary: 'Old' }) };
		expect(diffFileEvents([ev], rec)).toEqual([{ kind: 'update', event: ev }]);
	});

	test('compares atDefaultHour events by day only unless forceDefaultHour is true (edges 23, 24)', () => {
		const ev = desired({ time: '10:00', atDefaultHour: true });
		const rec = { 'pl1-aaa': recorded({ time: '09:00', atDefaultHour: true }) };
		expect(diffFileEvents([ev], rec)).toEqual([]);
		expect(diffFileEvents([ev], rec, { forceDefaultHour: true })).toEqual([{ kind: 'update', event: ev }]);
	});

	test('treats switching between default hour and explicit ⏰ at the same hour as a change', () => {
		const explicit = desired({ time: '09:00', atDefaultHour: false });
		const rec = { 'pl1-aaa': recorded({ time: '09:00', atDefaultHour: true }) };
		expect(diffFileEvents([explicit], rec)).toEqual([{ kind: 'update', event: explicit }]);
	});

	test('treats inDoubt events as always different (edge case 15)', () => {
		const ev = desired();
		const rec = { 'pl1-aaa': recorded({ inDoubt: true }) };
		expect(diffFileEvents([ev], rec)).toEqual([{ kind: 'update', event: ev }]);
	});

	test('skips refused events until their desired values change', () => {
		const ev = desired();
		const rec = { 'pl1-aaa': recorded({ refused: true }) };
		expect(diffFileEvents([ev], rec)).toEqual([]);
		const changed = desired({ summary: 'Buy oat milk' });
		expect(diffFileEvents([changed], rec)).toEqual([{ kind: 'update', event: changed }]);
	});

	test('deletes recorded events no longer desired', () => {
		const rec = { 'pl1-gone': recorded({ id: 'pl1-gone' }) };
		expect(diffFileEvents([], rec)).toEqual([{ kind: 'delete', id: 'pl1-gone' }]);
	});
});

describe('diffServerEvents', () => {
	test('ignores non-pl1- server events and deletes orphaned pl1- events', () => {
		const ops = diffServerEvents([], [
			serverEvent({ id: 'user-event-1' }),
			serverEvent({ id: 'pl1-orphan' }),
		]);
		expect(ops).toEqual([{ kind: 'delete', id: 'pl1-orphan' }]);
	});

	test('skips creating events with pastDays > 2 unless already on the server', () => {
		const pastNew = desired({ id: 'pl1-past-new', pastDays: 3 });
		const pastExisting = desired({ id: 'pl1-past-existing', summary: 'Updated', pastDays: 5 });
		const ops = diffServerEvents(
			[pastNew, pastExisting],
			[serverEvent({ id: 'pl1-past-existing', summary: 'Old' })],
		);
		expect(ops).toEqual([{ kind: 'update', event: pastExisting }]);
	});

	test('compares atDefaultHour by day only and checks hasAlarm and triggerSeconds === 0', () => {
		const evDefault = desired({ id: 'pl1-def', time: '10:00', atDefaultHour: true });
		const evNoAlarm = desired({ id: 'pl1-noalarm' });
		const evWrongTrigger = desired({ id: 'pl1-trig' });

		const ops = diffServerEvents(
			[evDefault, evNoAlarm, evWrongTrigger],
			[
				serverEvent({ id: 'pl1-def', time: '09:00' }),
				serverEvent({ id: 'pl1-noalarm', hasAlarm: false }),
				serverEvent({ id: 'pl1-trig', triggerSeconds: -300 }),
			],
		);
		expect(ops).toEqual([
			{ kind: 'update', event: evNoAlarm },
			{ kind: 'update', event: evWrongTrigger },
		]);
	});
});
