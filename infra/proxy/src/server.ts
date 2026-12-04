import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CODE_RE, handleCallback } from './callback.ts';

export interface ProxyConfig {
	clientId: string;
	clientSecret: string;
	callbackUrl: string;
}

export interface ProxyDeps {
	fetchFn?: typeof fetch;
	nowFn?: () => number;
	rateLimitMax?: number;
	rateLimitWindowMs?: number;
	upstreamTimeoutMs?: number;
	tokenEndpoint?: string;
}

const MAX_BODY_BYTES = 4096;
const MAX_UPSTREAM_BYTES = 65_536;
const MAX_RATE_LIMIT_BUCKETS = 10_000;
const DEFAULT_RATE_LIMIT_MAX = 30;
const DEFAULT_RATE_LIMIT_WINDOW_MS = 60_000;
const DEFAULT_UPSTREAM_TIMEOUT_MS = 10_000;
const DEFAULT_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';

const VERIFIER_RE = /^[A-Za-z0-9._~-]{43,128}$/;
const REFRESH_TOKEN_RE = /^[\x21-\x7E]{1,1024}$/;

const JSON_HEADERS: Record<string, string> = {
	'content-type': 'application/json; charset=utf-8',
	'cache-control': 'no-store',
	'referrer-policy': 'no-referrer',
	'x-content-type-options': 'nosniff',
};

function getClientIp(req: http.IncomingMessage): string {
	const xff = req.headers['x-forwarded-for'];
	const raw = Array.isArray(xff) ? xff[xff.length - 1] : xff;
	if (raw) {
		const parts = raw.split(',').map((part) => part.trim()).filter(Boolean);
		const rightMost = parts[parts.length - 1];
		if (rightMost) {
			return rightMost;
		}
	}
	return req.socket.remoteAddress ?? 'unknown';
}

function createRateLimiter(max: number, windowMs: number, nowFn: () => number) {
	const buckets = new Map<string, { count: number; resetAt: number }>();

	return function check(ip: string): { allowed: boolean; retryAfterSec: number } {
		const now = nowFn();
		for (const [key, entry] of buckets) {
			if (entry.resetAt > now) {
				break;
			}
			buckets.delete(key);
		}
		const existing = buckets.get(ip);
		if (!existing) {
			if (buckets.size >= MAX_RATE_LIMIT_BUCKETS) {
				const oldest = buckets.keys().next().value;
				if (oldest !== undefined) {
					buckets.delete(oldest);
				}
			}
			buckets.set(ip, { count: 1, resetAt: now + windowMs });
			return { allowed: true, retryAfterSec: 0 };
		}
		if (existing.count >= max) {
			const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
			return { allowed: false, retryAfterSec };
		}
		existing.count += 1;
		return { allowed: true, retryAfterSec: 0 };
	};
}

function sendJson(
	res: http.ServerResponse,
	status: number,
	body: unknown,
	extraHeaders: Record<string, string> = {},
): void {
	if (res.writableEnded) {
		return;
	}
	res.writeHead(status, { ...JSON_HEADERS, ...extraHeaders });
	res.end(JSON.stringify(body));
}

function readBody(req: http.IncomingMessage): Promise<{ ok: true; text: string } | { ok: false; status: 400 | 413 }> {
	const contentLength = Number(req.headers['content-length']);
	if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
		req.resume();
		return Promise.resolve({ ok: false, status: 413 });
	}

	return new Promise((resolve) => {
		const chunks: Buffer[] = [];
		let total = 0;
		let settled = false;
		const finish = (result: { ok: true; text: string } | { ok: false; status: 400 | 413 }) => {
			if (settled) {
				return;
			}
			settled = true;
			resolve(result);
		};

		req.on('data', (chunk: Buffer | string) => {
			if (settled) {
				return;
			}
			const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
			total += buf.length;
			if (total > MAX_BODY_BYTES) {
				chunks.length = 0;
				finish({ ok: false, status: 413 });
				return;
			}
			chunks.push(buf);
		});
		req.on('end', () => finish({ ok: true, text: Buffer.concat(chunks).toString('utf8') }));
		req.on('aborted', () => finish({ ok: false, status: 400 }));
		req.on('error', () => finish({ ok: false, status: 400 }));
	});
}

async function readUpstreamJsonText(upstream: Response): Promise<string | null> {
	const contentLength = Number(upstream.headers.get('content-length'));
	if (Number.isFinite(contentLength) && contentLength > MAX_UPSTREAM_BYTES) {
		await upstream.body?.cancel();
		return null;
	}
	if (!upstream.body) {
		return null;
	}
	const reader = upstream.body.getReader();
	const chunks: Uint8Array[] = [];
	let total = 0;
	try {
		while (true) {
			const { done, value } = await reader.read();
			if (done) {
				break;
			}
			total += value.byteLength;
			if (total > MAX_UPSTREAM_BYTES) {
				await reader.cancel();
				return null;
			}
			chunks.push(value);
		}
	} finally {
		reader.releaseLock();
	}
	const text = Buffer.concat(chunks).toString('utf8');
	try {
		const parsed: unknown = JSON.parse(text);
		if (!parsed || typeof parsed !== 'object') {
			return null;
		}
		return text;
	} catch {
		return null;
	}
}

function buildUpstreamTokenParams(body: unknown, config: ProxyConfig): URLSearchParams | null {
	if (!body || typeof body !== 'object' || Array.isArray(body)) {
		return null;
	}
	const record = body as Record<string, unknown>;
	const grantType = record.grant_type;
	const params = new URLSearchParams();
	params.set('client_id', config.clientId);
	params.set('client_secret', config.clientSecret);

	if (grantType === 'authorization_code') {
		const { code, code_verifier: codeVerifier, redirect_uri: redirectUri } = record;
		if (
			typeof code !== 'string' ||
			!CODE_RE.test(code) ||
			typeof codeVerifier !== 'string' ||
			!VERIFIER_RE.test(codeVerifier) ||
			redirectUri !== config.callbackUrl
		) {
			return null;
		}
		params.set('grant_type', 'authorization_code');
		params.set('code', code);
		params.set('code_verifier', codeVerifier);
		params.set('redirect_uri', config.callbackUrl);
		return params;
	}

	if (grantType === 'refresh_token') {
		const refreshToken = record.refresh_token;
		if (typeof refreshToken !== 'string' || !REFRESH_TOKEN_RE.test(refreshToken)) {
			return null;
		}
		params.set('grant_type', 'refresh_token');
		params.set('refresh_token', refreshToken);
		return params;
	}

	return null;
}

export function createProxyServer(config: ProxyConfig, deps: ProxyDeps = {}): http.Server {
	const fetchFn = deps.fetchFn ?? fetch;
	const nowFn = deps.nowFn ?? Date.now;
	const upstreamTimeoutMs = deps.upstreamTimeoutMs ?? DEFAULT_UPSTREAM_TIMEOUT_MS;
	const tokenEndpoint = deps.tokenEndpoint ?? DEFAULT_TOKEN_ENDPOINT;
	const checkRateLimit = createRateLimiter(
		deps.rateLimitMax ?? DEFAULT_RATE_LIMIT_MAX,
		deps.rateLimitWindowMs ?? DEFAULT_RATE_LIMIT_WINDOW_MS,
		nowFn,
	);

	return http.createServer((req, res) => {
		let url: URL;
		try {
			url = new URL(req.url ?? '/', 'http://localhost');
		} catch {
			res.writeHead(400, { 'cache-control': 'no-store' });
			res.end('Bad request');
			return;
		}

		if (url.pathname === '/healthz') {
			if (req.method !== 'GET') {
				res.writeHead(405, { 'cache-control': 'no-store', allow: 'GET' });
				res.end('Method not allowed');
				return;
			}
			res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
			res.end('ok');
			return;
		}

		if (url.pathname === '/oauth/google/callback') {
			handleCallback(req, res, url);
			return;
		}

		if (url.pathname === '/oauth/google/token') {
			handleToken(req, res, config, {
				fetchFn,
				upstreamTimeoutMs,
				tokenEndpoint,
				checkRateLimit,
			}).catch(() => {
				if (!res.headersSent) {
					sendJson(res, 500, { error: 'internal_error' });
				} else if (!res.writableEnded) {
					res.end();
				}
			});
			return;
		}

		res.writeHead(404, { 'cache-control': 'no-store' });
		res.end('Not found');
	});
}

async function handleToken(
	req: http.IncomingMessage,
	res: http.ServerResponse,
	config: ProxyConfig,
	deps: {
		fetchFn: typeof fetch;
		upstreamTimeoutMs: number;
		tokenEndpoint: string;
		checkRateLimit: (ip: string) => { allowed: boolean; retryAfterSec: number };
	},
): Promise<void> {
	if (req.method !== 'POST') {
		sendJson(res, 405, { error: 'method_not_allowed' }, { allow: 'POST' });
		return;
	}

	const limit = deps.checkRateLimit(getClientIp(req));
	if (!limit.allowed) {
		sendJson(res, 429, { error: 'rate_limited' }, { 'retry-after': String(limit.retryAfterSec) });
		return;
	}

	const contentType = (req.headers['content-type'] ?? '').split(';')[0]?.trim().toLowerCase();
	if (contentType !== 'application/json') {
		sendJson(res, 415, { error: 'unsupported_media_type' });
		return;
	}

	const bodyResult = await readBody(req);
	if (!bodyResult.ok) {
		const extra: Record<string, string> = bodyResult.status === 413 ? { connection: 'close' } : {};
		sendJson(res, bodyResult.status, {
			error: bodyResult.status === 413 ? 'payload_too_large' : 'invalid_request',
		}, extra);
		return;
	}

	let parsed: unknown;
	try {
		parsed = JSON.parse(bodyResult.text);
	} catch {
		sendJson(res, 400, { error: 'invalid_request' });
		return;
	}

	const upstreamParams = buildUpstreamTokenParams(parsed, config);
	if (!upstreamParams) {
		sendJson(res, 400, { error: 'invalid_request' });
		return;
	}

	try {
		const upstream = await deps.fetchFn(deps.tokenEndpoint, {
			method: 'POST',
			headers: { 'content-type': 'application/x-www-form-urlencoded' },
			body: upstreamParams.toString(),
			redirect: 'error',
			signal: AbortSignal.timeout(deps.upstreamTimeoutMs),
		});
		const text = await readUpstreamJsonText(upstream);
		if (text === null) {
			sendJson(res, 502, { error: 'upstream_error' });
			return;
		}
		res.writeHead(upstream.status, JSON_HEADERS);
		res.end(text);
	} catch (err) {
		const isTimeout =
			err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
		sendJson(res, isTimeout ? 504 : 502, {
			error: isTimeout ? 'upstream_timeout' : 'upstream_error',
		});
	}
}

function loadConfigFromEnv(): ProxyConfig {
	const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
	const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
	const callbackUrl = process.env.CALLBACK_URL?.trim();
	if (!clientId || !clientSecret || !callbackUrl) {
		throw new Error('Missing required environment variables: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, CALLBACK_URL');
	}
	return { clientId, clientSecret, callbackUrl };
}

const isMain =
	typeof process.argv[1] === 'string' &&
	path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
	const rawPort = process.env.PORT?.trim() || '8080';
	const port = Number(rawPort);
	if (!Number.isInteger(port) || port < 1 || port > 65535) {
		throw new Error('Invalid PORT environment variable');
	}
	const server = createProxyServer(loadConfigFromEnv());
	server.listen(port, '0.0.0.0');
	process.on('SIGTERM', () => {
		server.close();
	});
}
