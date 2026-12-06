/**
 * One-shot click guard for pointer gestures (holds and touch drags) that synthesize a trailing
 * `click` on release, with a delayed reset (`RELEASE_MS`) so an aborted gesture cannot swallow a later activation.
 */
export interface ClickSwallower {
	set(): void;
	releaseSoon(): void;
	take(): boolean;
	reset(): void;
}

/**
 * Delay (ms) before an unconsumed click guard resets after release. Long enough to outlive
 * mobile WebView touch-to-click synthesis while still clearing after aborted gestures.
 */
const RELEASE_MS = 400;

export function clickSwallower(): ClickSwallower {
	let on = false;
	let timer: number | null = null;
	const clear = (): void => {
		if (timer === null) return;
		window.clearTimeout(timer);
		timer = null;
	};
	return {
		set: () => {
			clear();
			on = true;
		},
		releaseSoon: () => {
			if (!on) return;
			clear();
			timer = window.setTimeout(() => {
				timer = null;
				on = false;
			}, RELEASE_MS);
		},
		take: () => {
			clear();
			const was = on;
			on = false;
			return was;
		},
		reset: () => {
			clear();
			on = false;
		},
	};
}
