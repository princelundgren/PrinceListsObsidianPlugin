import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { THEME_COLORS } from '../src/core/theme-color';

const styles = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');

test('styles.css has no :has(), which the community directory review warns against', () => {
	expect(styles).not.toMatch(/:has\(/);
});

test.each(THEME_COLORS)('styles.css gives the star a color for %s', (color) => {
	expect(styles).toContain(`.princelists-star-color-${color} {`);
});

test('styles.css lays the settings preview out under its name', () => {
	expect(styles).toContain('.princelists-settings-preview {');
});

test('styles.css stretches the settings preview across the row when Obsidian stacks it', () => {
	const rule = styles.match(/\.princelists-settings-preview > \.princelists-settings-preview-rows \{([^}]*)\}/)?.[1];
	expect(rule).toContain('align-self: stretch;');
});

test('styles.css colors what Find matches with the theme\'s highlight', () => {
	const rule = styles.match(/::highlight\(princelists-find\) \{([^}]*)\}/)?.[1];
	expect(rule).toContain('background-color: var(--highlight-background);');
});

test('styles.css colors what Find matches in the notes editor with the same highlight', () => {
	const rule = styles.match(/\.princelists-find-match \{([^}]*)\}/)?.[1];
	expect(rule).toContain('background-color: var(--highlight-background);');
});

test('styles.css lets a strip tag wider than the strip wrap, past Obsidian\'s nowrap on buttons', () => {
	const rule = styles.match(/\nbutton\.princelists-strip-tag \{([^}]*)\}/)?.[1];
	expect(rule).toContain('white-space: normal;');
	expect(rule).toContain('overflow-wrap: anywhere;');
});

test('styles.css keeps a desktop card\'s buttons and a popover below them clear of the floating "+"', () => {
	const rule = styles.match(/\.princelists-has-floating-add:not\(\.princelists-is-mobile\) \.princelists-card-tools,([^{]*)\{([^}]*)\}/);
	expect(rule?.[1]).toContain('.princelists-tag-popover.princelists-card-popover-below');
	expect(rule?.[1]).toContain('.princelists-repeat-popover.princelists-card-popover-below');
	expect(rule?.[2]).toContain('scroll-margin-bottom: calc(var(--size-4-4) + var(--size-4-12) + var(--view-bottom-spacing, 0px) + var(--princelists-status-bar-room, 0px));');
});
