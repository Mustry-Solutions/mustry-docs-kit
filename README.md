# mustry-docs-kit

Builds a documentation site with the Mustry look and a PDF of the same pages, from a folder of
Markdown. The site is [Astro Starlight](https://starlight.astro.build/). Chrome prints the PDF
from the built pages, so the web pages and the PDF say and show the same thing.

Mustry Solutions uses it for the manuals of its Ignition modules. Nothing in it is specific to
Ignition.

The kit has the Mustry colours and logo, not the Mustry fonts: those are licensed to Mustry
Solutions, so a site that may use them brings them in its `customCss` (see below). Without them
the pages and PDFs fall back to the system's sans-serif.

## A manual

A manual is a folder, usually `docs/manual/` in the repository of what it documents:

```
docs/manual/
  manual.config.mjs   title, address, sidebar and the other settings below
  package.json        mustry-docs-kit as a dev dependency, pinned to a tag
  package-lock.json
  index.md            the pages, in folders if you like
  install.md
  guide/first-steps.md
  assets/             images, linked from the pages with relative paths
  public/             files served as they are, such as a link preview image (optional)
```

```js
// manual.config.mjs
export default {
	site: 'https://example.mustrysolutions.com/', // the public address
	title: 'Example',
	description: 'One sentence for search engines and link previews.',
	repo: 'https://github.com/Mustry-Solutions/example', // GitHub link in the header
	editBranch: 'main', // "Edit page" links to this branch (leave out for a private repository)
	sidebar: [{ label: 'Start here', items: ['index', 'install'] }], // leave out to list every page
	generate: './generate.mjs', // a script that writes pages from code before each build (optional)
	customCss: ['./styles.css'], // extra styles (optional); in a site of several manuals they apply to the whole site
	head: [], // extra <head> tags, as Starlight's `head` option (optional)
	pdf: { eyebrow: 'Ignition 8.3+ module', subtitle: 'User Manual' }, // the PDF's cover
};
```

Pages are Markdown or MDX with Starlight's frontmatter. Some rules:

- A link to another page starts at the manual's root: `[Install](/install/)`. The kit adds the
  site's base path and, in a site of several manuals, the manual's folder. That goes for Markdown
  links, `href` and `src` attributes, sidebar `link`s and `link:` in frontmatter. A link to another
  manual of the same site needs its full `https://` address, which the link check does not follow.
- `cover/`, `print/` and `pagefind/` are the kit's own: no manual slug and no top-level page
  folder may use those names.
- Files whose name starts with `_` are not pages. Use them for parts that an MDX page imports.
- `pdf: false` in a page's frontmatter keeps it out of the PDF, such as a changelog. Splash pages
  and the 404 page are never in it. The PDF follows the sidebar's order.
- Starlight's tabs print one after the other, each under its label.

## A site of several manuals

A folder with `site.config.mjs` instead builds one site with each manual under its own path. Each
manual keeps its own folder and `manual.config.mjs`; the `site`, `repo` and `head` of a manual are
not used there.

```js
// docs/site/site.config.mjs
export default {
	site: 'https://example.com/docs/',
	title: 'Example docs',
	customCss: ['./fonts.css'], // styles of the whole site, such as its fonts (optional)
	components: { Header: './Header.astro' }, // Starlight component overrides (optional)
	manuals: [{ slug: 'secrets', path: '../../modules/secrets/docs/manual' }],
};
```

The site gets a home page with a card per manual, unless the folder has its own `index.md` or
`index.mdx`. That page is copied on its own, so it cannot import files next to it. A
`public/` folder next to `site.config.mjs` is served at the site's root; a manual's own `public/`
is served under its path. A manual's `404` page is left out: the site's serves them all.

## A manual built elsewhere

`pack` writes a manual as an archive that any site of several manuals can build without the
repository it came from: its pages, the generated ones included, with their "Edit page" links
filled in, its images, styles and public files, and a `manual.config.mjs` that holds its version.
Unpack it into a folder and list that folder in a `site.config.mjs`. Mustry's releases attach this
archive, and mustrysolutions.com builds its `/docs/` from the latest ones.

## Commands

Run them in the docs folder, after `npm ci`.

- `npx mustry-docs dev` serves the site on localhost and reloads it after a page changes. After a
  change to a config file, a `generate` script or `public/`, start it again.
- `npx mustry-docs build` builds the site into `dist/` and checks every internal link, image and
  anchor. A broken one fails the build. Links outside the site's base path are left alone.
- `--pdf` also prints each manual to `dist-pdf/<title>-User-Manual.pdf`.
- `npx mustry-docs pack` writes each manual to `dist-pack/<title>-Manual-Pages.tar.gz`.
- `--version 1.2.3` puts a version on the PDF's cover and footer, and in the pack. A tag such as
  `v1.2.3` or `secrets/v1.2.3` works too.
- `--only <slug>` builds or packs one manual of a site of several.

The first PDF downloads Chrome for Testing into `~/.cache/mustry-docs-kit`
(`MUSTRY_DOCS_CHROME_CACHE` moves it).

## In GitHub Actions

`.github/workflows/build.yml` is a reusable workflow. It installs the folder's dependencies,
builds and checks the site, and uploads the PDFs as the artifact `docs-pdf` and, with
`pack: true`, the packed pages as `docs-pages`. It holds no secrets and gets a read-only token, so
keep it out of any job that signs or publishes. Pin it by commit, at the same tag as the kit in
your lockfile:

```yaml
jobs:
  manual:
    uses: Mustry-Solutions/mustry-docs-kit/.github/workflows/build.yml@<commit> # v0.1.0
    with:
      directory: docs/manual
      version: ${{ github.ref_type == 'tag' && github.ref_name || '' }}
      pack: true
  release:
    needs: manual
    # ... download docs-pdf and docs-pages and attach them to the release
```

## Versions

Every dependency and the Chrome build are pinned to exact versions. Bump them to releases that
have been public for at least two weeks: Dependabot waits that long. Chrome is pinned in
`lib/pdf.mjs`, to the build the pinned `puppeteer-core` is made for; bump the two together.

A repository uses a release of the kit by its tag:

```json
"devDependencies": { "mustry-docs-kit": "github:Mustry-Solutions/mustry-docs-kit#v0.1.0" }
```

## Working on the kit

`npm test` builds the manuals in `test/fixtures/` into sites, a PDF and packs, and checks them.
