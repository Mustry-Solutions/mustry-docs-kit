// Written by mustry-docs-kit.
import { defineCollection, z } from 'astro:content';
import { docsLoader, i18nLoader } from '@astrojs/starlight/loaders';
import { docsSchema, i18nSchema } from '@astrojs/starlight/schema';

export const collections = {
	docs: defineCollection({
		loader: docsLoader(),
		// `pdf: false` keeps a page out of the PDF, such as a changelog.
		schema: docsSchema({ extend: z.object({ pdf: z.boolean().optional() }) }),
	}),
	i18n: defineCollection({ loader: i18nLoader(), schema: i18nSchema() }),
};
