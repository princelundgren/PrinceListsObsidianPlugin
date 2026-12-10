const BASE = 'Untitled list';

// Compared case-insensitively: macOS and iOS volumes are, so `untitled list.md` blocks the name.
export function nextUntitledName(existing: ReadonlySet<string>, base = BASE): string {
	const taken = new Set([...existing].map((name) => name.toLowerCase()));
	let name = base;
	for (let n = 1; taken.has(`${name}.md`.toLowerCase()); n++) name = `${base} ${n}`;
	return name;
}
