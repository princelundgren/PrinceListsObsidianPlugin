import { basicAuthHeader, plainRequestUrl } from './fetch';

export interface PlainAuth {
	username: string;
	password: string;
}

function authHeaders(auth: PlainAuth, extra?: Record<string, string>): Record<string, string> {
	return {
		Authorization: basicAuthHeader(auth.username, auth.password),
		...extra,
	};
}

export function plainPropfind(url: string, auth: PlainAuth, depth: '0' | '1', body: string) {
	return plainRequestUrl({
		url,
		method: 'PROPFIND',
		headers: authHeaders(auth, {
			Depth: depth,
			'Content-Type': 'application/xml; charset=utf-8',
		}),
		body,
	});
}

export function plainMkcalendar(url: string, auth: PlainAuth, displayName: string) {
	const escaped = displayName.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
	const body =
		`<?xml version="1.0" encoding="utf-8"?>` +
		`<c:mkcalendar xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">` +
		`<d:set><d:prop>` +
		`<d:displayname>${escaped}</d:displayname>` +
		`<c:supported-calendar-component-set><c:comp name="VEVENT"/></c:supported-calendar-component-set>` +
		`</d:prop></d:set></c:mkcalendar>`;
	return plainRequestUrl({
		url,
		method: 'MKCALENDAR',
		headers: authHeaders(auth, { 'Content-Type': 'application/xml; charset=utf-8' }),
		body,
	});
}

export function plainPutEvent(url: string, auth: PlainAuth, ics: string, extra?: Record<string, string>) {
	return plainRequestUrl({
		url,
		method: 'PUT',
		headers: authHeaders(auth, {
			'Content-Type': 'text/calendar; charset=utf-8',
			...extra,
		}),
		body: ics,
	});
}

export function plainGet(url: string, auth: PlainAuth) {
	return plainRequestUrl({
		url,
		method: 'GET',
		headers: authHeaders(auth),
	});
}

export function plainDelete(url: string, auth: PlainAuth, etag?: string) {
	return plainRequestUrl({
		url,
		method: 'DELETE',
		headers: authHeaders(auth, etag ? { 'If-Match': etag } : undefined),
	});
}

export function plainCalendarReport(url: string, auth: PlainAuth) {
	const body =
		`<?xml version="1.0" encoding="utf-8"?>` +
		`<c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">` +
		`<d:prop><d:getetag/><c:calendar-data/></d:prop>` +
		`<c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT"/></c:comp-filter></c:filter>` +
		`</c:calendar-query>`;
	return plainRequestUrl({
		url,
		method: 'REPORT',
		headers: authHeaders(auth, {
			Depth: '1',
			'Content-Type': 'application/xml; charset=utf-8',
		}),
		body,
	});
}

export function responseHeader(headers: Record<string, string>, name: string): string | null {
	const lower = name.toLowerCase();
	for (const [key, value] of Object.entries(headers)) {
		if (key.toLowerCase() === lower) return value;
	}
	return null;
}

export function joinUrl(base: string, segment: string): string {
	const trimmedBase = base.endsWith('/') ? base : `${base}/`;
	const trimmedSeg = segment.startsWith('/') ? segment.slice(1) : segment;
	return `${trimmedBase}${trimmedSeg}`;
}

export function stripTrailingSlash(url: string): string {
	return url.endsWith('/') ? url.slice(0, -1) : url;
}
