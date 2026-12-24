<template>
  <div class="landing">
    <SiteHeader section="learn" />
    <main class="wrap learn-index">
      <div class="learn-hero">
        <p class="eyebrow">WORTHWARD LEARN</p>
        <h1>Understand money.<br />Shape your future.</h1>
        <p class="learn-intro">
          Financial literacy is the foundation of better financial decisions and long-term
          independence.
        </p>
      </div>
      <h2>Explore topics</h2>
      <div class="learn-topics">
        <details v-for="category in categories" :id="category.slug" :key="category.slug">
          <summary>
            <span class="learn-topic-icon" :class="`learn-topic-icon--${category.tone}`">
              <q-icon :name="category.icon" aria-hidden="true" />
            </span>
            <span class="learn-topic-text">
              <strong>{{ category.title }}</strong>
              <span>{{ category.description }}</span>
            </span>
            <i aria-hidden="true"></i>
          </summary>
          <ul>
            <li v-for="article in category.articles" :key="article.slug">
              <a :href="articlePath(article)">
                <span
                  ><strong>{{ article.title }}</strong
                  ><small>{{ article.subtitle }}</small></span
                >
                <span aria-hidden="true">→</span>
              </a>
            </li>
          </ul>
        </details>
      </div>
      <section id="editorial-approach" class="learn-about">
        <h2>About Worthward Learn</h2>
        <p>
          {{ BRAND.learnName }} is a free educational resource from {{ BRAND.name }}, a personal
          financial planning platform. It has no advertising, no affiliate links and no sign-up.
        </p>
        <p>
          Each guide starts from a question, explains the terms in plain language and checks its
          numbers against the same financial models that power the interactive simulators. Examples
          use hypothetical amounts and constant assumptions, and say so. Where possible, guides cite
          official or institutional sources.
        </p>
        <p>
          The content is educational. It is not personalised financial, tax or legal advice, and the
          models simplify reality: results are illustrations, not forecasts. Operator and contact
          details are in the <a class="learn-link" href="/terms/">Terms</a>.
        </p>
      </section>
    </main>
    <SiteFooter />
  </div>
</template>

<script setup>
import SiteHeader from '../../components/SiteHeader.vue'
import SiteFooter from '../../components/SiteFooter.vue'
import { articlePath, publishedCategories } from '../../learn/articles.js'
import { usePageHead } from '../../learn/pageHead.js'
import { BRAND } from '../../config/brand.js'
import { learnIndexGraph } from '../../seo/structuredData.js'

const categories = publishedCategories()

const title = `${BRAND.learnName} — Interactive financial education`
const description =
  'Free, ad-free guides to personal finance with interactive simulators: inflation, mortgages, stocks and bonds, explained with numbers you can change.'

usePageHead({
  title,
  description,
  url: `${BRAND.websiteUrl}/learn/`,
  graph: learnIndexGraph({ title: BRAND.learnName, description }),
})
</script>
