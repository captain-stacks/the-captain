# thecaptain.dev

Personal web page written in HTML and CSS

## Publishing content

Use the consolidated publisher to rebuild the site from Markdown and refresh the blog index + Atom feed:

```
npm run publish
```

The script, `publish.mjs`, replaces the old `generate-*` utilities and runs these steps:

- Convert root-level Markdown pages into `public/*.html`
- Sync `markdown/blog` into `public/blog`, copying assets along the way
- Rebuild `public/blog.html` (served at `/blog`)
- Refresh `public/blog/feed.xml` (served at `/blog/feed.xml`)

Command-line flags let you run subsets when needed, for example:

```
node publish.mjs --blog-only    # blog posts + index + feed
node publish.mjs --pages        # just the static pages
node publish.mjs --skip=feed    # everything except the feed
```

blog.thecaptain.dev is kept only as a redirect (see `next.config.js`) to old
Bear Blog permalinks and feed subscriptions; the blog itself now lives at
`/blog` on the main domain.
