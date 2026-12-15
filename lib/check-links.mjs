// Checks a built site: every internal link, image and anchor of every page
// resolves to a file of the build. External links are counted, not fetched,
// and so are links to the rest of the host outside the site's base path, such
// as a website header's links next to docs served under /docs/.

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

function htmlFiles(dir) {
	return readdirSync(dir).flatMap((name) => {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) return htmlFiles(path);
		return name.endsWith('.html') ? [path] : [];
	});
}

/** Returns the broken links, as "page: attribute (reason)" lines. */
export function checkLinks(dist, base) {
	const fileOf = (pathname) => {
		if (!pathname.startsWith(base)) return null;
		const path = join(dist, decodeURIComponent(pathname.slice(base.length)));
		if (existsSync(path) && statSync(path).isFile()) return path;
		if (existsSync(join(path, 'index.html'))) return join(path, 'index.html');
		return null;
	};
	const ids = new Map();
	const idsOf = (file) => {
		if (!ids.has(file)) ids.set(file, new Set([...readFileSync(file, 'utf8').matchAll(/\sid="([^"]+)"/g)].map((m) => m[1])));
		return ids.get(file);
	};

	const pages = htmlFiles(dist);
	const problems = [];
	let checked = 0;
	let external = 0;
	for (const page of pages) {
		const html = readFileSync(page, 'utf8');
		const pageUrl = new URL(`https://site.invalid${base}${page.slice(dist.length + 1).replace(/index\.html$/, '')}`);
		for (const [, attr, raw] of html.matchAll(/\s(href|src)="([^"]*)"/g)) {
			const value = raw.replace(/&amp;/g, '&');
			if (!value || /^(data|mailto|javascript|tel):/.test(value)) continue;
			const url = new URL(value, pageUrl);
			if (url.host !== 'site.invalid' || !url.pathname.startsWith(base)) {
				external++;
				continue;
			}
			checked++;
			const file = url.pathname === pageUrl.pathname ? page : fileOf(url.pathname);
			const where = `${page.slice(dist.length + 1)}: ${attr}="${raw}"`;
			if (!file) problems.push(`${where} (not found)`);
			else if (url.hash && file.endsWith('.html') && !idsOf(file).has(decodeURIComponent(url.hash.slice(1)))) {
				problems.push(`${where} (no anchor ${url.hash})`);
			}
		}
	}
	console.log(`mustry-docs: ${pages.length} pages, ${checked} internal links and images checked, ${external} external links not fetched`);
	return problems;
}
