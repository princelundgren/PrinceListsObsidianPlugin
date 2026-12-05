import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleCallback } from './callback.ts';
import { createRateLimiter, handleToken, sendJson, type ProxyConfig } from './token.ts';

export type { ProxyConfig };

export interface ProxyDeps {
	fetchFn?: typeof fetch;
	nowFn?: () => number;
	rateLimitMax?: number;
	rateLimitWindowMs?: number;
	rateLimitMaxBuckets?: number;
	upstreamTimeoutMs?: number;
	tokenEndpoint?: string;
}

const DEFAULT_RATE_LIMIT_MAX = 30;
const DEFAULT_RATE_LIMIT_WINDOW_MS = 60_000;
const DEFAULT_UPSTREAM_TIMEOUT_MS = 10_000;
const DEFAULT_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';

const BASE_HEADERS: Record<string, string> = {
	'cache-control': 'no-store',
	'strict-transport-security': 'max-age=31536000',
};

export function createProxyServer(config: ProxyConfig, deps: ProxyDeps = {}): http.Server {
	const fetchFn = deps.fetchFn ?? fetch;
	const nowFn = deps.nowFn ?? Date.now;
	const upstreamTimeoutMs = deps.upstreamTimeoutMs ?? DEFAULT_UPSTREAM_TIMEOUT_MS;
	const tokenEndpoint = deps.tokenEndpoint ?? DEFAULT_TOKEN_ENDPOINT;
	const checkRateLimit = createRateLimiter(
		deps.rateLimitMax ?? DEFAULT_RATE_LIMIT_MAX,
		deps.rateLimitWindowMs ?? DEFAULT_RATE_LIMIT_WINDOW_MS,
		nowFn,
		deps.rateLimitMaxBuckets,
	);

	return http.createServer((req, res) => {
		let url: URL;
		try {
			url = new URL(req.url ?? '/', 'http://localhost');
		} catch {
			res.writeHead(400, BASE_HEADERS);
			res.end('Bad request');
			return;
		}

		if (url.pathname === '/health') {
			if (req.method !== 'GET') {
				res.writeHead(405, { ...BASE_HEADERS, allow: 'GET' });
				res.end('Method not allowed');
				return;
			}
			res.writeHead(200, { ...BASE_HEADERS, 'content-type': 'text/plain; charset=utf-8' });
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

		res.writeHead(404, BASE_HEADERS);
		res.end('Not found');
	});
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
		server.closeIdleConnections();
	});
}
