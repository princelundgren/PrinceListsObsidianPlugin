import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

// The obsidian package has types only, so Vite can't resolve it for a test in jsdom. Each test that
// needs it defines its exports with vi.mock, which takes precedence over this stub.
export default defineConfig({
	test: {
		alias: {
			obsidian: resolve(import.meta.dirname, 'tests/obsidian-stub.ts'),
		},
	},
});
