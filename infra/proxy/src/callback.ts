import crypto from 'node:crypto';
import type http from 'node:http';

export const CODE_RE = /^[A-Za-z0-9/_.-]{1,512}$/;
const STATE_RE = /^[A-Za-z0-9_-]{32,128}$/;
const ERROR_RE = /^[a-z0-9_]{1,64}$/;

const CALLBACK_CSS = [
	':root{color-scheme:light dark;font-family:system-ui,-apple-system,sans-serif}',
	'body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;text-align:center}',
	'.card{max-width:420px}',
	'.btn{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:0 20px;border-radius:8px;background:#5b4bff;color:#fff;text-decoration:none;font-weight:600}',
].join('');

const CALLBACK_STYLE_HASH = crypto
	.createHash('sha256')
	.update(CALLBACK_CSS)
	.digest('base64');

const CALLBACK_HEADERS: Record<string, string> = {
	'content-type': 'text/html; charset=utf-8',
	'cache-control': 'no-store',
	'referrer-policy': 'no-referrer',
	'strict-transport-security': 'max-age=31536000',
	'x-content-type-options': 'nosniff',
	'x-frame-options': 'DENY',
	'content-security-policy': `default-src 'none'; style-src 'sha256-${CALLBACK_STYLE_HASH}'; frame-ancestors 'none'`,
};

function escapeHtml(value: string): string {
	return value
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}

function sendInvalidCallback(res: http.ServerResponse): void {
	res.writeHead(400, CALLBACK_HEADERS);
	res.end('<!doctype html><title>Invalid request</title><p>Invalid OAuth callback request.</p>');
}

export function handleCallback(req: http.IncomingMessage, res: http.ServerResponse, url: URL): void {
	if (req.method !== 'GET') {
		res.writeHead(405, { ...CALLBACK_HEADERS, allow: 'GET' });
		res.end('Method not allowed');
		return;
	}

	const states = url.searchParams.getAll('state');
	const codes = url.searchParams.getAll('code');
	const errors = url.searchParams.getAll('error');

	const state = states.length === 1 ? states[0] : undefined;
	const hasCode = codes.length > 0;
	const hasError = errors.length > 0;

	if (!state || !STATE_RE.test(state) || hasCode === hasError) {
		sendInvalidCallback(res);
		return;
	}

	const targetParams = new URLSearchParams();
	targetParams.set('state', state);

	if (hasCode) {
		const code = codes.length === 1 ? codes[0] : undefined;
		if (!code || !CODE_RE.test(code)) {
			sendInvalidCallback(res);
			return;
		}
		targetParams.set('code', code);
	} else {
		const error = errors.length === 1 ? errors[0] : undefined;
		if (!error || !ERROR_RE.test(error)) {
			sendInvalidCallback(res);
			return;
		}
		targetParams.set('error', error);
	}

	const escapedTarget = escapeHtml(`obsidian://princelists-google-auth?${targetParams.toString()}`);
	const html = [
		'<!doctype html>',
		'<html lang="en">',
		'<head>',
		'<meta charset="utf-8">',
		'<meta name="viewport" content="width=device-width,initial-scale=1">',
		`<meta http-equiv="refresh" content="0;url=${escapedTarget}">`,
		'<title>Returning to Obsidian</title>',
		`<style>${CALLBACK_CSS}</style>`,
		'</head>',
		'<body>',
		'<div class="card">',
		'<p>Returning to Obsidian…</p>',
		`<p><a class="btn" href="${escapedTarget}">Open Obsidian</a></p>`,
		'</div>',
		'</body>',
		'</html>',
	].join('');

	res.writeHead(200, CALLBACK_HEADERS);
	res.end(html);
}
