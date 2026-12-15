// The pages of one manual in the order of its sidebar, for the PDF. A page
// the sidebar does not show is not in the PDF either, nor is a draft, a
// splash page, the 404 page or a page with `pdf: false`.

const byOrder = (a, b) =>
	(a.data.sidebar?.order ?? Number.MAX_SAFE_INTEGER) - (b.data.sidebar?.order ?? Number.MAX_SAFE_INTEGER) ||
	a.id.localeCompare(b.id);

export function ordered(entries, manual) {
	const prefix = manual.slug ? `${manual.slug}/` : '';
	const under = (id, dir) => !dir || id === dir || id.startsWith(`${dir}/`);
	const mine = entries.filter(
		(e) =>
			under(e.id, manual.slug) &&
			!/(^|\/)404$/.test(e.id) &&
			e.data.template !== 'splash' &&
			e.data.pdf !== false &&
			!e.data.draft &&
			!e.data.sidebar?.hidden,
	);
	const byId = new Map(mine.map((e) => [e.id, e]));
	const out = [];
	const seen = new Set();
	const take = (e) => {
		if (e && !seen.has(e.id)) {
			seen.add(e.id);
			out.push(e);
		}
	};
	const id = (slug) => `${prefix}${slug}`.replace(/\/?index$/, '') || 'index';
	const auto = (dir) => mine.filter((e) => under(e.id, dir)).sort(byOrder).forEach(take);
	const walk = (items) => {
		for (const it of items) {
			if (typeof it === 'string') take(byId.get(id(it)));
			else if (it.slug) take(byId.get(id(it.slug)));
			else if (it.link?.startsWith('/') && !it.link.startsWith('//')) take(byId.get(id(it.link.replace(/^\/|\/$/g, '') || 'index')));
			else if (it.items) walk(it.items);
			else if (it.autogenerate) auto(`${prefix}${it.autogenerate.directory}`.replace(/\/$/, ''));
		}
	};
	if (manual.sidebar) walk(manual.sidebar);
	else auto(manual.slug);
	return out;
}
