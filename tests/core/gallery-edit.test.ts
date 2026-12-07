import { describe, expect, it } from 'vitest';
import { galleryEditKind, isGalleryValue, onlyViewDiffers, planGalleryView } from '../../src/core/gallery-edit';
import { applyMarkerEdit } from '../../src/core/marker-edit';

describe('isGalleryValue', () => {
	it('recognizes princelists-view: gallery case-insensitively', () => {
		expect(isGalleryValue({ princelists: true, 'princelists-view': 'gallery' })).toBe(true);
		expect(isGalleryValue({ princelists: true, 'princelists-view': ' Gallery ' })).toBe(true);
	});

	it('returns false for missing, non-gallery, or non-mapping values', () => {
		expect(isGalleryValue({ princelists: true })).toBe(false);
		expect(isGalleryValue({ princelists: true, 'princelists-view': 'list' })).toBe(false);
		expect(isGalleryValue({ princelists: true, 'princelists-view': true })).toBe(false);
		expect(isGalleryValue(null)).toBe(false);
		expect(isGalleryValue(['gallery'])).toBe(false);
	});
});

describe('planGalleryView', () => {
	it('inserts princelists-view: gallery before the closing delimiter', () => {
		const text = '---\nprincelists: true\n---\n- [ ] Milk\n';
		const plan = planGalleryView(text, { closingLine: 2, isMapping: true }, true);
		expect(plan).toEqual({ start: 2, deleteCount: 0, insert: ['princelists-view: gallery'] });
		if (plan && !('refused' in plan)) {
			expect(galleryEditKind(plan)).toBe('insert');
			expect(applyMarkerEdit(text, plan)).toBe('---\nprincelists: true\nprincelists-view: gallery\n---\n- [ ] Milk\n');
		}
	});

	it('returns null when princelists-view: gallery is already set', () => {
		const text = '---\nprincelists: true\nprincelists-view: gallery\n---\n- [ ] Milk\n';
		expect(planGalleryView(text, { closingLine: 3, isMapping: true }, true)).toBeNull();
	});

	it('replaces an existing or quoted princelists-view value in place, preserving CRLF', () => {
		const text = '---\r\nprincelists: true\r\n"princelists-view": list\r\n---\r\n- [ ] Milk\r\n';
		const plan = planGalleryView(text, { closingLine: 3, isMapping: true }, true);
		expect(plan).toEqual({ start: 2, deleteCount: 1, insert: ['princelists-view: gallery'] });
		if (plan && !('refused' in plan)) {
			expect(galleryEditKind(plan)).toBe('change');
			expect(applyMarkerEdit(text, plan)).toBe('---\r\nprincelists: true\r\nprincelists-view: gallery\r\n---\r\n- [ ] Milk\r\n');
		}
	});

	it('removes princelists-view when turning gallery mode off', () => {
		const text = '---\nprincelists: true\nprincelists-view: gallery\n---\n- [ ] Milk\n';
		const plan = planGalleryView(text, { closingLine: 3, isMapping: true }, false);
		expect(plan).toEqual({ start: 2, deleteCount: 1, insert: [] });
		if (plan && !('refused' in plan)) {
			expect(galleryEditKind(plan)).toBe('delete');
			expect(applyMarkerEdit(text, plan)).toBe('---\nprincelists: true\n---\n- [ ] Milk\n');
		}
	});

	it('refuses non-mapping frontmatter, multiline values (block, indented, list), duplicate keys, and missing key on off', () => {
		expect(planGalleryView('---\n- a\n---\n', { closingLine: 2, isMapping: false }, true)).toEqual({ refused: 'not-a-mapping' });
		expect(planGalleryView('- [ ] a\n', null, true)).toEqual({ refused: 'not-a-mapping' });
		expect(
			planGalleryView('---\nprincelists: true\nprincelists-view: |\n  gallery\n---\n', { closingLine: 4, isMapping: true }, false),
		).toEqual({ refused: 'multiline-value' });
		expect(
			planGalleryView('---\nprincelists: true\nprincelists-view:\n  gallery\n---\n', { closingLine: 4, isMapping: true }, false),
		).toEqual({ refused: 'multiline-value' });
		expect(
			planGalleryView('---\nprincelists: true\nprincelists-view:\n- gallery\n---\n', { closingLine: 4, isMapping: true }, false),
		).toEqual({ refused: 'multiline-value' });
		expect(
			planGalleryView('---\nprincelists: true\nprincelists-view: gallery\nprincelists-view: list\n---\n', { closingLine: 4, isMapping: true }, false),
		).toEqual({ refused: 'duplicate-key' });
		expect(planGalleryView('---\nprincelists: true\n---\n', { closingLine: 2, isMapping: true }, false)).toEqual({ refused: 'not-found' });
	});
});

describe('onlyViewDiffers', () => {
	it('accepts identical mappings except princelists-view', () => {
		expect(onlyViewDiffers({ princelists: true, tags: ['a'] }, { princelists: true, tags: ['a'], 'princelists-view': 'gallery' })).toBe(true);
		expect(onlyViewDiffers({ princelists: true, tags: ['a'] }, { princelists: true, tags: ['b'], 'princelists-view': 'gallery' })).toBe(false);
		expect(onlyViewDiffers(null, { 'princelists-view': 'gallery' })).toBe(true);
		expect(onlyViewDiffers(['x'], { 'princelists-view': 'gallery' })).toBe(false);
	});
});
