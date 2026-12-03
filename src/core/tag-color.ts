/** A tag color as the settings' dropdown stores it: none (muted outline in lists, Obsidian's tag colors with outline on open cards and popovers), Obsidian's own tag style everywhere, or a theme color. */
export const TAG_COLORS = ['none', 'obsidian', 'red', 'orange', 'yellow', 'green', 'cyan', 'blue', 'purple', 'pink'] as const;
export type TagColor = (typeof TAG_COLORS)[number];

export const DEFAULT_TAG_COLOR: TagColor = 'none';

/** A stored tag color as one of the choices: the default when it is none of them. */
export function tagColorOf(stored: unknown): TagColor {
	return TAG_COLORS.find((color) => color === stored) ?? DEFAULT_TAG_COLOR;
}
