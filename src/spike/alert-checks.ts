import { type App, Notice } from 'obsidian';
import { createSpikeClient } from './checks';
import { buildEventIcs, moveEventIcs, parseEventIcs, randomHex } from './ical';
import { joinUrl, type PlainAuth, plainGet, plainPutEvent, responseHeader } from './plain-caldav';
import { Report } from './report';
import { getAlertState, getSpikeConfig, isAllowedServerUrl, recordSpikeCalendar, setAlertState } from './settings';

const ALERT_ALARM_UID = 'pl1-spike-alert-alarm';

function minutesAhead(minutes: number): Date {
	const date = new Date(Date.now() + minutes * 60_000);
	date.setSeconds(0, 0);
	return date;
}

function errorMessage(err: unknown): string {
	return err instanceof Error ? err.message : String(err);
}

export async function makeAlertEvents(app: App): Promise<void> {
	const config = getSpikeConfig(app);
	const report = new Report(app);
	if (!isAllowedServerUrl(config.server) || !config.username || !config.password) {
		new Notice('Calendar checks: set server, user name and app password in Settings first.');
		return;
	}
	const auth: PlainAuth = { username: config.username, password: config.password };
	const client = createSpikeClient(config.server, auth);
	await report.section('Make alert events');
	try {
		await client.login();
		const homeUrl = client.account?.homeUrl;
		if (!homeUrl) {
			await report.record('fail', 'Make alert events', 'no calendar home URL');
			return;
		}
		const calendarUrl = joinUrl(homeUrl, `plspike-${randomHex(8)}/`);
		recordSpikeCalendar(app, calendarUrl);
		const mkRes = await client.makeCalendar({
			url: calendarUrl,
			props: {
				displayname: 'PrinceLists Alert Spike',
				'c:supported-calendar-component-set': { 'c:comp': { _attributes: { name: 'VEVENT' } } },
			},
		});
		const start = minutesAhead(15);
		const uid1 = `pl1-${randomHex(32)}`;
		const uid2 = `pl1-${randomHex(32)}`;
		const ics1 = buildEventIcs({
			uid: uid1,
			summary: 'Spike alert 1 (snooze me)',
			start,
			description: 'obsidian://open?vault=TestVault&file=Alert1',
			alarmUid: ALERT_ALARM_UID,
		});
		const ics2 = buildEventIcs({
			uid: uid2,
			summary: 'Spike alert 2 (dismiss me)',
			start,
			description: 'obsidian://open?vault=TestVault&file=Alert2',
			alarmUid: ALERT_ALARM_UID,
		});
		const url1 = joinUrl(calendarUrl, `${uid1}.ics`);
		const url2 = joinUrl(calendarUrl, `${uid2}.ics`);
		const r1 = await plainPutEvent(url1, auth, ics1, { 'If-None-Match': '*' });
		const r2 = await plainPutEvent(url2, auth, ics2, { 'If-None-Match': '*' });
		setAlertState(app, { calendarUrl, eventUrls: [url1, url2], alarmUid: ALERT_ALARM_UID });
		const hh = String(start.getHours()).padStart(2, '0');
		const mm = String(start.getMinutes()).padStart(2, '0');
		await report.record(
			(r1.status === 201 || r1.status === 204) && (r2.status === 201 || r2.status === 204) ? 'pass' : 'fail',
			'Make alert events',
			`mkcalendar=${mkRes[0]?.status ?? 'ok'}, event1=${r1.status}, event2=${r2.status}, wallClock=${hh}:${mm}`,
		);
		new Notice(`Created two alert events for ${hh}:${mm}.`);
	} catch (err) {
		await report.record('fail', 'Make alert events', `error=${errorMessage(err)}`);
		new Notice('Failed to make alert events. See report.');
	}
}

export async function readAlertEvents(app: App): Promise<void> {
	const config = getSpikeConfig(app);
	const state = getAlertState(app);
	const report = new Report(app);
	if (!state) {
		new Notice('No alert events recorded on this device. Run "Make alert events" first.');
		return;
	}
	if (!config.username || !config.password) {
		new Notice('Calendar checks: set user name and app password in Settings first.');
		return;
	}
	const auth: PlainAuth = { username: config.username, password: config.password };
	await report.section('Read alert events');
	for (let i = 0; i < state.eventUrls.length; i++) {
		const url = state.eventUrls[i]!;
		const label = i === 0 ? 'Event 1 (snoozed)' : 'Event 2 (dismissed)';
		try {
			const res = await plainGet(url, auth);
			if (res.status !== 200) {
				await report.record('fail', label, `status=${res.status}`);
				continue;
			}
			const parsed = parseEventIcs(res.text);
			const floating = Boolean(parsed.dtstartRaw) && !parsed.dtstartHasTzid && !parsed.dtstartHasZ;
			const hasAlarmUid = parsed.alarms.some((a) => a.uid === state.alarmUid);
			const alarmSummary = parsed.alarms
				.map(
					(a) =>
						`{uid=${a.uid ?? 'none'}, ack=${a.acknowledged ?? 'none'}, relatedTo=${a.relatedTo ?? 'none'}, trigger=${a.trigger ?? 'none'}}`,
				)
				.join('; ');
			await report.record(
				floating && hasAlarmUid ? 'pass' : 'fail',
				label,
				`dtstart=${parsed.dtstartRaw}, floating=${floating}, hasAlarmUid=${hasAlarmUid}, alarms=[${alarmSummary}]`,
			);
		} catch (err) {
			await report.record('fail', label, `error=${errorMessage(err)}`);
		}
	}
	new Notice(`Read alert events finished. See ${report.path}.`);
}

export async function moveDismissedAlert(app: App): Promise<void> {
	const config = getSpikeConfig(app);
	const state = getAlertState(app);
	const report = new Report(app);
	if (!state) {
		new Notice('No alert events recorded on this device. Run "Make alert events" first.');
		return;
	}
	if (!config.username || !config.password) {
		new Notice('Calendar checks: set user name and app password in Settings first.');
		return;
	}
	const auth: PlainAuth = { username: config.username, password: config.password };
	const url = state.eventUrls[1];
	await report.section('Move the dismissed alert');
	try {
		const got = await plainGet(url, auth);
		const etag = responseHeader(got.headers, 'etag');
		if (got.status !== 200 || !etag) {
			await report.record('fail', 'Move dismissed alert', `GET status=${got.status}, hasEtag=${Boolean(etag)}`);
			return;
		}
		const nextStart = minutesAhead(10);
		const updatedIcs = moveEventIcs(got.text, nextStart, state.alarmUid);
		const putRes = await plainPutEvent(url, auth, updatedIcs, { 'If-Match': etag });
		const hh = String(nextStart.getHours()).padStart(2, '0');
		const mm = String(nextStart.getMinutes()).padStart(2, '0');
		await report.record(
			putRes.status === 204 || putRes.status === 201 ? 'pass' : 'fail',
			'Move dismissed alert',
			`status=${putRes.status}, newWallClock=${hh}:${mm}`,
		);
		new Notice(`Moved dismissed alert to ${hh}:${mm}.`);
	} catch (err) {
		await report.record('fail', 'Move dismissed alert', `error=${errorMessage(err)}`);
		new Notice('Failed to move dismissed alert. See report.');
	}
}
