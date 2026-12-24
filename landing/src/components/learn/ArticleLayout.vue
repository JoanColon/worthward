<template>
  <div class="landing">
    <SiteHeader section="learn" />
    <main>
      <article>
        <div class="wrap learn-hero">
          <nav class="learn-breadcrumb" aria-label="Breadcrumb">
            <a href="/learn/">Learn</a> <span aria-hidden="true">/</span>
            <a :href="`/learn/#${category.slug}`">{{ category.title }}</a>
          </nav>
          <h1>{{ article.title }}</h1>
          <p class="learn-subtitle">{{ article.subtitle }}</p>
          <p v-for="paragraph in article.intro" :key="paragraph" class="learn-intro">
            {{ paragraph }}
          </p>
          <p class="learn-byline">
            By {{ BRAND.name }} · Educational content, not financial advice
            <template v-if="article.updated || article.published">
              · {{ article.updated ? 'Updated' : 'Published' }}
              <time :datetime="article.updated || article.published">{{
                article.updated || article.published
              }}</time>
            </template>
          </p>
          <a class="learn-link" href="#simulator"
            >Jump to the {{ article.simulator.name.toLowerCase() }} ↓</a
          >
        </div>
        <div class="wrap learn-shell">
          <div class="learn-body">
            <slot />
          </div>
          <nav class="learn-toc" aria-label="In this guide">
            <strong>In this guide</strong>
            <a v-for="item in toc" :key="item.id" :href="`#${item.id}`">{{ item.label }}</a>
          </nav>
        </div>
        <div class="wrap learn-after">
          <slot name="model" />
          <section class="learn-sources">
            <h2>Sources</h2>
            <ul>
              <li v-for="source in article.sources" :key="source.href">
                <a
                  class="learn-link"
                  :href="source.href"
                  target="_blank"
                  rel="noopener noreferrer"
                  >{{ source.label }}</a
                >
                <template v-if="source.note"> ({{ source.note }})</template>
              </li>
            </ul>
            <p class="learn-note">
              Examples use hypothetical amounts and constant assumptions; they are not forecasts.
              <a class="learn-link" href="/learn/#editorial-approach">How Worthward Learn works</a>.
            </p>
          </section>
          <section v-if="related.length" class="learn-sources">
            <h2>Continue learning</h2>
            <ul>
              <li v-for="item in related" :key="item.slug">
                <a class="learn-related" :href="articlePath(item)">
                  <strong>{{ item.title }}</strong
                  ><span>{{ item.subtitle }}</span>
                </a>
              </li>
            </ul>
          </section>
          <a class="learn-link" href="/learn/">← All Learn topics</a>
        </div>
      </article>
    </main>
    <SiteFooter />
  </div>
</template>

<script setup>
import SiteHeader from '../SiteHeader.vue'
import SiteFooter from '../SiteFooter.vue'
import { LEARN_ARTICLES, LEARN_CATEGORIES, articlePath } from '../../learn/articles.js'
import { usePageHead } from '../../learn/pageHead.js'
import { articleGraph, articleUrl } from '../../seo/structuredData.js'
import { BRAND } from '../../config/brand.js'

const props = defineProps({
  article: { type: Object, required: true },
  toc: { type: Array, required: true },
})

const category = LEARN_CATEGORIES.find(({ slug }) => slug === props.article.category)
const related = LEARN_ARTICLES.filter(
  (item) => item.category === props.article.category && item.slug !== props.article.slug,
)

usePageHead({
  title: `${props.article.seoTitle} | ${BRAND.learnName}`,
  description: props.article.description,
  url: articleUrl(props.article),
  type: 'article',
  graph: articleGraph(props.article),
  published: props.article.published,
  updated: props.article.updated,
})
</script>
