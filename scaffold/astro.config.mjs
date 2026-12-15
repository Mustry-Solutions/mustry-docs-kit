// Written by mustry-docs-kit. The settings come from kit.json, which the
// mustry-docs command writes from the docs folder's config files.
import { readFileSync } from 'node:fs';

import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import { satteri } from '@astrojs/markdown-satteri';

const kit = JSON.parse(readFileSync(new URL('./kit.json', import.meta.url), 'utf8'));

export default defineConfig({
	site: kit.site,
	base: kit.base,
	outDir: kit.outDir,
	trailingSlash: 'always',
	markdown: {
		// No smart punctuation: it would turn `--` into dashes and quotes into
		// curly quotes outside code.
		processor: satteri({ features: { smartPunctuation: false } }),
	},
	vite: { server: { fs: { allow: ['.', ...kit.allow] } } },
	integrations: [
		starlight({
			title: kit.title,
			description: kit.description,
			logo: { src: './src/theme/mustry-mark.svg', alt: 'Mustry Solutions' },
			favicon: '/favicon.svg',
			customCss: ['./src/theme/mustry.css', ...kit.customCss],
			components: kit.components,
			head: kit.head,
			social: kit.repo ? [{ icon: 'github', label: 'GitHub', href: kit.repo }] : [],
			lastUpdated: false,
			sidebar: kit.sidebar ?? undefined,
		}),
	],
});
