import type { DesiredEvent } from './calendar-items';

const PAST_CREATE_CUTOFF_DAYS = 2;
const CANONICAL_EVENT_ID = /^pl1-[0-9a-f]{64}$/;

/** True when `id` matches PrinceLists' canonical `pl1-<64 lowercase hex>` event ID format. */
export function isValidEventId(id: string): boolean {
	return CANONICAL_EVENT_ID.test(id);
}

export interface RecordedEvent {
	id: string;
	summary: string;
	day: string;
	time: string;
	atDefaultHour: boolean;
	description: string;
	inDoubt?: boolean;
	refused?: boolean;
}

export interface ServerEventSummary {
	id: string;
	summary: string;
	day: string;
	time: string;
	description: string;
	triggerSeconds: number | null;
	hasAlarm: boolean;
}

/** Keyed by file path, then event ID; an empty `{}` marks a known file with no events. */
export type CalendarRecord = Record<string, Record<string, RecordedEvent>>;

export type SyncOp =
	| { kind: 'create'; event: DesiredEvent }
	| { kind: 'update'; event: DesiredEvent }
	| { kind: 'delete'; id: string };

/** Converts a desired event into a record entry, omitting transient `pastDays`. */
export function toRecordedEvent(
	event: DesiredEvent,
	flags?: { inDoubt?: boolean; refused?: boolean },
): RecordedEvent {
	const entry: RecordedEvent = {
		id: event.id,
		summary: event.summary,
		day: event.day,
		time: event.time,
		atDefaultHour: event.atDefaultHour,
		description: event.description,
	};
	if (flags?.inDoubt) entry.inDoubt = true;
	if (flags?.refused) entry.refused = true;
	return entry;
}

/** Computes the creates, updates, and deletes needed to bring one file's record in step with `desired`. */
export function diffFileEvents(
	desired: DesiredEvent[],
	recorded: Record<string, RecordedEvent> | undefined,
	options?: { forceDefaultHour?: boolean },
): SyncOp[] {
	const rec = recorded ?? {};
	const forceDefaultHour = options?.forceDefaultHour ?? false;
	const desiredIds = new Set<string>();
	const ops: SyncOp[] = [];

	for (const event of desired) {
		desiredIds.add(event.id);
		const prev = rec[event.id];
		if (!prev) {
			if (event.pastDays <= PAST_CREATE_CUTOFF_DAYS) ops.push({ kind: 'create', event });
			continue;
		}
		const same = sameAsRecorded(event, prev, forceDefaultHour);
		if (prev.refused) {
			if (!same) ops.push({ kind: 'update', event });
			continue;
		}
		if (prev.inDoubt || !same) ops.push({ kind: 'update', event });
	}

	for (const id of Object.keys(rec)) {
		if (!desiredIds.has(id)) ops.push({ kind: 'delete', id });
	}

	return ops;
}

/** Computes the creates, updates, and deletes needed to reconcile the server's `pl1-` events with `desiredAll`. */
export function diffServerEvents(
	desiredAll: DesiredEvent[],
	serverEvents: ServerEventSummary[],
	options?: { forceDefaultHour?: boolean },
): SyncOp[] {
	const forceDefaultHour = options?.forceDefaultHour ?? false;
	const serverById = new Map<string, ServerEventSummary>();
	for (const event of serverEvents) {
		if (isValidEventId(event.id)) serverById.set(event.id, event);
	}

	const desiredIds = new Set<string>();
	const ops: SyncOp[] = [];

	for (const event of desiredAll) {
		desiredIds.add(event.id);
		const existing = serverById.get(event.id);
		if (!existing) {
			if (event.pastDays <= PAST_CREATE_CUTOFF_DAYS) ops.push({ kind: 'create', event });
			continue;
		}
		if (!sameAsServer(event, existing, forceDefaultHour)) ops.push({ kind: 'update', event });
	}

	for (const id of serverById.keys()) {
		if (!desiredIds.has(id)) ops.push({ kind: 'delete', id });
	}

	return ops;
}

function sameAsRecorded(event: DesiredEvent, prev: RecordedEvent, forceDefaultHour: boolean): boolean {
	if (
		prev.summary !== event.summary
		|| prev.description !== event.description
		|| prev.day !== event.day
		|| prev.atDefaultHour !== event.atDefaultHour
	) {
		return false;
	}
	if (event.atDefaultHour && !forceDefaultHour) return true;
	return prev.time === event.time;
}

function sameAsServer(event: DesiredEvent, server: ServerEventSummary, forceDefaultHour: boolean): boolean {
	if (
		server.summary !== event.summary
		|| server.description !== event.description
		|| server.day !== event.day
		|| !server.hasAlarm
		|| server.triggerSeconds !== 0
	) {
		return false;
	}
	if (event.atDefaultHour && !forceDefaultHour) return true;
	return server.time === event.time;
}
