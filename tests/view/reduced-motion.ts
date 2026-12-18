/** Stubs window.matchMedia for prefers-reduced-motion and returns a restorer. */
export function stubReducedMotion(reduce: boolean): () => void {
	const prev = Object.getOwnPropertyDescriptor(window, 'matchMedia');
	Object.defineProperty(window, 'matchMedia', {
		configurable: true,
		writable: true,
		value: (query: string) => ({ matches: reduce && query === '(prefers-reduced-motion: reduce)' }) as MediaQueryList,
	});
	let restored = false;
	return () => {
		if (restored) return;
		restored = true;
		if (prev) Object.defineProperty(window, 'matchMedia', prev);
		else Reflect.deleteProperty(window, 'matchMedia');
	};
}
