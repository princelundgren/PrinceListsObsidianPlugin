import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import net, { type AddressInfo } from 'node:net';
import { afterEach, describe, it } from 'node:test';
import { createProxyServer, type ProxyConfig, type ProxyDeps } from './server.ts';

const VALID_STATE = 'a'.repeat(43);
const VALID_CODE = '4/0AcvDMrAbCdEfGhIjKlMnOpQrStUvWxYz-1234567890';
const VALID_VERIFIER = 'v'.repeat(64);
const CALLBACK_URL = 'https://auth.example.com/oauth/google/callback';

const BASE_CONFIG: ProxyConfig = {
	clientId: 'test-client-id.apps.googleusercontent.com',
	clientSecret: 'test-client-secret',
	callbackUrl: CALLBACK_URL,
};

let activeServers: http.Server[] = [];

afterEach(async () => {
	const servers = activeServers;
	activeServers = [];
	await Promise.all(
		servers.map(
			(server) =>
				new Promise<void>((resolve, reject) => {
					server.close((err) => (err ? reject(err) : resolve()));
				}),
		),
	);
});

async function startServer(
	config: ProxyConfig = BASE_CONFIG,
	deps: ProxyDeps = {},
): Promise<string> {
	const server = createProxyServer(config, deps);
	activeServers.push(server);
	await new Promise<void>((resolve) => {
		server.listen(0, '127.0.0.1', () => resolve());
	});
	const { port } = server.address() as AddressInfo;
	return `http://127.0.0.1:${port}`;
}

describe('GET /health', () => {
	it('returns 200 OK with no-store', async () => {
		const baseUrl = await startServer();
		const res = await fetch(`${baseUrl}/health`);
		assert.equal(res.status, 200);
		assert.equal(res.headers.get('cache-control'), 'no-store');
		assert.equal(res.headers.get('strict-transport-security'), 'max-age=31536000');
		assert.equal(await res.text(), 'ok');
	});

	it('rejects non-GET with 405', async () => {
		const baseUrl = await startServer();
		const res = await fetch(`${baseUrl}/health`, { method: 'POST' });
		assert.equal(res.status, 405);
		assert.equal(res.headers.get('allow'), 'GET');
		assert.equal(res.headers.get('strict-transport-security'), 'max-age=31536000');
	});
});

describe('GET /oauth/google/callback', () => {
	it('redirects valid state + code with escaped meta/link, hashed CSP, and drops extra Google params', async () => {
		const baseUrl = await startServer();
		const params = new URLSearchParams({
			state: VALID_STATE,
			code: VALID_CODE,
			scope: 'https://www.googleapis.com/auth/calendar.app.created',
			authuser: '0',
			prompt: 'consent',
			hd: 'example.com',
		});
		const res = await fetch(`${baseUrl}/oauth/google/callback?${params.toString()}`);
		assert.equal(res.status, 200);
		assert.equal(res.headers.get('cache-control'), 'no-store');
		assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
		assert.equal(res.headers.get('strict-transport-security'), 'max-age=31536000');
		assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
		assert.equal(res.headers.get('x-frame-options'), 'DENY');
		assert.equal(res.headers.get('access-control-allow-origin'), null);

		const html = await res.text();
		assert.ok(!html.includes('<script'), 'must not contain script tags');
		assert.ok(!html.includes('authuser'), 'must drop extra Google params');
		assert.ok(!html.includes('scope='), 'must drop scope param');

		const expectedTarget = `obsidian://princelists-google-auth?${new URLSearchParams({
			state: VALID_STATE,
			code: VALID_CODE,
		}).toString()}`;
		const escapedTarget = expectedTarget.replace(/&/g, '&amp;');
		assert.ok(
			html.includes(`<meta http-equiv="refresh" content="0;url=${escapedTarget}">`),
			'meta refresh must contain HTML-escaped target URI',
		);
		assert.ok(
			html.includes(`href="${escapedTarget}"`),
			'fallback link must contain HTML-escaped target URI',
		);

		const styleMatch = /<style>([\s\S]*?)<\/style>/.exec(html);
		assert.ok(styleMatch?.[1], 'must include inline style for 44px touch target');
		assert.ok(styleMatch[1].includes('44px'), 'fallback link style must enforce 44px touch target');
		const styleHash = crypto.createHash('sha256').update(styleMatch[1]).digest('base64');
		assert.equal(
			res.headers.get('content-security-policy'),
			`default-src 'none'; style-src 'sha256-${styleHash}'; frame-ancestors 'none'`,
		);
	});

	it('forwards valid state + error', async () => {
		const baseUrl = await startServer();
		const res = await fetch(
			`${baseUrl}/oauth/google/callback?state=${VALID_STATE}&error=access_denied`,
		);
		assert.equal(res.status, 200);
		const html = await res.text();
		assert.ok(
			html.includes(`obsidian://princelists-google-auth?state=${VALID_STATE}&amp;error=access_denied`),
		);
	});

	it('rejects missing state, missing code/error, both code and error, duplicates, and XSS payloads with 400', async () => {
		const baseUrl = await startServer();
		const badQueries = [
			`code=${encodeURIComponent(VALID_CODE)}`,
			`state=short&code=${encodeURIComponent(VALID_CODE)}`,
			`state=${VALID_STATE}`,
			`state=${VALID_STATE}&code=${encodeURIComponent(VALID_CODE)}&error=access_denied`,
			`state=${VALID_STATE}&state=${VALID_STATE}&code=${encodeURIComponent(VALID_CODE)}`,
			`state=${VALID_STATE}&code=${encodeURIComponent(VALID_CODE)}&code=${encodeURIComponent(VALID_CODE)}`,
			`state=${VALID_STATE}&error=access_denied&error=server_error`,
			`state=${encodeURIComponent('"><script>alert(1)</script>' + 'a'.repeat(20))}&code=${encodeURIComponent(VALID_CODE)}`,
			`state=${VALID_STATE}&code=${encodeURIComponent('abc"><img src=x onerror=alert(1)>')}`,
			`state=${VALID_STATE}&error=${encodeURIComponent('access_denied"><script>')}`,
		];

		for (const query of badQueries) {
			const res = await fetch(`${baseUrl}/oauth/google/callback?${query}`);
			assert.equal(res.status, 400, `expected 400 for query: ${query}`);
			assert.equal(res.headers.get('cache-control'), 'no-store');
			assert.equal(res.headers.get('strict-transport-security'), 'max-age=31536000');
			assert.equal(res.headers.get('x-frame-options'), 'DENY');
			assert.ok(res.headers.get('content-security-policy')?.startsWith("default-src 'none'"));
		}
	});

	it('rejects non-GET with 405', async () => {
		const baseUrl = await startServer();
		const res = await fetch(`${baseUrl}/oauth/google/callback`, { method: 'POST' });
		assert.equal(res.status, 405);
		assert.equal(res.headers.get('allow'), 'GET');
	});
});

describe('POST /oauth/google/token', () => {
	it('exchanges authorization_code and returns upstream JSON with no-store and no CORS', async () => {
		let capturedUrl = '';
		let capturedBody = '';
		let capturedRedirect: RequestRedirect | undefined;
		const mockFetch: typeof fetch = async (input, init) => {
			capturedUrl = typeof input === 'string' ? input : input.toString();
			capturedBody = String(init?.body ?? '');
			capturedRedirect = init?.redirect;
			return new Response(
				JSON.stringify({ access_token: 'ya29.test', refresh_token: '1//test', expires_in: 3600 }),
				{ status: 200, headers: { 'content-type': 'application/json' } },
			);
		};

		const baseUrl = await startServer(BASE_CONFIG, { fetchFn: mockFetch });
		const res = await fetch(`${baseUrl}/oauth/google/token`, {
			method: 'POST',
			headers: { 'content-type': 'application/json; charset=utf-8' },
			body: JSON.stringify({
				grant_type: 'authorization_code',
				code: VALID_CODE,
				code_verifier: VALID_VERIFIER,
				redirect_uri: CALLBACK_URL,
			}),
		});

		assert.equal(res.status, 200);
		assert.equal(res.headers.get('cache-control'), 'no-store');
		assert.equal(res.headers.get('strict-transport-security'), 'max-age=31536000');
		assert.equal(res.headers.get('access-control-allow-origin'), null);
		assert.equal(capturedUrl, 'https://oauth2.googleapis.com/token');
		assert.equal(capturedRedirect, 'error');

		const sent = new URLSearchParams(capturedBody);
		assert.equal(sent.get('grant_type'), 'authorization_code');
		assert.equal(sent.get('code'), VALID_CODE);
		assert.equal(sent.get('code_verifier'), VALID_VERIFIER);
		assert.equal(sent.get('redirect_uri'), CALLBACK_URL);
		assert.equal(sent.get('client_id'), BASE_CONFIG.clientId);
		assert.equal(sent.get('client_secret'), BASE_CONFIG.clientSecret);

		const json = (await res.json()) as Record<string, unknown>;
		assert.equal(json.access_token, 'ya29.test');
	});

	it('exchanges refresh_token and passes through upstream 400 invalid_grant verbatim', async () => {
		let capturedBody = '';
		const mockFetch: typeof fetch = async (_input, init) => {
			capturedBody = String(init?.body ?? '');
			return new Response(JSON.stringify({ error: 'invalid_grant' }), {
				status: 400,
				headers: { 'content-type': 'application/json' },
			});
		};

		const baseUrl = await startServer(BASE_CONFIG, { fetchFn: mockFetch });
		const res = await fetch(`${baseUrl}/oauth/google/token`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({
				grant_type: 'refresh_token',
				refresh_token: '1//revoked-token',
			}),
		});

		assert.equal(res.status, 400);
		assert.equal(res.headers.get('cache-control'), 'no-store');
		assert.equal(res.headers.get('strict-transport-security'), 'max-age=31536000');
		assert.equal(res.headers.get('access-control-allow-origin'), null);
		const sent = new URLSearchParams(capturedBody);
		assert.equal(sent.get('grant_type'), 'refresh_token');
		assert.equal(sent.get('refresh_token'), '1//revoked-token');
		assert.equal(sent.get('client_secret'), BASE_CONFIG.clientSecret);
		assert.deepEqual(await res.json(), { error: 'invalid_grant' });
	});

	it('rejects non-POST (405), non-JSON Content-Type (415), oversized body (413), and invalid grants (400)', async () => {
		let fetchCalls = 0;
		const mockFetch: typeof fetch = async () => {
			fetchCalls += 1;
			return new Response('{}', { status: 200 });
		};
		const baseUrl = await startServer(BASE_CONFIG, { fetchFn: mockFetch });

		const getRes = await fetch(`${baseUrl}/oauth/google/token`);
		assert.equal(getRes.status, 405);
		assert.equal(getRes.headers.get('allow'), 'POST');

		const ctRes = await fetch(`${baseUrl}/oauth/google/token`, {
			method: 'POST',
			headers: { 'content-type': 'application/x-www-form-urlencoded' },
			body: 'grant_type=refresh_token&refresh_token=abc',
		});
		assert.equal(ctRes.status, 415);

		const bigRes = await fetch(`${baseUrl}/oauth/google/token`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ grant_type: 'refresh_token', refresh_token: 'x'.repeat(5000) }),
		});
		assert.equal(bigRes.status, 413);

		const badPayloads: unknown[] = [
			{ grant_type: 'client_credentials' },
			{ grant_type: 'authorization_code', code: VALID_CODE, code_verifier: 'short', redirect_uri: CALLBACK_URL },
			{
				grant_type: 'authorization_code',
				code: VALID_CODE,
				code_verifier: VALID_VERIFIER,
				redirect_uri: 'https://evil.example.com/callback',
			},
			{ grant_type: 'refresh_token', refresh_token: '' },
		];

		for (const payload of badPayloads) {
			const res = await fetch(`${baseUrl}/oauth/google/token`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(payload),
			});
			assert.equal(res.status, 400, `expected 400 for payload: ${JSON.stringify(payload)}`);
		}

		assert.equal(fetchCalls, 0, 'invalid requests must never call upstream Google token endpoint');
	});

	it('returns 504 when upstream times out', async () => {
		const mockFetch: typeof fetch = (_input, init) =>
			new Promise((_resolve, reject) => {
				init?.signal?.addEventListener('abort', () => {
					reject(init.signal?.reason ?? new DOMException('Timed out', 'TimeoutError'));
				});
			});

		const baseUrl = await startServer(BASE_CONFIG, {
			fetchFn: mockFetch,
			upstreamTimeoutMs: 25,
		});
		const res = await fetch(`${baseUrl}/oauth/google/token`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ grant_type: 'refresh_token', refresh_token: '1//token' }),
		});
		assert.equal(res.status, 504);
		assert.deepEqual(await res.json(), { error: 'upstream_timeout' });
	});

	it('rate-limits by the right-most X-Forwarded-For entry and resets after the window expires', async () => {
		const mockFetch: typeof fetch = async () =>
			new Response(JSON.stringify({ access_token: 'ok' }), {
				status: 200,
				headers: { 'content-type': 'application/json' },
			});

		let now = 1_000_000;
		const baseUrl = await startServer(BASE_CONFIG, {
			fetchFn: mockFetch,
			nowFn: () => now,
			rateLimitMax: 2,
			rateLimitWindowMs: 60_000,
		});
		const post = (xff: string) =>
			fetch(`${baseUrl}/oauth/google/token`, {
				method: 'POST',
				headers: {
					'content-type': 'application/json',
					'x-forwarded-for': xff,
				},
				body: JSON.stringify({ grant_type: 'refresh_token', refresh_token: '1//token' }),
			});

		assert.equal((await post('1.1.1.1, 203.0.113.10')).status, 200);
		assert.equal((await post('2.2.2.2, 203.0.113.10')).status, 200);
		const limited = await post('3.3.3.3, 203.0.113.10');
		assert.equal(limited.status, 429);
		assert.ok(limited.headers.get('retry-after'));

		// Different right-most IP has its own bucket.
		assert.equal((await post('3.3.3.3, 203.0.113.11')).status, 200);

		// Advancing past the window resets the rate limit.
		now += 60_001;
		assert.equal((await post('3.3.3.3, 203.0.113.10')).status, 200);
	});

	it('groups IPv6 clients by /64 prefix and rejects new IPs with 429 when buckets are full', async () => {
		const mockFetch: typeof fetch = async () =>
			new Response(JSON.stringify({ access_token: 'ok' }), {
				status: 200,
				headers: { 'content-type': 'application/json' },
			});

		const baseUrl = await startServer(BASE_CONFIG, {
			fetchFn: mockFetch,
			rateLimitMax: 2,
			rateLimitWindowMs: 60_000,
			rateLimitMaxBuckets: 2,
		});
		const post = (ip: string) =>
			fetch(`${baseUrl}/oauth/google/token`, {
				method: 'POST',
				headers: {
					'content-type': 'application/json',
					'x-forwarded-for': ip,
				},
				body: JSON.stringify({ grant_type: 'refresh_token', refresh_token: '1//token' }),
			});

		// Rotating IPv6 addresses in the same /64 share one bucket.
		assert.equal((await post('2001:db8:abcd:12::1')).status, 200);
		assert.equal((await post('2001:db8:abcd:12::2')).status, 200);
		assert.equal((await post('2001:db8:abcd:12::3')).status, 429);

		// Second distinct IP fills the 2-bucket cap; a third unseen IP gets 429 without evicting bucket 1.
		assert.equal((await post('198.51.100.1')).status, 200);
		assert.equal((await post('198.51.100.2')).status, 429);
		assert.equal((await post('2001:db8:abcd:12::4')).status, 429);
	});

	it('rejects malformed JSON (400) and chunked bodies over 4 KiB without Content-Length (413)', async () => {
		const baseUrl = await startServer();
		const badJson = await fetch(`${baseUrl}/oauth/google/token`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: '{not-json',
		});
		assert.equal(badJson.status, 400);
		assert.deepEqual(await badJson.json(), { error: 'invalid_request' });

		const { port } = new URL(baseUrl);
		const chunkedStatus = await new Promise<number>((resolve, reject) => {
			const req = http.request(
				{
					host: '127.0.0.1',
					port: Number(port),
					path: '/oauth/google/token',
					method: 'POST',
					headers: {
						'content-type': 'application/json',
						'transfer-encoding': 'chunked',
					},
				},
				(res) => {
					res.resume();
					resolve(res.statusCode ?? 0);
				},
			);
			req.on('error', reject);
			req.write('{"grant_type":"refresh_token","refresh_token":"');
			req.write('x'.repeat(5000));
			req.end('"}');
		});
		assert.equal(chunkedStatus, 413);
	});

	it('returns 502 on upstream network error, non-JSON body, or oversized upstream body', async () => {
		const netErrUrl = await startServer(BASE_CONFIG, {
			fetchFn: async () => {
				throw new Error('connection refused');
			},
		});
		const netRes = await fetch(`${netErrUrl}/oauth/google/token`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ grant_type: 'refresh_token', refresh_token: '1//token' }),
		});
		assert.equal(netRes.status, 502);
		assert.deepEqual(await netRes.json(), { error: 'upstream_error' });

		const htmlErrUrl = await startServer(BASE_CONFIG, {
			fetchFn: async () => new Response('<html>502 Bad Gateway</html>', { status: 502 }),
		});
		const htmlRes = await fetch(`${htmlErrUrl}/oauth/google/token`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ grant_type: 'refresh_token', refresh_token: '1//token' }),
		});
		assert.equal(htmlRes.status, 502);
		assert.deepEqual(await htmlRes.json(), { error: 'upstream_error' });

		const hugeErrUrl = await startServer(BASE_CONFIG, {
			fetchFn: async () =>
				new Response(JSON.stringify({ padding: 'x'.repeat(70_000) }), {
					status: 200,
					headers: { 'content-type': 'application/json' },
				}),
		});
		const hugeRes = await fetch(`${hugeErrUrl}/oauth/google/token`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ grant_type: 'refresh_token', refresh_token: '1//token' }),
		});
		assert.equal(hugeRes.status, 502);
		assert.deepEqual(await hugeRes.json(), { error: 'upstream_error' });
	});

	it('survives a client disconnecting mid-body without crashing', async () => {
		const baseUrl = await startServer();
		const { port } = new URL(baseUrl);
		await new Promise<void>((resolve, reject) => {
			const socket = net.connect(Number(port), '127.0.0.1', () => {
				socket.write(
					'POST /oauth/google/token HTTP/1.1\r\n' +
						'Host: 127.0.0.1\r\n' +
						'Content-Type: application/json\r\n' +
						'Content-Length: 100\r\n\r\n' +
						'{"partial":',
				);
				setTimeout(() => {
					socket.destroy();
					resolve();
				}, 10);
			});
			socket.on('error', reject);
		});

		const health = await fetch(`${baseUrl}/health`);
		assert.equal(health.status, 200);
	});
});

describe('malformed and unknown routes', () => {
	it('returns 400 on malformed scheme-relative URL without crashing', async () => {
		const baseUrl = await startServer();
		const { port } = new URL(baseUrl);
		const rawResponse = await new Promise<string>((resolve, reject) => {
			const socket = net.connect(Number(port), '127.0.0.1', () => {
				socket.write('GET //foo:bar HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n');
			});
			let data = '';
			socket.on('data', (chunk) => {
				data += chunk.toString('utf8');
			});
			socket.on('end', () => resolve(data));
			socket.on('error', reject);
		});
		assert.ok(rawResponse.startsWith('HTTP/1.1 400'), `expected 400, got: ${rawResponse}`);
		assert.ok(rawResponse.toLowerCase().includes('strict-transport-security: max-age=31536000'));

		const health = await fetch(`${baseUrl}/health`);
		assert.equal(health.status, 200);
	});

	it('returns 404 with no-store', async () => {
		const baseUrl = await startServer();
		const res = await fetch(`${baseUrl}/unknown`);
		assert.equal(res.status, 404);
		assert.equal(res.headers.get('cache-control'), 'no-store');
		assert.equal(res.headers.get('strict-transport-security'), 'max-age=31536000');
	});
});
