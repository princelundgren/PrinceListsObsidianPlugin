/** Returns a copy of `options` with ` (default)` appended to `defaultKey`'s label. */
export function withDefaultOption<K extends string>(options: Record<K, string>, defaultKey: K): Record<K, string> {
	return { ...options, [defaultKey]: `${options[defaultKey]} (default)` };
}
