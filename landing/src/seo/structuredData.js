/**
 * Central JSON-LD for the public site. Only verifiable facts: the publisher is Worthward itself,
 * and dates appear only when an article declares them. No authors, reviewers or ratings.
 */
import { BRAND } from '../config/brand.js'
import { LEARN_CATEGORIES, articlePath, publishedCategories } from '../learn/articles.js'

const site = BRAND.websiteUrl
export const SOCIAL_IMAGE = `${site}/images/app/worthward-feature-final-v2.png`
const ORGANIZATION_ID = `${site}/#organization`
const WEBSITE_ID = `${site}/#website`
const LEARN_URL = `${site}/learn/`

export const articleUrl = (article) => `${site}${articlePath(article)}`

export function organizationNode() {
  return {
    '@type': 'Organization',
    '@id': ORGANIZATION_ID,
    name: BRAND.name,
    url: `${site}/`,
    description: BRAND.tagline,
    logo: { '@type': 'ImageObject', url: `${site}/brand/icon.webp` },
  }
}

export function websiteNode() {
  return {
    '@type': 'WebSite',
    '@id': WEBSITE_ID,
    name: BRAND.name,
    url: `${site}/`,
    inLanguage: 'en',
    publisher: { '@id': ORGANIZATION_ID },
  }
}

const crumbs = (items) => ({
  '@type': 'BreadcrumbList',
  itemListElement: items.map(([name, item], index) => ({
    '@type': 'ListItem',
    position: index + 1,
    name,
    item,
  })),
})

/** Optional properties are left out, never filled with placeholders. */
const withDefined = (node) =>
  Object.fromEntries(Object.entries(node).filter(([, value]) => value !== undefined))

export function learnIndexGraph({ title, description }) {
  return [
    organizationNode(),
    websiteNode(),
    {
      '@type': 'CollectionPage',
      '@id': `${LEARN_URL}#collection`,
      name: title,
      description,
      url: LEARN_URL,
      inLanguage: 'en',
      isAccessibleForFree: true,
      isPartOf: { '@id': WEBSITE_ID },
      publisher: { '@id': ORGANIZATION_ID },
      mainEntity: {
        '@type': 'ItemList',
        itemListElement: publishedCategories()
          .flatMap((category) => category.articles)
          .map((article, index) => ({
            '@type': 'ListItem',
            position: index + 1,
            name: article.title,
            url: articleUrl(article),
          })),
      },
    },
    crumbs([['Learn', LEARN_URL]]),
  ]
}

export function articleGraph(article) {
  const url = articleUrl(article)
  const category = LEARN_CATEGORIES.find(({ slug }) => slug === article.category)
  return [
    organizationNode(),
    websiteNode(),
    withDefined({
      '@type': 'Article',
      '@id': `${url}#article`,
      headline: article.title,
      alternativeHeadline: article.subtitle,
      description: article.description,
      url,
      mainEntityOfPage: { '@type': 'WebPage', '@id': url },
      inLanguage: 'en',
      isAccessibleForFree: true,
      image: SOCIAL_IMAGE,
      author: { '@id': ORGANIZATION_ID },
      publisher: { '@id': ORGANIZATION_ID },
      isPartOf: { '@id': `${LEARN_URL}#collection` },
      about: article.about.map((name) => ({ '@type': 'Thing', name })),
      citation: article.sources.map(({ label, href }) => ({
        '@type': 'CreativeWork',
        name: label,
        url: href,
      })),
      datePublished: article.published,
      dateModified: article.updated || article.published,
    }),
    {
      '@type': 'WebApplication',
      '@id': `${url}#simulator`,
      name: article.simulator.name,
      description: article.simulator.purpose,
      url: `${url}#simulator`,
      applicationCategory: 'FinanceApplication',
      operatingSystem: 'Any',
      browserRequirements: 'Requires JavaScript',
      inLanguage: 'en',
      isAccessibleForFree: true,
      publisher: { '@id': ORGANIZATION_ID },
    },
    crumbs([
      ['Learn', LEARN_URL],
      [category.title, `${LEARN_URL}#${category.slug}`],
      [article.title, url],
    ]),
  ]
}
