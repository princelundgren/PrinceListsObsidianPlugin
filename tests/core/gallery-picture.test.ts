import { describe, expect, it } from 'vitest';
import { itemMediaLinks, itemPictureLinks } from '../../src/core/gallery-picture';

describe('itemMediaLinks', () => {
	it('returns vault picture and video linkpaths in reading order with their media kind', () => {
		expect(
			itemMediaLinks([
				'\t![[demo.mp4]]',
				'\t![alt](second.png) and ![[clip.webm|300]] and ![walk](movies/walk.mov)',
			]),
		).toEqual([
			{ linkpath: 'demo.mp4', kind: 'video' },
			{ linkpath: 'second.png', kind: 'image' },
			{ linkpath: 'clip.webm', kind: 'video' },
			{ linkpath: 'movies/walk.mov', kind: 'video' },
		]);
	});

	it('skips fenced code blocks, inline code spans, remote video URLs, and non-media embeds', () => {
		const lines = [
			'\t```md',
			'\t![[in-fence.mp4]]',
			'\t```',
			'\tUse `![[inline.webm]]` here.',
			'\t![web](https://example.com/clip.mp4)',
			'\t![[Other note]]',
			'\t![[real.ogv]]',
		];
		expect(itemMediaLinks(lines)).toEqual([{ linkpath: 'real.ogv', kind: 'video' }]);
	});
});

describe('itemPictureLinks', () => {
	it('returns vault picture linkpaths in reading order', () => {
		expect(itemPictureLinks(['\t![[first.jpg]]', '\tSome note with ![alt](second.png) and ![[third.webp|200]]'])).toEqual([
			'first.jpg',
			'second.png',
			'third.webp',
		]);
	});

	it('skips fenced code blocks (backticks and tildes)', () => {
		const lines = [
			'\t```md',
			'\t![[in-backtick-fence.png]]',
			'\t```',
			'\t~~~',
			'\t![[in-tilde-fence.jpg]]',
			'\t~~~',
			'\t![[real.jpg]]',
		];
		expect(itemPictureLinks(lines)).toEqual(['real.jpg']);
	});

	it('skips inline code spans including triple-backtick spans, while keeping embeds after unclosed backticks', () => {
		const lines = [
			'\tUse `![[inline.png]]`, `` `![[double.jpg]]` ``, or ```![[triple.png]]``` to embed.',
			'\t`unclosed ![[real-after-unclosed.png]]',
			'\t![[actual.webp]]',
		];
		expect(itemPictureLinks(lines)).toEqual(['real-after-unclosed.png', 'actual.webp']);
	});

	it('ignores remote image URLs and non-picture embeds', () => {
		const lines = [
			'\t![web](https://example.com/photo.jpg)',
			'\t![[Other note]]',
			'\t![[clip.mp4]]',
			'\t![[local.png]]',
		];
		expect(itemPictureLinks(lines)).toEqual(['local.png']);
	});
});
