import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { PDFDocument, PDFName } from 'pdf-lib';

import { rewriteLinks } from '../lib/assemble.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const CLI = join(HERE, '..', 'bin', 'mustry-docs.mjs');
const FIXTURE = join(HERE, 'fixtures', 'single');

// A scratch folder inside the kit, so the fixtures' pages find the kit's
// node_modules the way a repository's pages find their own.
function scratch() {
	const root = join(HERE, '..', '.build', 'test');
	mkdirSync(root, { recursive: true });
	return mkdtempSync(join(root, 'run-'));
}

function run(cwd, ...args) {
	return execFileSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function git(cwd, ...args) {
	execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.invalid', ...args], { cwd, stdio: 'ignore' });
}

test('root-relative links get the manual prefix, code does not', () => {
	const text = [
		'See [Install](/install/) and [a heading](/guide/b/#x), not [this](https://example.com/a/).',
		'Inline `[x](/y/)` stays.',
		'[ref]: /guide/',
		'<a href="/guide/">html</a>',
		'```md',
		'[in a fence](/fenced/)',
		'```js',
		'[still in the fence](/fenced/)',
		'```',
		`<img src="/shot.png"> and <a href='/guide/'>single</a>`,
	].join('\n');
	assert.equal(
		rewriteLinks(text, '/secrets/'),
		[
			'See [Install](/secrets/install/) and [a heading](/secrets/guide/b/#x), not [this](https://example.com/a/).',
			'Inline `[x](/y/)` stays.',
			'[ref]: /secrets/guide/',
			'<a href="/secrets/guide/">html</a>',
			'```md',
			'[in a fence](/fenced/)',
			'```js',
			'[still in the fence](/fenced/)',
			'```',
			`<img src="/secrets/shot.png"> and <a href='/secrets/guide/'>single</a>`,
		].join('\n'),
	);
	// Frontmatter links, such as a splash page's buttons, get the prefix too.
	assert.equal(
		rewriteLinks('---\ntitle: x\nhero:\n  actions:\n    - text: Go\n      link: /install/\n---\n\nBody', '/secrets/'),
		'---\ntitle: x\nhero:\n  actions:\n    - text: Go\n      link: /secrets/install/\n---\n\nBody',
	);
	assert.equal(rewriteLinks(text, '/'), text);
});

test('a manual builds into a site and a PDF whose links stay inside it', async () => {
	const dir = join(scratch(), 'manual');
	cpSync(FIXTURE, dir, { recursive: true });
	run(dir, 'build', '--pdf', '--version', 'fixture/v1.2.3');

	for (const page of ['index.html', 'install/index.html', 'guide/first/index.html', 'guide/second/index.html']) {
		assert.ok(existsSync(join(dir, 'dist', page)), page);
	}
	assert.ok(!existsSync(join(dir, 'dist', 'print')), 'the print page is not published');
	assert.ok(!existsSync(join(dir, 'dist', 'cover')), 'the cover is not published');
	assert.doesNotMatch(readFileSync(join(dir, 'dist', 'sitemap-0.xml'), 'utf8'), /\/(print|cover)\//);

	const pdf = await PDFDocument.load(readFileSync(join(dir, 'dist-pdf', 'Fixture-Module-User-Manual.pdf')));
	assert.equal(pdf.getTitle(), 'Fixture Module User Manual 1.2.3');
	// Cover, contents, then one page per manual page.
	assert.equal(pdf.getPageCount(), 6);
	assert.ok(pdf.catalog.get(PDFName.of('Outlines')), 'the PDF has bookmarks');
	const uris = [];
	for (const page of pdf.getPages()) {
		for (const ref of page.node.Annots()?.asArray() ?? []) {
			const action = pdf.context.lookup(pdf.context.lookup(ref).get(PDFName.of('A')));
			const uri = action?.get(PDFName.of('URI'));
			if (uri) uris.push(uri.toString());
		}
	}
	assert.deepEqual(uris, [], 'every link of the fixture points inside the PDF');
});

test('a broken link fails the build', () => {
	const dir = join(scratch(), 'manual');
	cpSync(FIXTURE, dir, { recursive: true });
	writeFileSync(join(dir, 'install.md'), `${readFileSync(join(dir, 'install.md'), 'utf8')}\nSee [nothing](/missing/).\n`);
	assert.throws(() => run(dir, 'build'), (err) => /install\/index\.html: href="\/missing\/" \(not found\)/.test(err.stderr));
});

test('packed manuals build into one site with its own look', () => {
	// Two manuals in a repository, each packed the way a release packs it.
	const repo = scratch();
	git(repo, 'init', '-q', '-b', 'main');
	const packs = {};
	for (const [name, version] of [
		['alpha', '1.10.0'],
		['beta', '2.0.0'],
	]) {
		const dir = join(repo, 'modules', name, 'docs', 'manual');
		cpSync(FIXTURE, dir, { recursive: true });
		const config = join(dir, 'manual.config.mjs');
		writeFileSync(
			config,
			readFileSync(config, 'utf8')
				.replace("'Fixture Module'", name === 'beta' ? `'${name} "quoted" module'` : `'${name} module'`)
				.replace("description:", "repo: 'https://github.com/example/modules',\n\teditBranch: 'main',\n\tdescription:"),
		);
		// A page saved with Windows line endings still gets its "Edit page" link.
		writeFileSync(join(dir, 'crlf.md'), '---\r\ntitle: CRLF\r\n---\r\n\r\nText.\r\n');
		// A generated page is not in git, so it has no page to edit there.
		writeFileSync(join(dir, '.gitignore'), 'generated.md\n');
		writeFileSync(join(dir, 'generated.md'), '---\ntitle: Generated\n---\n\nFrom code.\n');
		git(repo, 'add', '.');
		git(repo, 'commit', '-q', '-m', name);
		run(dir, 'pack', '--version', `${name}/v${version}`);
		packs[name] = join(dir, 'dist-pack', name === 'beta' ? 'beta-quoted-module-Manual-Pages.tar.gz' : `${name}-module-Manual-Pages.tar.gz`);
		assert.ok(existsSync(packs[name]), packs[name]);
	}

	// A site elsewhere unpacks them and adds its fonts, files and header.
	const site = join(scratch(), 'site');
	cpSync(join(HERE, 'fixtures', 'site'), site, { recursive: true });
	for (const [name, file] of Object.entries(packs)) {
		mkdirSync(join(site, 'manuals', name), { recursive: true });
		execFileSync('tar', ['-xzf', file, '-C', join(site, 'manuals', name)]);
	}
	writeFileSync(
		join(site, 'site.config.mjs'),
		`export default {
	site: 'https://example.invalid/docs',
	title: 'Docs',
	customCss: ['./look.css'],
	components: { Header: './Header.astro' },
	manuals: [
		{ slug: 'alpha', path: './manuals/alpha' },
		{ slug: 'beta', path: './manuals/beta' },
	],
};\n`,
	);
	run(site, 'build');

	const kit = JSON.parse(readFileSync(join(site, '.build', 'kit.json'), 'utf8'));
	assert.deepEqual(
		kit.manuals.map((m) => [m.slug, m.version]),
		[
			['alpha', '1.10.0'],
			['beta', '2.0.0'],
		],
	);
	const install = readFileSync(join(site, 'dist', 'beta', 'install', 'index.html'), 'utf8');
	assert.match(install, /Site header/, 'the site header replaces Starlight\'s');
	assert.match(install, /href="https:\/\/github\.com\/example\/modules\/edit\/main\/modules\/beta\/docs\/manual\/install\.md"/);
	assert.match(readFileSync(join(site, 'dist', 'beta', 'index.html'), 'utf8'), /href="\/docs\/beta\/install\/"/);
	assert.ok(existsSync(join(site, 'dist', 'robots-site.txt')), 'the site\'s public files are served');
	assert.match(readFileSync(join(site, 'dist', 'beta', 'crlf', 'index.html'), 'utf8'), /\/edit\/main\/modules\/beta\/docs\/manual\/crlf\.md"/);
	assert.doesNotMatch(readFileSync(join(site, 'dist', 'beta', 'generated', 'index.html'), 'utf8'), /\/edit\/main\//);
	const home = readFileSync(join(site, 'dist', 'index.html'), 'utf8');
	assert.match(home, /href="\/docs\/beta\/"/, 'the cards link under the base path');
	assert.match(home, /beta &quot;quoted&quot; module|beta "quoted" module/);
	// The site's styles found their font next to them (small files are inlined).
	assert.match(install, /font-family:Test Font;src:url\(data:font\/woff2;base64,/);
	assert.ok(existsSync(join(site, 'dist', 'index.html')), 'the site has a home page');

	// A site's own index page replaces the cards.
	writeFileSync(join(site, 'index.md'), '---\ntitle: Our docs\n---\n\nWelcome to [alpha](/alpha/).\n');
	run(site, 'build');
	assert.match(readFileSync(join(site, 'dist', 'index.html'), 'utf8'), /Welcome to <a href="\/docs\/alpha\/">alpha<\/a>/);
});
