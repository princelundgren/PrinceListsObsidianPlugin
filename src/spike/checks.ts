import { type App, Notice } from 'obsidian';
import { DAVClient, type DAVCalendar } from 'tsdav';
import { clearRequestLog, requestLog, requestUrlFetch, sanitizeHost } from './fetch';
import { buildEventIcs, parseEventIcs, randomHex, sha256Hex } from './ical';
import {
	joinUrl,
	type PlainAuth,
	plainCalendarReport,
	plainDelete,
	plainGet,
	plainMkcalendar,
	plainPropfind,
	plainPutEvent,
	responseHeader,
	stripTrailingSlash,
} from './plain-caldav';
import { Report } from './report';
import { getSpikeCalendars, getSpikeConfig, isAllowedServerUrl, recordSpikeCalendar, removeSpikeCalendar } from './settings';

const ALARM_UID = 'pl1-spike-alarm';
const SHA256_INPUT = 'princelists-spike-sha256-test';
const PROPFIND_DEPTH0_BODY =
	'<?xml version="1.0" encoding="utf-8"?>' +
	'<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">' +
	'<d:prop><d:displayname/><d:resourcetype/><c:supported-calendar-component-set/></d:prop>' +
	'</d:propfind>';

function yearAhead(): Date {
	const date = new Date();
	date.setFullYear(date.getFullYear() + 1);
	date.setSeconds(0, 0);
	return date;
}

function errorMessage(err: unknown): string {
	return err instanceof Error ? err.message : String(err);
}

function lastDurationMs(startIndex: number): number {
	const slice = requestLog.slice(startIndex);
	return slice.reduce((sum, entry) => sum + entry.durationMs, 0);
}

function formatHosts(startIndex: number): string {
	const hosts = Array.from(new Set(requestLog.slice(startIndex).map((e) => e.host)));
	return hosts.join(', ') || 'none';
}

export function createSpikeClient(serverUrl: string, auth: PlainAuth): DAVClient {
	return new DAVClient({
		serverUrl,
		credentials: { username: auth.username, password: auth.password },
		authMethod: 'Basic',
		defaultAccountType: 'caldav',
		fetch: requestUrlFetch,
	});
}

export async function runCalendarChecks(app: App): Promise<void> {
	const config = getSpikeConfig(app);
	const report = new Report(app);
	if (!isAllowedServerUrl(config.server)) {
		new Notice('Calendar checks: server URL must use https:// (or http:// for localhost/127.0.0.1).');
		return;
	}
	if (!config.username || !config.password) {
		new Notice('Calendar checks: set user name and app password in Settings first.');
		return;
	}

	new Notice('Running calendar checks…');
	clearRequestLog();
	const auth: PlainAuth = { username: config.username, password: config.password };
	await report.section(`Run calendar checks (host: ${sanitizeHost(config.server)})`);

	const client = createSpikeClient(config.server, auth);
	let homeUrl = '';
	let calendarUrl = '';
	let spikeCalendar: DAVCalendar | null = null;
	let event1Url = '';
	let event1Ics = '';
	let event1Etag = '';
	let event2Url = '';

	// Check 1: login() and fetchCalendars()
	const c1Start = requestLog.length;
	try {
		await client.login();
		const calendars = await client.fetchCalendars();
		homeUrl = client.account?.homeUrl ?? '';
		await report.record(
			homeUrl ? 'pass' : 'fail',
			'1. login + fetchCalendars',
			`calendars=${calendars.length}, hasHomeUrl=${Boolean(homeUrl)}, hosts=[${formatHosts(c1Start)}], ${lastDurationMs(c1Start)}ms`,
		);
	} catch (err) {
		const plainRes = await plainPropfind(
			config.server,
			auth,
			'0',
			'<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:current-user-principal/></d:prop></d:propfind>',
		).catch((e) => ({ status: `error:${errorMessage(e)}` }));
		await report.record(
			'fail',
			'1. login + fetchCalendars',
			`tsdav=${errorMessage(err)}; plain PROPFIND=${plainRes.status}; hosts=[${formatHosts(c1Start)}], ${lastDurationMs(c1Start)}ms`,
		);
	}

	// Check 2: makeCalendar
	if (!homeUrl) {
		await report.record('skip', '2. makeCalendar', 'no calendar home URL from check 1');
	} else {
		const c2Start = requestLog.length;
		const slug = `plspike-${randomHex(8)}`;
		calendarUrl = joinUrl(homeUrl, `${slug}/`);
		recordSpikeCalendar(app, calendarUrl);
		try {
			const res = await client.makeCalendar({
				url: calendarUrl,
				props: {
					displayname: 'PrinceLists Spike',
					'c:supported-calendar-component-set': { 'c:comp': { _attributes: { name: 'VEVENT' } } },
				},
			});
			const status = res[0]?.status ?? requestLog[requestLog.length - 1]?.status ?? 'unknown';
			const passed = status === 201;
			if (passed) {
				await report.record('pass', '2. makeCalendar', `status=${status}, ${lastDurationMs(c2Start)}ms`);
			} else {
				const altUrl = joinUrl(homeUrl, `plspike-${randomHex(8)}/`);
				recordSpikeCalendar(app, altUrl);
				const plainRes = await plainMkcalendar(altUrl, auth, 'PrinceLists Spike Plain');
				if (plainRes.status === 201) calendarUrl = altUrl;
				await report.record(
					'fail',
					'2. makeCalendar',
					`tsdav status=${status}; plain MKCALENDAR=${plainRes.status}, ${lastDurationMs(c2Start)}ms`,
				);
			}
		} catch (err) {
			const plainRes = await plainMkcalendar(calendarUrl, auth, 'PrinceLists Spike Plain').catch((e) => ({
				status: `error:${errorMessage(e)}`,
			}));
			await report.record(
				'fail',
				'2. makeCalendar',
				`tsdav=${errorMessage(err)}; plain MKCALENDAR=${plainRes.status}, ${lastDurationMs(c2Start)}ms`,
			);
		}
	}

	// Check 3: PROPFIND depth 0 + fetchCalendars
	if (!calendarUrl) {
		await report.record('skip', '3. PROPFIND depth 0 + fetchCalendars', 'no calendar URL');
	} else {
		const c3Start = requestLog.length;
		try {
			const propRes = await client.propfind({
				url: calendarUrl,
				depth: '0',
				props: { displayname: {}, resourcetype: {}, 'c:supported-calendar-component-set': {} },
			});
			const propStatus = propRes[0]?.status ?? requestLog[requestLog.length - 1]?.status;
			const calendars = await client.fetchCalendars();
			const found = calendars.find((cal) => stripTrailingSlash(cal.url) === stripTrailingSlash(calendarUrl));
			spikeCalendar = found ?? { url: calendarUrl };
			const comps = found?.components ?? [];
			const onlyVevent = comps.length === 1 && comps[0] === 'VEVENT';
			const displayName = typeof found?.displayName === 'string' ? found.displayName : JSON.stringify(found?.displayName);
			const passed = propStatus === 207 && Boolean(found) && onlyVevent;
			if (passed) {
				await report.record(
					'pass',
					'3. PROPFIND depth 0 + fetchCalendars',
					`propfind=${propStatus}, found=true, displayName=${displayName}, components=[${comps.join(',')}], ${lastDurationMs(c3Start)}ms`,
				);
			} else {
				const plainRes = await plainPropfind(calendarUrl, auth, '0', PROPFIND_DEPTH0_BODY);
				await report.record(
					'fail',
					'3. PROPFIND depth 0 + fetchCalendars',
					`tsdav propfind=${propStatus}, found=${Boolean(found)}, displayName=${displayName}, components=[${comps.join(',')}]; plain PROPFIND=${plainRes.status}, ${lastDurationMs(c3Start)}ms`,
				);
			}
		} catch (err) {
			const plainRes = await plainPropfind(calendarUrl, auth, '0', PROPFIND_DEPTH0_BODY).catch((e) => ({
				status: `error:${errorMessage(e)}`,
			}));
			spikeCalendar = { url: calendarUrl };
			await report.record(
				'fail',
				'3. PROPFIND depth 0 + fetchCalendars',
				`tsdav=${errorMessage(err)}; plain PROPFIND=${plainRes.status}, ${lastDurationMs(c3Start)}ms`,
			);
		}
	}

	// Check 4: createCalendarObject (If-None-Match: *)
	if (!spikeCalendar) {
		await report.record('skip', '4. createCalendarObject', 'no calendar');
	} else {
		const c4Start = requestLog.length;
		const uid1 = `pl1-${randomHex(32)}`;
		const filename1 = `${uid1}.ics`;
		event1Url = joinUrl(spikeCalendar.url, filename1);
		event1Ics = buildEventIcs({
			uid: uid1,
			summary: 'Spike check event 1',
			start: yearAhead(),
			description: 'obsidian://open?vault=TestVault&file=Spike',
			alarmUid: ALARM_UID,
		});
		try {
			const res = await client.createCalendarObject({
				calendar: spikeCalendar,
				filename: filename1,
				iCalString: event1Ics,
			});
			const etag = res.headers.get('etag');
			const passed = res.status === 201 || res.status === 204;
			if (passed) {
				await report.record(
					'pass',
					'4. createCalendarObject',
					`status=${res.status}, hasEtag=${Boolean(etag)}, ${lastDurationMs(c4Start)}ms`,
				);
			} else {
				const plainRes = await plainPutEvent(event1Url, auth, event1Ics, { 'If-None-Match': '*' });
				await report.record(
					'fail',
					'4. createCalendarObject',
					`tsdav status=${res.status}; plain PUT=${plainRes.status}, hasEtag=${Boolean(responseHeader(plainRes.headers, 'etag'))}, ${lastDurationMs(c4Start)}ms`,
				);
			}
		} catch (err) {
			const plainRes = await plainPutEvent(event1Url, auth, event1Ics, { 'If-None-Match': '*' }).catch((e) => ({
				status: `error:${errorMessage(e)}`,
			}));
			await report.record(
				'fail',
				'4. createCalendarObject',
				`tsdav=${errorMessage(err)}; plain PUT=${plainRes.status}, ${lastDurationMs(c4Start)}ms`,
			);
		}
	}

	// Check 5: duplicate createCalendarObject -> 412
	if (!spikeCalendar || !event1Ics) {
		await report.record('skip', '5. duplicate create -> 412', 'no event 1');
	} else {
		const c5Start = requestLog.length;
		const filename1 = event1Url.split('/').pop() ?? '';
		try {
			const res = await client.createCalendarObject({
				calendar: spikeCalendar,
				filename: filename1,
				iCalString: event1Ics,
			});
			if (res.status === 412) {
				await report.record('pass', '5. duplicate create -> 412', `status=412, ${lastDurationMs(c5Start)}ms`);
			} else {
				const plainRes = await plainPutEvent(event1Url, auth, event1Ics, { 'If-None-Match': '*' });
				await report.record(
					'fail',
					'5. duplicate create -> 412',
					`tsdav status=${res.status}; plain PUT=${plainRes.status}, ${lastDurationMs(c5Start)}ms`,
				);
			}
		} catch (err) {
			const plainRes = await plainPutEvent(event1Url, auth, event1Ics, { 'If-None-Match': '*' }).catch((e) => ({
				status: `error:${errorMessage(e)}`,
			}));
			await report.record(
				'fail',
				'5. duplicate create -> 412',
				`tsdav=${errorMessage(err)}; plain PUT=${plainRes.status}, ${lastDurationMs(c5Start)}ms`,
			);
		}
	}

	// Check 6: GET event 1 -> floating DTSTART, TRANSP, alarm UID, ETag
	if (!event1Url) {
		await report.record('skip', '6. GET event 1', 'no event 1');
	} else {
		const c6Start = requestLog.length;
		try {
			const res = await plainGet(event1Url, auth);
			event1Etag = responseHeader(res.headers, 'etag') ?? '';
			if (res.status !== 200) {
				await report.record('fail', '6. GET event 1', `status=${res.status}, ${lastDurationMs(c6Start)}ms`);
			} else {
				const parsed = parseEventIcs(res.text);
				const floatingOk = Boolean(parsed.dtstartRaw) && !parsed.dtstartHasTzid && !parsed.dtstartHasZ;
				const transpOk = parsed.transp === 'TRANSPARENT';
				const alarmOk = parsed.alarms.some((a) => a.uid === ALARM_UID);
				const passed = floatingOk && transpOk && alarmOk && Boolean(event1Etag);
				await report.record(
					passed ? 'pass' : 'fail',
					'6. GET event 1',
					`status=200, dtstart=${parsed.dtstartRaw}, floating=${floatingOk}, transp=${parsed.transp}, alarmUidOk=${alarmOk}, hasEtag=${Boolean(event1Etag)}, ${lastDurationMs(c6Start)}ms`,
				);
			}
		} catch (err) {
			await report.record('fail', '6. GET event 1', `error=${errorMessage(err)}, ${lastDurationMs(c6Start)}ms`);
		}
	}

	// Check 7: two updateCalendarObject with If-Match (first succeeds, second with old ETag -> 412)
	if (!event1Url || !event1Etag) {
		await report.record('skip', '7. updateCalendarObject If-Match', 'no event 1 ETag');
	} else {
		const c7Start = requestLog.length;
		const updatedIcs = event1Ics.replace('Spike check event 1', 'Spike check event 1 updated');
		try {
			const first = await client.updateCalendarObject({
				calendarObject: { url: event1Url, data: updatedIcs, etag: event1Etag },
			});
			const second = await client.updateCalendarObject({
				calendarObject: { url: event1Url, data: updatedIcs, etag: event1Etag },
			});
			const firstOk = first.status === 204 || first.status === 201;
			const secondOk = second.status === 412;
			if (firstOk && secondOk) {
				await report.record(
					'pass',
					'7. updateCalendarObject If-Match',
					`first=${first.status}, second=${second.status}, ${lastDurationMs(c7Start)}ms`,
				);
			} else {
				const freshGet = await plainGet(event1Url, auth);
				const freshEtag = responseHeader(freshGet.headers, 'etag') ?? '';
				const p1 = await plainPutEvent(event1Url, auth, updatedIcs, { 'If-Match': freshEtag });
				const p2 = await plainPutEvent(event1Url, auth, updatedIcs, { 'If-Match': freshEtag });
				await report.record(
					'fail',
					'7. updateCalendarObject If-Match',
					`tsdav first=${first.status} second=${second.status}; plain first=${p1.status} second=${p2.status}, ${lastDurationMs(c7Start)}ms`,
				);
			}
		} catch (err) {
			const p1 = await plainPutEvent(event1Url, auth, updatedIcs, { 'If-Match': event1Etag }).catch((e) => ({
				status: `error:${errorMessage(e)}`,
			}));
			await report.record(
				'fail',
				'7. updateCalendarObject If-Match',
				`tsdav=${errorMessage(err)}; plain PUT=${p1.status}, ${lastDurationMs(c7Start)}ms`,
			);
		}
	}

	// Check 8: fetchCalendarObjects with useMultiGet: false (one calendar-query REPORT)
	if (!spikeCalendar) {
		await report.record('skip', '8. fetchCalendarObjects (useMultiGet: false)', 'no calendar');
	} else {
		const c8Start = requestLog.length;
		try {
			const objects = await client.fetchCalendarObjects({
				calendar: spikeCalendar,
				useMultiGet: false,
			});
			const hasData = objects.some((obj) => typeof obj.data === 'string' && obj.data.includes('BEGIN:VCALENDAR'));
			if (objects.length > 0 && hasData) {
				await report.record(
					'pass',
					'8. fetchCalendarObjects (useMultiGet: false)',
					`objects=${objects.length}, hasData=true, ${lastDurationMs(c8Start)}ms`,
				);
			} else {
				const plainRes = await plainCalendarReport(spikeCalendar.url, auth);
				await report.record(
					'fail',
					'8. fetchCalendarObjects (useMultiGet: false)',
					`tsdav objects=${objects.length} hasData=${hasData}; plain REPORT=${plainRes.status} hasCalData=${plainRes.text.includes('BEGIN:VCALENDAR')}, ${lastDurationMs(c8Start)}ms`,
				);
			}
		} catch (err) {
			const plainRes = await plainCalendarReport(spikeCalendar.url, auth).catch((e) => ({
				status: `error:${errorMessage(e)}`,
				text: '',
			}));
			await report.record(
				'fail',
				'8. fetchCalendarObjects (useMultiGet: false)',
				`tsdav=${errorMessage(err)}; plain REPORT=${plainRes.status}, ${lastDurationMs(c8Start)}ms`,
			);
		}
	}

	// Check 9: create second event, DELETE it, then GET it (204 then 404)
	if (!spikeCalendar) {
		await report.record('skip', '9. create + DELETE + GET', 'no calendar');
	} else {
		const c9Start = requestLog.length;
		const uid2 = `pl1-${randomHex(32)}`;
		const filename2 = `${uid2}.ics`;
		event2Url = joinUrl(spikeCalendar.url, filename2);
		const ics2 = buildEventIcs({
			uid: uid2,
			summary: 'Spike check event 2',
			start: yearAhead(),
			description: 'obsidian://open?vault=TestVault&file=Spike2',
			alarmUid: ALARM_UID,
		});
		try {
			const created = await client.createCalendarObject({
				calendar: spikeCalendar,
				filename: filename2,
				iCalString: ics2,
			});
			const deleted = await client.deleteCalendarObject({
				calendarObject: { url: event2Url },
			});
			const afterGet = await plainGet(event2Url, auth);
			const passed = (created.status === 201 || created.status === 204) && deleted.status === 204 && afterGet.status === 404;
			if (passed) {
				await report.record(
					'pass',
					'9. create + DELETE + GET',
					`create=${created.status}, delete=${deleted.status}, get=${afterGet.status}, ${lastDurationMs(c9Start)}ms`,
				);
			} else {
				const plainDel = await plainDelete(event2Url, auth);
				await report.record(
					'fail',
					'9. create + DELETE + GET',
					`tsdav create=${created.status} delete=${deleted.status} get=${afterGet.status}; plain DELETE=${plainDel.status}, ${lastDurationMs(c9Start)}ms`,
				);
			}
		} catch (err) {
			const plainDel = await plainDelete(event2Url, auth).catch((e) => ({ status: `error:${errorMessage(e)}` }));
			await report.record(
				'fail',
				'9. create + DELETE + GET',
				`tsdav=${errorMessage(err)}; plain DELETE=${plainDel.status}, ${lastDurationMs(c9Start)}ms`,
			);
		}
	}

	// Check 10: >75 octets title with emoji at fold boundary, comma, semicolon, line break
	if (!spikeCalendar) {
		await report.record('skip', '10. folded Unicode/escaping summary', 'no calendar');
	} else {
		const c10Start = requestLog.length;
		const uid3 = `pl1-${randomHex(32)}`;
		const filename3 = `${uid3}.ics`;
		const event3Url = joinUrl(spikeCalendar.url, filename3);
		// "SUMMARY:" is 8 octets; 65 ASCII chars put the 4-byte emoji right across the 75-octet fold boundary.
		const trickySummary = `${'a'.repeat(65)}🎉, semi; colon\nsecond line`;
		const ics3 = buildEventIcs({
			uid: uid3,
			summary: trickySummary,
			start: yearAhead(),
			description: 'obsidian://open?vault=TestVault&file=Spike3',
			alarmUid: ALARM_UID,
		});
		try {
			const created = await client.createCalendarObject({
				calendar: spikeCalendar,
				filename: filename3,
				iCalString: ics3,
			});
			const got = await plainGet(event3Url, auth);
			const parsed = got.status === 200 ? parseEventIcs(got.text) : null;
			const passed = (created.status === 201 || created.status === 204) && parsed?.summary === trickySummary;
			await report.record(
				passed ? 'pass' : 'fail',
				'10. folded Unicode/escaping summary',
				`create=${created.status}, get=${got.status}, match=${parsed?.summary === trickySummary}, ${lastDurationMs(c10Start)}ms`,
			);
		} catch (err) {
			await report.record(
				'fail',
				'10. folded Unicode/escaping summary',
				`error=${errorMessage(err)}, ${lastDurationMs(c10Start)}ms`,
			);
		}
	}

	// Check 11: PUT with If-Match to deleted event 2, and DELETE of it again
	if (!event2Url) {
		await report.record('skip', '11. PUT/DELETE on deleted event', 'no event 2');
	} else {
		const c11Start = requestLog.length;
		const putRes = await plainPutEvent(event2Url, auth, event1Ics, { 'If-Match': '"stale-etag"' }).catch((e) => ({
			status: `error:${errorMessage(e)}`,
		}));
		const delRes = await plainDelete(event2Url, auth).catch((e) => ({ status: `error:${errorMessage(e)}` }));
		await report.record(
			'pass',
			'11. PUT/DELETE on deleted event',
			`putWithIfMatch=${putRes.status}, deleteAgain=${delRes.status}, ${lastDurationMs(c11Start)}ms`,
		);
	}

	// Check 12: DELETE spike calendar, then depth-0 PROPFIND, PUT, REPORT, DELETE to it
	if (!calendarUrl) {
		await report.record('skip', '12. DELETE calendar + post-delete replies', 'no calendar');
	} else {
		const c12Start = requestLog.length;
		const delCal = await plainDelete(calendarUrl, auth).catch((e) => ({ status: `error:${errorMessage(e)}` }));
		if (delCal.status === 204 || delCal.status === 200 || delCal.status === 404) {
			removeSpikeCalendar(app, calendarUrl);
		}
		const afterPropfind = await plainPropfind(calendarUrl, auth, '0', PROPFIND_DEPTH0_BODY).catch((e) => ({
			status: `error:${errorMessage(e)}`,
		}));
		const afterPut = await plainPutEvent(joinUrl(calendarUrl, 'after-delete.ics'), auth, event1Ics).catch((e) => ({
			status: `error:${errorMessage(e)}`,
		}));
		const afterReport = await plainCalendarReport(calendarUrl, auth).catch((e) => ({
			status: `error:${errorMessage(e)}`,
		}));
		const afterDelete = await plainDelete(joinUrl(calendarUrl, 'after-delete.ics'), auth).catch((e) => ({
			status: `error:${errorMessage(e)}`,
		}));
		await report.record(
			'pass',
			'12. DELETE calendar + post-delete replies',
			`deleteCal=${delCal.status}, propfind=${afterPropfind.status}, put=${afterPut.status}, report=${afterReport.status}, delete=${afterDelete.status}, ${lastDurationMs(c12Start)}ms`,
		);
	}

	// Check 13: SHA-256 via crypto.subtle.digest
	try {
		const hex = await sha256Hex(SHA256_INPUT);
		await report.record('pass', '13. SHA-256 subtle.digest', `hex=${hex}`);
	} catch (err) {
		await report.record('fail', '13. SHA-256 subtle.digest', `error=${errorMessage(err)}`);
	}

	// Slowest request summary
	const slowest = requestLog.reduce<number>((max, e) => (e.durationMs > max ? e.durationMs : max), 0);
	const allHosts = Array.from(new Set(requestLog.map((e) => e.host))).join(', ');
	await report.record('info', 'Summary', `requests=${requestLog.length}, slowest=${slowest}ms, hosts=[${allHosts}]`);
	new Notice(`Calendar checks finished. See ${report.path}.`);
}

export async function deleteSpikeCalendars(app: App): Promise<void> {
	const config = getSpikeConfig(app);
	const urls = getSpikeCalendars(app);
	const report = new Report(app);
	if (urls.length === 0) {
		new Notice('No spike calendars recorded on this device.');
		return;
	}
	if (!config.username || !config.password) {
		new Notice('Calendar checks: set user name and app password in Settings first.');
		return;
	}
	const auth: PlainAuth = { username: config.username, password: config.password };
	await report.section('Delete spike calendars');
	for (const url of urls) {
		try {
			const res = await plainDelete(url, auth);
			const gone = res.status === 204 || res.status === 200 || res.status === 404;
			if (gone) removeSpikeCalendar(app, url);
			await report.record(gone ? 'pass' : 'fail', 'Delete calendar', `host=${sanitizeHost(url)}, status=${res.status}`);
		} catch (err) {
			await report.record('fail', 'Delete calendar', `host=${sanitizeHost(url)}, error=${errorMessage(err)}`);
		}
	}
	new Notice(`Delete spike calendars finished. See ${report.path}.`);
}

export async function runRedirectCheck(app: App): Promise<void> {
	const config = getSpikeConfig(app);
	const report = new Report(app);
	if (!config.redirectUrl) {
		new Notice('Set Redirect start URL in Calendar checks settings first.');
		return;
	}
	await report.section(`Redirect check (start host: ${sanitizeHost(config.redirectUrl)})`);
	try {
		const fakeAuth = `Basic ${btoa('spike-test-user:spike-fake-password')}`;
		const res = await requestUrlFetch(config.redirectUrl, {
			method: 'GET',
			headers: { Authorization: fakeAuth },
		});
		const text = await res.text();
		const snippet = text.replace(/\s+/g, ' ').slice(0, 300);
		await report.record('pass', 'Redirect request', `status=${res.status}, body=${snippet}`);
	} catch (err) {
		await report.record('fail', 'Redirect request', `error=${errorMessage(err)}`);
	}
	new Notice(`Redirect check finished. See ${report.path}.`);
}
