import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { LEARN_ARTICLES, LEARN_CATEGORIES } from '../../landing/src/learn/articles.js'
import { articleGraph, learnIndexGraph } from '../../landing/src/seo/structuredData.js'
import { buildLlmsTxt, buildSitemap, sitemapEntries } from '../../landing/src/seo/siteFiles.js'

const read = (path) => readFileSync(new URL(`../../landing/${path}`, import.meta.url), 'utf8')
const site = 'https://worthwardapp.com'

describe('Learn SEO layer', () => {
  it('describes every article with the data the layout needs', () => {
    for (const article of LEARN_ARTICLES) {
      expect(LEARN_CATEGORIES.some(({ slug }) => slug === article.category)).toBe(true)
      expect(article.description.length).toBeGreaterThan(80)
      expect(article.description.length).toBeLessThanOrEqual(200)
      expect(article.intro.length).toBeGreaterThan(0)
      expect(article.subtitle.length).toBeGreaterThan(0)
      expect(article.seoTitle.length).toBeGreaterThan(0)
      expect(article.about.length).toBeGreaterThan(0)
      expect(article.sources.length).toBeGreaterThan(0)
      expect(article.simulator.outputs.length).toBeGreaterThan(0)
      for (const { href } of article.sources) expect(href).toMatch(/^https:\/\//)
    }
  })

  it('registers a route for every article', () => {
    const router = read('src/router/index.js')
    for (const { slug } of LEARN_ARTICLES) expect(router).toContain(`path: '/learn/${slug}/'`)
  })

  it('lists home, Learn and every article once in the sitemap, without invented dates', () => {
    const locs = sitemapEntries().map(({ loc }) => loc)
    expect(new Set(locs).size).toBe(locs.length)
    expect(locs).toContain(`${site}/`)
    expect(locs).toContain(`${site}/learn/`)
    for (const { slug } of LEARN_ARTICLES) expect(locs).toContain(`${site}/learn/${slug}/`)
    const xml = buildSitemap()
    expect(xml).toContain('<urlset')
    for (const article of LEARN_ARTICLES) {
      expect(xml.includes('<lastmod>')).toBe(Boolean(article.updated || article.published))
    }
  })

  it('lists every article in llms.txt with canonical links', () => {
    const text = buildLlmsTxt()
    expect(text.startsWith('# Worthward Learn\n\n> ')).toBe(true)
    for (const article of LEARN_ARTICLES) {
      expect(text).toContain(`[${article.title}](${site}/learn/${article.slug}/)`)
    }
  })

  it('builds article structured data from real facts only', () => {
    for (const article of LEARN_ARTICLES) {
      const graph = articleGraph(article)
      const json = JSON.stringify(graph)
      expect(json).not.toMatch(/undefined|null/)
      const node = graph.find(({ '@type': type }) => type === 'Article')
      expect(node.headline).toBe(article.title)
      expect(node.alternativeHeadline).toBe(article.subtitle)
      expect(node.url).toBe(`${site}/learn/${article.slug}/`)
      expect(node.inLanguage).toBe('en')
      expect(node.isAccessibleForFree).toBe(true)
      expect(node.citation).toHaveLength(article.sources.length)
      expect(node.author).toEqual(node.publisher)
      expect('datePublished' in node).toBe(Boolean(article.published))
      expect(graph.map(({ '@type': type }) => type)).toEqual(
        expect.arrayContaining(['Organization', 'WebSite', 'WebApplication', 'BreadcrumbList']),
      )
    }
    const index = learnIndexGraph({ title: 'Worthward Learn', description: 'x' })
    const list = index.find(({ '@type': type }) => type === 'CollectionPage').mainEntity
    expect(list.itemListElement).toHaveLength(LEARN_ARTICLES.length)
  })

  it('keeps robots.txt open to search crawlers and silent about model training', () => {
    const robots = read('public/robots.txt')
    expect(robots).toContain('Sitemap: https://worthwardapp.com/sitemap.xml')
    expect(robots).not.toMatch(/Disallow:\s*\//)
    for (const bot of [
      'OAI-SearchBot',
      'Claude-SearchBot',
      'PerplexityBot',
      'Bingbot',
      'Googlebot',
    ]) {
      expect(robots).toContain(`User-agent: ${bot}`)
    }
    for (const bot of ['GPTBot', 'ClaudeBot', 'Google-Extended']) {
      expect(robots).not.toContain(`User-agent: ${bot}`)
    }
  })
})
