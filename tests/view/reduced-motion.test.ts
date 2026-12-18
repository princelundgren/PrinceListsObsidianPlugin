// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { stubReducedMotion } from './reduced-motion';

describe('stubReducedMotion', () => {
	const proto = Object.getPrototypeOf(window) as object;
	let origOwn: PropertyDescriptor | undefined;
	let origProto: PropertyDescriptor | undefined;

	beforeEach(() => {
		origOwn = Object.getOwnPropertyDescriptor(window, 'matchMedia');
		origProto = Object.getOwnPropertyDescriptor(proto, 'matchMedia');
		Reflect.deleteProperty(window, 'matchMedia');
		Reflect.deleteProperty(proto, 'matchMedia');
	});

	afterEach(() => {
		if (origOwn) Object.defineProperty(window, 'matchMedia', origOwn);
		else Reflect.deleteProperty(window, 'matchMedia');
		if (origProto) Object.defineProperty(proto, 'matchMedia', origProto);
		else Reflect.deleteProperty(proto, 'matchMedia');
	});

	test('stubs prefers-reduced-motion and removes matchMedia when absent', () => {
		const restore = stubReducedMotion(true);
		expect(window.matchMedia('(prefers-reduced-motion: reduce)').matches).toBe(true);
		expect(window.matchMedia('(min-width: 1px)').matches).toBe(false);
		restore();
		expect('matchMedia' in window).toBe(false);
	});

	test('restores own descriptors across nested stubs', () => {
		const orig = () => ({ matches: false }) as MediaQueryList;
		Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true, value: orig });
		const outer = stubReducedMotion(true);
		const inner = stubReducedMotion(false);
		expect(window.matchMedia('(prefers-reduced-motion: reduce)').matches).toBe(false);
		inner();
		expect(window.matchMedia('(prefers-reduced-motion: reduce)').matches).toBe(true);
		outer();
		expect(Object.getOwnPropertyDescriptor(window, 'matchMedia')?.value).toBe(orig);
	});

	test('removes the own shadowing property when matchMedia is on the prototype', () => {
		const protoFn = () => ({ matches: false }) as MediaQueryList;
		Object.defineProperty(proto, 'matchMedia', { configurable: true, writable: true, value: protoFn });
		const restore = stubReducedMotion(true);
		expect(window.matchMedia('(prefers-reduced-motion: reduce)').matches).toBe(true);
		restore();
		expect(Object.prototype.hasOwnProperty.call(window, 'matchMedia')).toBe(false);
		expect(Reflect.get(window, 'matchMedia')).toBe(protoFn);
	});

	test('ignores repeated calls to the same restorer after a newer stub is installed', () => {
		const first = stubReducedMotion(true);
		first();
		const second = stubReducedMotion(true);
		first();
		expect(window.matchMedia('(prefers-reduced-motion: reduce)').matches).toBe(true);
		second();
		expect('matchMedia' in window).toBe(false);
	});
});
