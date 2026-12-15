// Puts an Astro Starlight project together in `<docs folder>/.build/`: the
// kit's scaffold and theme, and a copy of each manual's pages under
// src/content/docs/<slug>/. The copies are what Astro builds; edit the
// manual's own folder, never .build.

import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const KIT = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Files and folders of a manual's folder that are not pages or images. */
const SKIP = new Set(['node_modules', 'dist', 'dist-pdf', 'dist-pack', 'public', 'package.json', 'package-lock.json', 'manual.config.mjs', 'site.config.mjs']);

/** Runs a manual's `generate` script, which writes pages from code into the manual's folder. */
export function generate(manual) {
	if (!manual.generate) return;
	const r = spawnSync(process.execPath, [manual.generate], {
		cwd: manual.path,
		stdio: 'inherit',
		env: { ...process.env, MUSTRY_DOCS_VERSION: manual.version ?? '' },
	});
	if (r.status !== 0) throw new Error(`mustry-docs: ${relative(process.cwd(), manual.generate)} failed`);
}

/**
 * Root-relative links in a manual (`/guide/pens/`) are relative to the manual,
 * so the same pages work in a site of their own and in a site of several
 * manuals. This adds the site's base path and the manual's slug. Code is left
 * as it is.
 */
export function rewriteLinks(text, prefix) {
	if (prefix === '/') return text;
	const fix = (url) => (url.startsWith('/') && !url.startsWith('//') && !url.startsWith(prefix) ? prefix + url.slice(1) : url);
	const prose = (part) =>
		part
			.replace(/(\]\()(\/[^)\s]*)/g, (_, open, url) => open + fix(url))
			.replace(/(\s(?:href|src)=")(\/[^"]*)/g, (_, open, url) => open + fix(url))
			.replace(/(\s(?:href|src)=')(\/[^']*)/g, (_, open, url) => open + fix(url));
	const line = (l) => {
		const def = l.match(/^(\s{0,3}\[[^\]]+\]:\s*)(\/\S*)(.*)$/);
		if (def) return def[1] + fix(def[2]) + def[3];
		return l
			.split(/(`+[^`]*`+)/)
			.map((part, i) => (i % 2 ? part : prose(part)))
			.join('');
	};
	let fence = null;
	// Frontmatter: a `link:` value, such as a splash page's buttons.
	let front = /^\uFEFF?---\r?\n/.test(text) ? 'open' : null;
	return text
		.split('\n')
		.map((l, i) => {
			if (front) {
				if (i > 0 && /^---\s*$/.test(l)) front = null;
				// Frontmatter HTML (a banner, a hero tagline) has links too.
				return prose(l.replace(/^(\s*-?\s*link:\s*['"]?)(\/[^'"\s]*)/, (_, open, url) => open + fix(url))).replace(
					// Inside a double-quoted YAML string the quotes are escaped.
					/(\s(?:href|src)=\\")(\/[^"\\]*)/g,
					(_, open, url) => open + fix(url),
				);
			}
			const open = l.match(/^\s*(```+|~~~+)/);
			if (open) {
				// Only a bare fence of at least the same length closes one; a
				// fence with an info string such as ```js is text inside it.
				if (fence === null) fence = open[1];
				else if (open[1][0] === fence[0] && open[1].length >= fence.length && /^\s*(```+|~~~+)\s*$/.test(l)) fence = null;
				return l;
			}
			return fence === null ? line(l) : l;
		})
		.join('\n');
}

/** Adds `editUrl` to a page's frontmatter, unless the page sets its own. */
function withEditUrl(text, url) {
	const head = text.match(/^\uFEFF?---\r?\n/);
	const end = head ? text.indexOf('\n---', head[0].length - 1) : -1;
	if (end < 0 || /^editUrl:/m.test(text.slice(0, end))) return text;
	return `---\neditUrl: ${JSON.stringify(url)}\n${text.slice(head[0].length)}`;
}

/**
 * Where a page's "Edit page" link goes, by the page's path in the manual's
 * folder: `url` plus that path, for the pages git tracks (a generated page
 * has no page to edit on GitHub). Null when the manual sets no `editBranch`.
 */
function editBase(manual, repo) {
	if (!manual.editBranch || !repo) return null;
	const top = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: manual.path, encoding: 'utf8' }).trim();
	const folder = relative(top, manual.path).split('\\').join('/');
	// -z: unquoted names, so a page such as café.md matches.
	const tracked = new Set(execFileSync('git', ['ls-files', '-z'], { cwd: manual.path, encoding: 'utf8' }).split('\0').filter(Boolean));
	return { url: `${repo}/edit/${manual.editBranch}/${folder ? `${folder}/` : ''}`, tracked };
}

function copyManual(from, to, prefix, edit, rel = '', { own404 = true } = {}) {
	mkdirSync(to, { recursive: true });
	for (const name of readdirSync(from)) {
		if (SKIP.has(name) || name.startsWith('.')) continue;
		// In a site of several manuals the site's 404 page serves them all.
		if (!own404 && !rel && /^404\.mdx?$/.test(name)) continue;
		const src = join(from, name);
		const dst = join(to, name);
		if (statSync(src).isDirectory()) copyManual(src, dst, prefix, edit, `${rel}${name}/`, { own404 });
		else if (['.md', '.mdx'].includes(extname(name))) {
			const text = rewriteLinks(readFileSync(src, 'utf8'), prefix);
			writeFileSync(dst, edit?.tracked.has(`${rel}${name}`) ? withEditUrl(text, `${edit.url}${rel}${name}`) : text);
		} else cpSync(src, dst);
	}
}

/** The Starlight sidebar of the site, with each manual's slugs under its folder. */
function sidebar(site, manuals) {
	const under = (slug, items) =>
		items.map((it) => {
			if (typeof it === 'string') return `${slug}/${it}`.replace(/\/index$/, '');
			if (it.slug) return { ...it, slug: `${slug}/${it.slug}`.replace(/\/index$/, '') };
			if (it.autogenerate) return { ...it, autogenerate: { ...it.autogenerate, directory: `${slug}/${it.autogenerate.directory}` } };
			if (it.link?.startsWith('/') && !it.link.startsWith('//')) return { ...it, link: `/${slug}${it.link}` };
			if (it.items) return { ...it, items: under(slug, it.items) };
			return it;
		});
	if (!site.multi) return manuals[0].sidebar ?? undefined;
	return manuals.map((m) =>
		m.sidebar
			? { label: m.title, collapsed: true, items: under(m.slug, m.sidebar) }
			: { label: m.title, collapsed: true, items: [{ autogenerate: { directory: m.slug } }] },
	);
}

/** The home page of a site of several manuals: a card per manual. */
function home(base, site, manuals) {
	// JSX attribute strings take no escapes, so the values go in as expressions.
	const cards = manuals
		.map((m) => `\t<LinkCard title={${JSON.stringify(m.title)}} description={${JSON.stringify(m.description)}} href={${JSON.stringify(`${base}${m.slug}/`)}} />`)
		.join('\n');
	return `---\ntitle: ${JSON.stringify(site.title)}\ndescription: ${JSON.stringify(site.description)}\ntemplate: splash\npdf: false\n---\n\nimport { CardGrid, LinkCard } from '@astrojs/starlight/components';\n\n<CardGrid>\n${cards}\n</CardGrid>\n`;
}

/** With `pagesOnly`, copies the pages again and leaves the rest, for `dev`. */
export function assemble(dir, site, manuals, { pagesOnly = false } = {}) {
	const build = join(dir, '.build');
	const docs = join(build, 'src', 'content', 'docs');
	if (pagesOnly) rmSync(docs, { recursive: true, force: true });
	else {
		rmSync(build, { recursive: true, force: true });
		cpSync(join(KIT, 'scaffold'), build, { recursive: true });
		cpSync(join(KIT, 'theme'), join(build, 'src', 'theme'), { recursive: true });
		cpSync(join(KIT, 'theme', 'public'), join(build, 'public'), { recursive: true });
		if (site.public) cpSync(site.public, join(build, 'public'), { recursive: true });
	}

	const base = new URL(site.site).pathname.replace(/\/?$/, '/');
	for (const m of manuals) {
		copyManual(m.path, join(docs, m.slug), m.slug ? `${base}${m.slug}/` : base, editBase(m, site.repo), '', { own404: !site.multi });
		// A manual's public files sit under its own path too, where its root-relative links point.
		if (!pagesOnly && existsSync(join(m.path, 'public'))) cpSync(join(m.path, 'public'), join(build, 'public', m.slug), { recursive: true });
	}
	if (site.multi) {
		// The site's own home page, or one with a card per manual.
		const own = ['index.md', 'index.mdx'].find((name) => existsSync(join(dir, name)));
		if (own) writeFileSync(join(docs, own), rewriteLinks(readFileSync(join(dir, own), 'utf8'), base));
		else writeFileSync(join(docs, 'index.mdx'), home(base, site, manuals));
	}

	// Styles stay where they are, so their url()s find their fonts and images.
	const customCss = [...site.css, ...manuals.flatMap((m) => m.customCss)];
	const data = {
		site: site.site,
		base,
		title: site.title,
		description: site.description,
		repo: site.repo,
		head: site.head ?? [],
		customCss,
		components: site.components,
		// The dev server may read the styles and components from their own folders.
		allow: [...new Set([dir, ...[...customCss, ...Object.values(site.components)].map((file) => dirname(file))])],
		outDir: join(dir, 'dist'),
		sidebar: sidebar(site, manuals),
		manuals: manuals.map((m) => ({
			slug: m.slug,
			title: m.title,
			version: m.version ?? '',
			pdf: m.pdf,
			sidebar: m.sidebar,
		})),
	};
	writeFileSync(join(build, 'kit.json'), `${JSON.stringify(data, null, '\t')}\n`);
	// The PDF's cover is no Starlight page, so it takes the site's styles (its fonts) from here.
	writeFileSync(join(build, 'src', 'site-css.mjs'), site.css.map((file) => `import ${JSON.stringify(file)};\n`).join(''));
	return { build, data };
}

/**
 * Writes a manual, with its generated pages, as a folder that builds anywhere
 * without the repository it came from: the pages with their "Edit page" links
 * filled in, its public files and styles, and a manual.config.mjs that holds
 * its version and no `generate` script. Then packs that folder into `file`.
 */
export function pack(manual, repo, file) {
	const out = join(dirname(file), '.pack');
	rmSync(out, { recursive: true, force: true });
	copyManual(manual.path, out, '/', editBase(manual, repo));
	// The pages are generated already; the script would only ride along.
	if (manual.generate) rmSync(join(out, relative(manual.path, manual.generate)), { force: true });
	if (existsSync(join(manual.path, 'public'))) cpSync(join(manual.path, 'public'), join(out, 'public'), { recursive: true });
	const customCss = manual.customCss.map((css) => {
		const rel = relative(manual.path, css).split('\\').join('/');
		if (rel.startsWith('../')) throw new Error(`mustry-docs: ${css}: a manual's customCss must be inside its folder to be packed`);
		cpSync(css, join(out, rel));
		return `./${rel}`;
	});
	const config = {
		title: manual.title,
		description: manual.description,
		version: manual.version,
		sidebar: manual.sidebar ?? undefined,
		customCss,
		pdf: manual.pdf,
	};
	writeFileSync(join(out, 'manual.config.mjs'), `// Written by mustry-docs pack.\nexport default ${JSON.stringify(config, null, '\t')};\n`);
	rmSync(file, { force: true });
	execFileSync('tar', ['-czf', file, '-C', out, '.']);
	rmSync(out, { recursive: true, force: true });
}
