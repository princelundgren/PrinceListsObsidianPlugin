import { requestUrl, type RequestUrlResponse } from 'obsidian';

export interface RequestLogEntry {
	method: string;
	host: string;
	status: number | 'error';
	durationMs: number;
	error?: string;
}

const NULL_BODY_STATUSES = new Set([204, 205, 304]);

export const requestLog: RequestLogEntry[] = [];

export function clearRequestLog(): void {
	requestLog.length = 0;
}

export function sanitizeHost(url: string): string {
	try {
		return new URL(url).host;
	} catch {
		return 'invalid-url';
	}
}

function bodyToRequestUrlBody(body: BodyInit | null | undefined): string | ArrayBuffer | undefined {
	if (body === null || body === undefined) return undefined;
	if (typeof body === 'string') return body;
	if (body instanceof ArrayBuffer) return body;
	if (ArrayBuffer.isView(body)) {
		return body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength);
	}
	if (body instanceof URLSearchParams) return body.toString();
	throw new Error('Unsupported request body type for requestUrl');
}

function inputToUrl(input: RequestInfo | URL): string {
	if (typeof input === 'string') return input;
	if (input instanceof URL) return input.toString();
	return input.url;
}

function headersToRecord(headers: HeadersInit | undefined): Record<string, string> | undefined {
	if (!headers) return undefined;
	const entries = Object.fromEntries(new Headers(headers).entries());
	return Object.keys(entries).length > 0 ? entries : undefined;
}

export async function requestUrlFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
	const url = inputToUrl(input);
	const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
	const host = sanitizeHost(url);
	const headers = headersToRecord(init?.headers ?? (input instanceof Request ? input.headers : undefined));
	const body = bodyToRequestUrlBody(init?.body);
	const started = Date.now();
	try {
		const res = await requestUrl({
			url,
			method,
			headers,
			body,
			throw: false,
		});
		const durationMs = Date.now() - started;
		requestLog.push({ method, host, status: res.status, durationMs });
		const responseBody = NULL_BODY_STATUSES.has(res.status) ? null : res.text;
		return new Response(responseBody, {
			status: res.status,
			headers: res.headers,
		});
	} catch (err) {
		const durationMs = Date.now() - started;
		const message = err instanceof Error ? err.message : String(err);
		requestLog.push({ method, host, status: 'error', durationMs, error: message });
		throw err;
	}
}

export async function plainRequestUrl(params: {
	url: string;
	method: string;
	headers?: Record<string, string>;
	body?: string;
}): Promise<RequestUrlResponse> {
	const method = params.method.toUpperCase();
	const host = sanitizeHost(params.url);
	const started = Date.now();
	try {
		const res = await requestUrl({
			url: params.url,
			method,
			headers: params.headers,
			body: params.body,
			throw: false,
		});
		requestLog.push({ method, host, status: res.status, durationMs: Date.now() - started });
		return res;
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		requestLog.push({ method, host, status: 'error', durationMs: Date.now() - started, error: message });
		throw err;
	}
}

export function basicAuthHeader(username: string, password: string): string {
	const bytes = new TextEncoder().encode(`${username}:${password}`);
	let binary = '';
	for (const byte of bytes) binary += String.fromCharCode(byte);
	return `Basic ${btoa(binary)}`;
}
