// Reads the settings of a docs folder.
//
// A folder with `manual.config.mjs` is a site of one manual. A folder with
// `site.config.mjs` is a site of several manuals, each in its own folder with
// its own `manual.config.mjs`, served under `/<slug>/`.

import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const SLUG = /^[a-z0-9][a-z0-9-]*$/;
// The kit's pages for the PDF and the search index; a manual by one of these
// names would collide with them.
const RESERVED = new Set(['cover', 'print', 'pagefind']);

/** A title as part of a file name: "Store / Forward" gives Store-Forward. */
export function fileName(title) {
	return title.replace(/[^\p{L}\p{M}\p{N}._]+/gu, '-').replace(/^-+|-+$/g, '') || 'Manual';
}

async function load(file) {
	// A query string makes a second read in the same process load the file again.
	return (await import(`${pathToFileURL(file).href}?t=${Date.now()}`)).default;
}

function fail(message) {
	throw new Error(`mustry-docs: ${message}`);
}

/** The look of a site of several manuals: its styles, Starlight component overrides and public files. */
function look(dir, c) {
	return {
		css: (c.customCss ?? []).map((file) => resolve(dir, file)),
		components: Object.fromEntries(Object.entries(c.components ?? {}).map(([name, file]) => [name, resolve(dir, file)])),
		public: existsSync(join(dir, 'public')) ? join(dir, 'public') : null,
	};
}

/** The site's settings and where each manual's folder is, before any build. */
export async function readSite(dir) {
	const siteFile = join(dir, 'site.config.mjs');
	const manualFile = join(dir, 'manual.config.mjs');
	if (existsSync(siteFile)) {
		const site = await load(siteFile);
		if (!site?.site) fail(`${siteFile}: set \`site\`, the public address`);
		if (!Array.isArray(site.manuals) || !site.manuals.length) fail(`${siteFile}: list at least one manual`);
		const slugs = new Set();
		const manuals = site.manuals.map((m) => {
			if (!SLUG.test(m.slug ?? '')) fail(`${siteFile}: slug "${m.slug}" must be lower case letters, digits and dashes`);
			if (slugs.has(m.slug)) fail(`${siteFile}: slug "${m.slug}" is listed twice`);
			if (RESERVED.has(m.slug)) fail(`${siteFile}: slug "${m.slug}" is the kit's own; pick another`);
			slugs.add(m.slug);
			if (!m.path) fail(`${siteFile}: manual "${m.slug}" has no \`path\``);
			return { slug: m.slug, path: resolve(dir, m.path) };
		});
		return {
			site: site.site,
			title: site.title ?? 'Documentation',
			description: site.description ?? '',
			repo: site.repo ?? null,
			head: site.head ?? [],
			...look(dir, site),
			multi: true,
			manuals,
		};
	}
	if (existsSync(manualFile)) {
		const manual = await load(manualFile);
		if (!manual?.site) fail(`${manualFile}: set \`site\`, the public address`);
		return {
			site: manual.site,
			title: manual.title,
			description: manual.description ?? '',
			repo: manual.repo ?? null,
			head: manual.head ?? [],
			// The manual's own customCss and public folder serve the whole site.
			css: [],
			components: {},
			public: null,
			multi: false,
			manuals: [{ slug: '', path: resolve(dir) }],
		};
	}
	fail(`${dir} has neither site.config.mjs nor manual.config.mjs`);
}

/** Reads one manual's settings. A version given on the command line wins over the manual's own. */
export async function readManual(m) {
	const file = join(m.path, 'manual.config.mjs');
	if (!existsSync(file)) fail(`${file} not found`);
	const c = await load(file);
	if (!c?.title) fail(`${file}: set \`title\``);
	return {
		...m,
		version: m.version || c.version || '',
		title: c.title,
		description: c.description ?? '',
		sidebar: c.sidebar ?? null,
		generate: c.generate ? resolve(m.path, c.generate) : null,
		customCss: (c.customCss ?? []).map((file) => resolve(m.path, file)),
		editBranch: c.editBranch ?? null,
		pdf: {
			file: c.pdf?.file ?? `${fileName(c.title)}-User-Manual`,
			eyebrow: c.pdf?.eyebrow ?? '',
			subtitle: c.pdf?.subtitle ?? 'User Manual',
		},
	};
}
