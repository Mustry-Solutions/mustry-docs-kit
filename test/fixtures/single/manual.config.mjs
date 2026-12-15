export default {
	site: 'https://example.invalid/',
	title: 'Fixture Module',
	description: 'A manual for the kit tests.',
	sidebar: [
		{ label: 'Start', items: ['index', 'install'] },
		{ label: 'Guide', items: [{ autogenerate: { directory: 'guide' } }] },
	],
	pdf: { eyebrow: 'Ignition 8.3+ module' },
};
