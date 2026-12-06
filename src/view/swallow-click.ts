/**
 * One-shot click guard for pointer gestures (holds and touch drags) that synthesize a trailing
 * `click` on release, with a 0 ms reset so an aborted gesture cannot swallow a later activation.
 */
export interface ClickSwallower {
	set(): void;
	releaseSoon(): void;
	take(): boolean;
	reset(): void;
}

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
			}, 0);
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
