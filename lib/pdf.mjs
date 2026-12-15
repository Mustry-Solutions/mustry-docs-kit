// Prints each manual of a built site to a PDF with a pinned Chrome: the cover
// page, then the page of all pages with a running footer, merged into one
// file with a bookmark per page and heading.

import { mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { Browser, install } from '@puppeteer/browsers';
import { PDFDocument } from 'pdf-lib';
import puppeteer from 'puppeteer-core';

import { serve } from './serve.mjs';

// The Chrome for Testing build that puppeteer-core 25.19.0 is made for. Bump
// both together, to releases that have been public for a couple of weeks.
const CHROME = '158.0.8127.88';

async function chrome() {
	const cacheDir = process.env.MUSTRY_DOCS_CHROME_CACHE ?? join(homedir(), '.cache', 'mustry-docs-kit');
	const installed = await install({ browser: Browser.CHROME, buildId: CHROME, cacheDir });
	return installed.executablePath;
}

const escape = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function footer(manual) {
	const label = [manual.title, manual.pdf.subtitle, manual.version && `v${manual.version}`].filter(Boolean).map(escape).join('&nbsp;&nbsp;|&nbsp;&nbsp;');
	return `<div style="width:100%;text-align:center;font-family:Helvetica,Arial,sans-serif;font-size:7.5pt;color:#8b93a7">${label}&nbsp;&nbsp;|&nbsp;&nbsp;<span class="pageNumber"></span> / <span class="totalPages"></span></div>`;
}

/**
 * Gets the page of all pages ready for paper: links to a page or heading in
 * the PDF jump inside the PDF, links to other pages of the site get the
 * site's public address, and every image is loaded.
 */
async function prepare(page, site) {
	await page.evaluate(async (siteUrl) => {
		const sections = [...document.querySelectorAll('.mdk-page')];
		const byPath = new Map(sections.map((s) => [s.dataset.url, s.id]));
		for (const s of sections) {
			for (const el of s.querySelectorAll('[id]')) el.id = `${s.id}--${el.id}`;
		}
		for (const a of document.querySelectorAll('.mdk-print a[href]')) {
			const raw = a.getAttribute('href');
			if (raw.startsWith('#')) {
				const section = a.closest('.mdk-page');
				if (section && raw.length > 1) a.setAttribute('href', `#${section.id}--${decodeURIComponent(raw.slice(1))}`);
				continue;
			}
			const url = new URL(raw, location.href);
			if (url.origin !== location.origin) continue;
			const target = byPath.get(url.pathname);
			if (target) a.setAttribute('href', url.hash ? `#${target}--${decodeURIComponent(url.hash.slice(1))}` : `#${target}`);
			else a.setAttribute('href', new URL(url.pathname.slice(1) + url.search + url.hash, new URL('/', siteUrl)).href);
		}
		// Paper cannot switch tabs: every tab is printed, each under its label.
		for (const tabs of document.querySelectorAll('.mdk-print starlight-tabs')) {
			const labels = [...tabs.querySelectorAll('[role="tab"]')].map((t) => t.textContent.trim());
			tabs.querySelectorAll('[role="tabpanel"]').forEach((panel, i) => {
				const label = document.createElement('p');
				label.className = 'mdk-tab-label';
				label.textContent = labels[i] ?? '';
				panel.before(label);
			});
		}
		for (const img of document.images) img.loading = 'eager';
		const loaded = (img) =>
			new Promise((done) => {
				img.addEventListener('load', done, { once: true });
				img.addEventListener('error', done, { once: true });
			});
		await Promise.all([...document.images].map((img) => (img.complete ? null : loaded(img))));
		await document.fonts.ready;
	}, site);
}

async function printManual(browser, origin, base, site, manual) {
	const path = manual.slug ? `${manual.slug}/` : '';
	const page = await browser.newPage();
	try {
		await page.goto(`${origin}${base}cover/${path}`, { waitUntil: 'networkidle0' });
		await page.evaluate(() => document.fonts.ready);
		const cover = await page.pdf({ format: 'A4', printBackground: true, pageRanges: '1', margin: { top: 0, right: 0, bottom: 0, left: 0 } });

		await page.goto(`${origin}${base}print/${path}`, { waitUntil: 'networkidle0', timeout: 120_000 });
		await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }]);
		await prepare(page, site);
		const body = await page.pdf({
			format: 'A4',
			printBackground: true,
			margin: { top: '15mm', right: '16mm', bottom: '17mm', left: '16mm' },
			displayHeaderFooter: true,
			headerTemplate: '<span></span>',
			footerTemplate: footer(manual),
			outline: true,
			tagged: true,
			timeout: 180_000,
		});

		const doc = await PDFDocument.load(body);
		const [first] = await doc.copyPages(await PDFDocument.load(cover), [0]);
		doc.insertPage(0, first);
		const title = `${manual.title} ${manual.pdf.subtitle}`;
		doc.setTitle(manual.version ? `${title} ${manual.version}` : title, { showInWindowTitleBar: true });
		doc.setAuthor('Mustry Solutions');
		doc.setCreator('mustry-docs-kit');
		doc.setProducer('mustry-docs-kit');
		return doc.save();
	} finally {
		await page.close();
	}
}

/** Prints every manual of the site in `dist` into `outDir`, as `<pdf.file>.pdf`. Returns the files. */
export async function printPdfs(dist, kit, outDir) {
	const executablePath = await chrome();
	const server = await serve(dist, kit.base);
	const browser = await puppeteer.launch({ executablePath, args: ['--no-sandbox', '--font-render-hinting=none'] });
	mkdirSync(outDir, { recursive: true });
	const files = [];
	try {
		for (const manual of kit.manuals) {
			let bytes;
			try {
				bytes = await printManual(browser, server.origin, kit.base, kit.site, manual);
			} catch (err) {
				// Chrome now and then never answers a print; a second try has always worked.
				console.warn(`mustry-docs: printing ${manual.title} failed (${err.message}); trying once more`);
				bytes = await printManual(browser, server.origin, kit.base, kit.site, manual);
			}
			const file = join(outDir, `${manual.pdf.file}.pdf`);
			writeFileSync(file, bytes);
			files.push(file);
			console.log(`mustry-docs: ${file}`);
		}
	} finally {
		await browser.close();
		server.close();
	}
	return files;
}
