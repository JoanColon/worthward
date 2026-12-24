/**
 * Generated at build time from the article registry, so a published article is listed in
 * sitemap.xml and llms.txt without maintaining a second list.
 */
import { SITE as BRAND } from '../config/site.js'
import { articlePath, publishedCategories } from '../learn/articles.js'

const site = BRAND.websiteUrl

/** Indexable pages that are not articles. How-to and Pricing stay out while they hold starter text. */
const STATIC_PAGES = ['/', '/learn/', '/privacy/', '/terms/']

const escapeXml = (value) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export function sitemapEntries() {
  const articles = publishedCategories().flatMap((category) => category.articles)
  return [
    ...STATIC_PAGES.map((path) => ({ loc: `${site}${path}` })),
    // `lastmod` only exists when an article declares a real revision date.
    ...articles.map((article) => ({
      loc: `${site}${articlePath(article)}`,
      lastmod: article.updated || article.published,
    })),
  ]
}

export function buildSitemap() {
  const urls = sitemapEntries()
    .map(
      ({ loc, lastmod }) =>
        `  <url>\n    <loc>${escapeXml(loc)}</loc>${lastmod ? `\n    <lastmod>${lastmod}</lastmod>` : ''}\n  </url>`,
    )
    .join('\n')
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`
}

/** Experimental discovery aid (llms.txt), not a ranking signal. */
export function buildLlmsTxt() {
  const sections = publishedCategories().map(
    (category) =>
      `## ${category.title}\n\n${category.articles
        .map(
          (article) =>
            `- [${article.title}](${site}${articlePath(article)}): ${article.subtitle} ${article.description} Includes the ${article.simulator.name.toLowerCase()}.`,
        )
        .join('\n')}`,
  )
  return `# ${BRAND.learnName}

> ${BRAND.learnDescription} Published by ${BRAND.name}. ${BRAND.tagline}

Guides explain a concept in plain language, show numbered examples and end with an interactive simulator. Examples use hypothetical amounts and constant assumptions; they are educational, not financial advice or forecasts. Each article lists its sources.

${sections.join('\n\n')}

## About

- [Editorial approach and disclaimer](${site}/learn/#editorial-approach): how the guides are written and what the models assume.
- [All topics](${site}/learn/): the full index of Learn guides.

## Optional

- [${BRAND.name}](${site}/): ${BRAND.tagline}
`
}
