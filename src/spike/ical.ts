import ICAL from 'ical.js';

export interface SpikeEventInput {
	uid: string;
	summary: string;
	start: Date;
	durationMinutes?: number;
	description: string;
	alarmUid: string;
}

export interface ParsedAlarm {
	uid: string | null;
	acknowledged: string | null;
	relatedTo: string | null;
	trigger: string | null;
}

export interface ParsedSpikeEvent {
	summary: string | null;
	transp: string | null;
	dtstartRaw: string | null;
	dtstartHasTzid: boolean;
	dtstartHasZ: boolean;
	alarms: ParsedAlarm[];
}

function toFloatingIcalTime(date: Date): ICAL.Time {
	return new ICAL.Time(
		{
			year: date.getFullYear(),
			month: date.getMonth() + 1,
			day: date.getDate(),
			hour: date.getHours(),
			minute: date.getMinutes(),
			second: 0,
			isDate: false,
		},
		ICAL.Timezone.localTimezone,
	);
}

export function buildEventIcs(input: SpikeEventInput): string {
	const vcalendar = new ICAL.Component(['vcalendar', [], []]);
	vcalendar.updatePropertyWithValue('prodid', '-//PrinceLists//Calendar Spike//EN');
	vcalendar.updatePropertyWithValue('version', '2.0');

	const vevent = new ICAL.Component('vevent');
	vevent.updatePropertyWithValue('uid', input.uid);
	vevent.updatePropertyWithValue('dtstamp', ICAL.Time.fromJSDate(new Date(), true));
	vevent.updatePropertyWithValue('dtstart', toFloatingIcalTime(input.start));
	vevent.updatePropertyWithValue('duration', new ICAL.Duration({ minutes: input.durationMinutes ?? 15 }));
	vevent.updatePropertyWithValue('transp', 'TRANSPARENT');
	vevent.updatePropertyWithValue('summary', input.summary);
	vevent.updatePropertyWithValue('description', input.description);

	const valarm = new ICAL.Component('valarm');
	valarm.updatePropertyWithValue('action', 'DISPLAY');
	valarm.updatePropertyWithValue('trigger', new ICAL.Duration({ seconds: 0 }));
	valarm.updatePropertyWithValue('description', input.summary);
	valarm.updatePropertyWithValue('uid', input.alarmUid);
	vevent.addSubcomponent(valarm);

	vcalendar.addSubcomponent(vevent);
	return vcalendar.toString();
}

export function parseEventIcs(ics: string): ParsedSpikeEvent {
	const jcal = ICAL.parse(ics) as ConstructorParameters<typeof ICAL.Component>[0];
	const vcalendar = new ICAL.Component(jcal);
	const vevent = vcalendar.getFirstSubcomponent('vevent');
	if (!vevent) {
		return {
			summary: null,
			transp: null,
			dtstartRaw: null,
			dtstartHasTzid: false,
			dtstartHasZ: false,
			alarms: [],
		};
	}
	const dtstartProp = vevent.getFirstProperty('dtstart');
	const dtstartLine = dtstartProp ? dtstartProp.toICALString() : null;
	const dtstartHasTzid = dtstartProp ? Boolean(dtstartProp.getParameter('tzid')) : false;
	const dtstartValue = dtstartLine ? (dtstartLine.split(':').slice(1).join(':') ?? '') : '';
	const dtstartHasZ = dtstartValue.endsWith('Z');
	const summary = vevent.getFirstPropertyValue('summary');
	const transp = vevent.getFirstPropertyValue('transp');

	const alarms: ParsedAlarm[] = vevent.getAllSubcomponents('valarm').map((alarm) => {
		const uid = alarm.getFirstPropertyValue('uid');
		const acknowledged = alarm.getFirstPropertyValue('acknowledged');
		const relatedTo = alarm.getFirstPropertyValue('related-to');
		const trigger = alarm.getFirstPropertyValue('trigger');
		return {
			uid: uid !== null && uid !== undefined ? String(uid) : null,
			acknowledged: acknowledged !== null && acknowledged !== undefined ? String(acknowledged) : null,
			relatedTo: relatedTo !== null && relatedTo !== undefined ? String(relatedTo) : null,
			trigger: trigger !== null && trigger !== undefined ? String(trigger) : null,
		};
	});

	return {
		summary: summary !== null && summary !== undefined ? String(summary) : null,
		transp: transp !== null && transp !== undefined ? String(transp) : null,
		dtstartRaw: dtstartLine,
		dtstartHasTzid,
		dtstartHasZ,
		alarms,
	};
}

export function moveEventIcs(ics: string, nextStart: Date, alarmUid: string): string {
	const jcal = ICAL.parse(ics) as ConstructorParameters<typeof ICAL.Component>[0];
	const vcalendar = new ICAL.Component(jcal);
	const vevent = vcalendar.getFirstSubcomponent('vevent');
	if (!vevent) throw new Error('No VEVENT in calendar data');

	vevent.updatePropertyWithValue('dtstamp', ICAL.Time.fromJSDate(new Date(), true));
	vevent.updatePropertyWithValue('dtstart', toFloatingIcalTime(nextStart));

	for (const alarm of vevent.getAllSubcomponents('valarm')) {
		const uid = alarm.getFirstPropertyValue('uid');
		const relatedTo = alarm.getFirstPropertyValue('related-to');
		if (uid !== null && String(uid) === alarmUid) {
			alarm.removeAllProperties('acknowledged');
		} else if (relatedTo !== null && String(relatedTo) === alarmUid) {
			vevent.removeSubcomponent(alarm);
		}
	}

	return vcalendar.toString();
}

export function randomHex(bytes: number): string {
	const buf = new Uint8Array(bytes);
	window.crypto.getRandomValues(buf);
	return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function sha256Hex(text: string): Promise<string> {
	const encoded = new TextEncoder().encode(text);
	const digest = await window.crypto.subtle.digest('SHA-256', encoded);
	return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}
