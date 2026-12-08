const WIKILINK = /^\[\[([^[\]|]+)(?:\|[^[\]]*)?\]\]$/;

// The list a `princelists` code block names: its one non-blank line is a wikilink. The alias, if any,
// isn't part of the link.
export function blockLink(source: string): string | null {
	const lines = source.split('\n').map((line) => line.trim()).filter((line) => line !== '');
	if (lines.length !== 1) return null;
	return WIKILINK.exec(lines[0] as string)?.[1] ?? null;
}

// Formats a fenced `princelists` code block linking `linkText`, starting on a fresh line when
// inserted mid-line.
export function formatEmbeddedListBlock(linkText: string, atLineStart: boolean): string {
	const prefix = atLineStart ? '' : '\n';
	return `${prefix}\`\`\`princelists\n[[${linkText}]]\n\`\`\`\n`;
}
