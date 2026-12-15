#!/usr/bin/env node
// mustry-docs: builds a Mustry documentation site and its PDFs from a docs
// folder. See README.md.

import { mkdirSync, readFileSync, readdirSync, rmSync, watch, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { build as astroBuild, dev as astroDev } from 'astro';

import { assemble, generate, pack } from '../lib/assemble.mjs';
import { checkLinks } from '../lib/check-links.mjs';
import { readManual, readSite } from '../lib/config.mjs';

const USAGE = `Usage: mustry-docs <command> [options]

Commands:
  build   build the site into dist/
  dev     serve the site on localhost, rebuilt on every change
  pack    write each manual's pages, generated ones included, to
          dist-pack/<title>-Manual-Pages.tar.gz, for a site elsewhere to build

Options:
  --pdf             also print each manual to dist-pdf/<file>.pdf (build only)
  --version X.Y.Z   the version on the PDF's cover and footer, and in the pack
  --only <slug>     only this manual of a site of several
  --dir <path>      the docs folder (default: the current folder)`;

const { values, positionals } = parseArgs({
	allowPositionals: true,
	options: {
		pdf: { type: 'boolean', default: false },
		version: { type: 'string', default: '' },
		only: { type: 'string' },
		dir: { type: 'string', default: '.' },
		help: { type: 'boolean', short: 'h', default: false },
	},
});

const command = positionals[0];
if (values.help || !['build', 'dev', 'pack'].includes(command)) {
	console.log(USAGE);
	process.exit(values.help ? 0 : 1);
}

const dir = resolve(values.dir);
// A tag name such as v1.2.3 or secrets/v1.2.3 is fine too.
values.version = values.version.replace(/^(?:.*\/)?v(?=\d)/, '');

/** The site's settings and its manuals, with their generated pages written. */
async function load() {
	const site = await readSite(dir);
	let manuals = site.manuals.map((m) => ({ ...m, version: values.version }));
	if (values.only) {
		manuals = manuals.filter((m) => m.slug === values.only);
		if (!manuals.length) throw new Error(`mustry-docs: no manual "${values.only}"`);
	}
	manuals = await Promise.all(manuals.map(readManual));
	for (const m of manuals) generate(m);
	return { site, manuals };
}

async function prepare() {
	const { site, manuals } = await load();
	return { site, manuals, ...assemble(dir, site, manuals) };
}

/** Drops the cover and print pages from the site and its sitemap. */
function dropPrintPages(dist, kit) {
	for (const name of ['cover', 'print']) rmSync(join(dist, name), { recursive: true, force: true });
	for (const file of readdirSync(dist).filter((f) => /^sitemap-\d+\.xml$/.test(f))) {
		const path = join(dist, file);
		const xml = readFileSync(path, 'utf8').replace(/<url><loc>[^<]*\/(cover|print)\/[^<]*<\/loc><\/url>/g, '');
		writeFileSync(path, xml);
	}
}

try {
	if (command === 'pack') {
		const { site, manuals } = await load();
		const out = join(dir, 'dist-pack');
		mkdirSync(out, { recursive: true });
		for (const m of manuals) {
			const file = join(out, `${m.title.replace(/\s+/g, '-')}-Manual-Pages.tar.gz`);
			pack(m, site.repo, file);
			console.log(`mustry-docs: ${file}`);
		}
	} else if (command === 'build') {
		const { build, data } = await prepare();
		await astroBuild({ root: build });
		if (values.pdf) {
			const { printPdfs } = await import('../lib/pdf.mjs');
			await printPdfs(data.outDir, data, join(dir, 'dist-pdf'));
		}
		dropPrintPages(data.outDir, data);
		const broken = checkLinks(data.outDir, data.base);
		if (broken.length) {
			for (const b of broken) console.error(`  ${b}`);
			throw new Error(`mustry-docs: ${broken.length} broken links`);
		}
	} else {
		const { site, manuals, build } = await prepare();
		await astroDev({ root: build });
		// Copies the pages again after an edit; Astro reloads the browser.
		let timer;
		for (const m of manuals) {
			watch(m.path, { recursive: true }, (_, file) => {
				if (!file || /(^|\/)(\.build|node_modules|dist)(\/|$)/.test(file)) return;
				clearTimeout(timer);
				timer = setTimeout(() => {
					try {
						assemble(dir, site, manuals, { pagesOnly: true });
					} catch (err) {
						console.error(err.message);
					}
				}, 200);
			});
		}
	}
} catch (err) {
	// Our own errors say all there is to say; Astro's need their details.
	console.error(err.message.startsWith('mustry-docs:') ? err.message : err);
	process.exit(1);
}
