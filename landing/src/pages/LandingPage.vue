<template>
  <div class="landing">
    <SiteHeader />

    <main id="top">
      <section class="hero">
        <div class="wrap hero-grid">
          <div class="hero-copy">
            <p class="eyebrow">YOUR FINANCIAL LIFE, IN ONE PLACE</p>
            <h1>See where you stand.<br /><span>Shape what comes next.</span></h1>
            <p class="lead">
              Worthward brings your net worth, cost of life, plan and progress together — so every
              financial decision has context.
            </p>
            <div class="actions">
              <a class="button primary" :href="registerUrl"
                >Get started free <q-icon name="arrow_forward" /></a
              ><a class="button secondary" href="#product">Explore the product</a>
            </div>
            <div class="trust">
              <span><q-icon name="check_circle" /> No card required</span
              ><span><q-icon name="devices" /> Web and Android</span>
            </div>
          </div>
          <div class="hero-product" aria-label="Worthward on desktop and mobile">
            <div class="app-window desktop-shot">
              <div class="window-bar"><i></i><i></i><i></i><span>Financial overview</span></div>
              <img src="/images/app/dashboard-desktop.png" alt="Worthward financial dashboard" />
            </div>
            <div class="app-window mobile-shot">
              <img src="/images/app/dashboard-mobile.png" alt="Worthward dashboard on mobile" />
            </div>
          </div>
        </div>
      </section>

      <section id="product" class="section wrap">
        <div class="section-heading centered">
          <p class="eyebrow">CLARITY BEFORE COMPLEXITY</p>
          <h2>One workspace for your whole financial picture.</h2>
          <p>
            Understand today, plan ahead and see whether your choices are moving you in the right
            direction.
          </p>
        </div>
        <div class="stories">
          <article class="story">
            <div class="story-copy">
              <span class="number">01</span>
              <p class="eyebrow">UNDERSTAND TODAY</p>
              <h3>Know what you own, what you owe and what life costs.</h3>
              <p>
                Bring assets, liabilities, income and expenses into one calm, connected view. Start
                with estimates and refine the picture as you go.
              </p>
              <FeatureList
                :items="[
                  'Net worth and financial position',
                  'Cost of Life and savings capacity',
                  'Personal or shared finances',
                ]"
              />
            </div>
            <div class="visual assets-visual">
              <img src="/images/app/assets-mobile.png" alt="Asset overview in Worthward" />
              <div class="note">
                <small>Complete financial position</small
                ><strong>Assets · Liabilities · Cash flow</strong>
              </div>
            </div>
          </article>
          <article class="story reverse">
            <div class="story-copy">
              <span class="number">02</span>
              <p class="eyebrow">PLAN WHAT'S NEXT</p>
              <h3>Turn your current position into a strategy for the future.</h3>
              <p>
                Compare your current path with a deliberate strategy. See how saving, investing and
                paying down debt can change your long-term outcome.
              </p>
              <FeatureList
                :items="[
                  'Long-term net worth projections',
                  'Milestones with estimated dates',
                  'Advanced scenario modelling',
                ]"
              />
            </div>
            <div class="visual projection-visual">
              <img
                src="/images/app/net-worth-projection.png"
                alt="Net worth projection in Worthward"
              />
            </div>
          </article>
          <article class="story">
            <div class="story-copy">
              <span class="number">03</span>
              <p class="eyebrow">LEARN FROM REAL LIFE</p>
              <h3>Track progress without turning life into bookkeeping.</h3>
              <p>
                Record what matters, compare it with your plan and preserve a financial history that
                helps you make better decisions month after month.
              </p>
              <FeatureList
                :items="[
                  'Focused expense tracking',
                  'Planned versus recorded spending',
                  'A clear history of financial progress',
                ]"
              />
            </div>
            <div class="visual tracker-visual">
              <img src="/images/app/expense-tracker.png" alt="Expense Tracker in Worthward" />
            </div>
          </article>
        </div>
      </section>

      <section id="key-features" class="section key-features">
        <div class="wrap">
          <div class="section-heading centered">
            <p class="eyebrow">KEY FEATURES</p>
            <h2>Purpose-built tools for the decisions that matter.</h2>
            <p>
              Keep your financial model connected, understand the cost of debt and explore the range
              of possible outcomes ahead.
            </p>
          </div>
          <div
            class="key-features-carousel"
            role="region"
            aria-roledescription="carousel"
            aria-label="Key features"
            tabindex="0"
            @keydown.left.prevent="showPreviousFeature"
            @keydown.right.prevent="showNextFeature"
            @touchstart.passive="startFeatureSwipe"
            @touchend.passive="endFeatureSwipe"
          >
            <div class="carousel-toolbar">
              <p aria-live="polite">
                <span>{{ String(activeFeatureIndex + 1).padStart(2, '0') }}</span>
                / {{ String(keyFeatures.length).padStart(2, '0') }}
              </p>
              <div class="carousel-arrows">
                <q-btn
                  flat
                  round
                  icon="arrow_back"
                  aria-label="Previous feature"
                  @click="showPreviousFeature"
                />
                <q-btn
                  flat
                  round
                  icon="arrow_forward"
                  aria-label="Next feature"
                  @click="showNextFeature"
                />
              </div>
            </div>
            <Transition :name="featureTransition" mode="out-in">
              <article
                :key="activeFeature.title"
                class="story key-feature-slide"
                role="group"
                aria-roledescription="slide"
                :aria-label="`${activeFeatureIndex + 1} of ${keyFeatures.length}: ${activeFeature.title}`"
              >
                <div class="story-copy">
                  <span class="key-feature-icon"><q-icon :name="activeFeature.icon" /></span>
                  <h3>{{ activeFeature.title }}</h3>
                  <p>{{ activeFeature.description }}</p>
                  <FeatureList :items="activeFeature.highlights" />
                </div>
                <div class="visual">
                  <img :src="activeFeature.image" :alt="activeFeature.alt" />
                </div>
              </article>
            </Transition>
            <div class="carousel-dots" aria-label="Choose a key feature">
              <button
                v-for="(feature, index) in keyFeatures"
                :key="feature.title"
                type="button"
                :class="{ active: index === activeFeatureIndex }"
                :aria-label="`Show ${feature.title}`"
                :aria-current="index === activeFeatureIndex ? 'true' : undefined"
                @click="showFeature(index)"
              ></button>
            </div>
          </div>
        </div>
      </section>

      <section id="pricing" class="section wrap pricing">
        <div class="section-heading centered">
          <p class="eyebrow">SIMPLE PRICING</p>
          <h2>Start with clarity. Grow into your plan.</h2>
          <p>Build your financial picture for free and add advanced planning when you need it.</p>
        </div>
        <div class="price-grid">
          <PriceCard
            name="Free"
            intro="Build and follow your core financial picture."
            price="$0"
            suffix="forever"
            price-note="No subscription needed."
            :items="freeFeatures"
            :href="registerUrl"
            action="Get started free"
          /><PriceCard
            featured
            name="Pro"
            intro="Advanced planning, connected models and a clearer view of your financial future."
            :banner="{ label: 'EARLY ACCESS', note: 'Launch price' }"
            :price="`$${PRO_MONTHLY_PRICE}`"
            suffix="/ month"
            :billing="{ current: `$${PRO_ANNUAL_PRICE}`, future: `$${PRO_FUTURE_PRICE}` }"
            :lock="{
              title: 'Lock in your early access price.',
              text: 'Keep this annual rate for as long as your subscription stays active.',
            }"
            auxiliary="Try Pro free for 1 month before making a purchase. Local pricing in Google Play."
            :items="proFeatures"
            :href="registerUrl"
            action="Start your free month"
          />
        </div>
      </section>

      <section class="closing">
        <div class="wrap closing-card">
          <div>
            <p class="eyebrow inverse">YOUR NEXT STEP</p>
            <h2>Make your financial future visible.</h2>
            <p>Start with what you know today. Worthward will help you see the way forward.</p>
          </div>
          <a class="button light" :href="registerUrl"
            >Get started free <q-icon name="arrow_forward"
          /></a>
        </div>
      </section>
    </main>

    <SiteFooter />
  </div>
</template>

<script setup>
import { computed, defineComponent, h, ref } from 'vue'
import { useHead } from '@unhead/vue'
import { organizationNode, websiteNode } from '../seo/structuredData.js'
import { QIcon } from 'quasar'
import SiteHeader from '../components/SiteHeader.vue'
import SiteFooter from '../components/SiteFooter.vue'
import { BRAND, registerUrl } from '../config/brand.js'

const FeatureList = defineComponent({
  props: { items: Array },
  setup: (props) => () =>
    h(
      'ul',
      { class: 'feature-list' },
      props.items.map((item) => h('li', [h(QIcon, { name: 'check' }), item])),
    ),
})

// Annual Pro prices in USD: the launch price (kept for early subscribers) and the planned one.
// The headline figure is the launch price divided by 12.
const PRO_ANNUAL_PRICE = '36.99'
const PRO_FUTURE_PRICE = '49.99'
const PRO_MONTHLY_PRICE = (Number(PRO_ANNUAL_PRICE) / 12).toFixed(2)

const PriceCard = defineComponent({
  props: {
    name: String,
    intro: String,
    price: String,
    suffix: String,
    banner: Object,
    billing: Object,
    lock: Object,
    priceNote: String,
    items: Array,
    href: String,
    action: String,
    auxiliary: String,
    featured: Boolean,
  },
  setup: (props) => () =>
    h('article', { class: ['price-card', { featured: props.featured }] }, [
      props.banner
        ? h('div', { class: 'price-banner' }, [
            h('span', props.banner.label),
            props.banner.note ? h('span', props.banner.note) : null,
          ])
        : null,
      h('h3', props.name),
      h('p', props.intro),
      h('strong', [props.price, h('small', props.suffix)]),
      h('div', { class: 'price-extra' }, [
        props.priceNote ? h('p', { class: 'price-note' }, props.priceNote) : null,
        props.billing
          ? h('p', { class: 'price-billing' }, [
              'Billed annually: ',
              h('b', props.billing.current),
              h('span', ` · will be ${props.billing.future}/year`),
            ])
          : null,
        props.lock
          ? h('div', { class: 'price-lock' }, [
              h(QIcon, { name: 'lock_outline' }),
              h('div', [h('strong', props.lock.title), h('p', props.lock.text)]),
            ])
          : null,
      ]),
      h(
        'ul',
        props.items.map((item) => h('li', [h(QIcon, { name: 'check' }), item])),
      ),
      h(
        'a',
        {
          class: ['button', props.featured ? 'primary' : 'secondary'],
          href: props.href,
        },
        props.action,
      ),
      props.auxiliary ? h('p', { class: 'price-auxiliary' }, props.auxiliary) : null,
    ]),
})

const homeUrl = `${BRAND.websiteUrl}/`
const socialImageUrl = `${BRAND.websiteUrl}/images/app/worthward-feature-final-v2.png`
const title = 'Worthward — Personal Finance Planner, Net Worth & Cost of Life'
const description =
  'Understand your net worth, Cost of Life and savings capacity. Track progress, explore scenarios and build a long-term financial plan with Worthward.'

useHead({
  title,
  link: [{ rel: 'canonical', href: homeUrl }],
  meta: [
    { name: 'description', content: description },
    { property: 'og:type', content: 'website' },
    { property: 'og:site_name', content: BRAND.name },
    { property: 'og:title', content: title },
    { property: 'og:description', content: description },
    { property: 'og:url', content: homeUrl },
    { property: 'og:image', content: socialImageUrl },
    { property: 'og:image:width', content: '1024' },
    { property: 'og:image:height', content: '500' },
    {
      property: 'og:image:alt',
      content: 'Worthward financial planning dashboards on desktop and mobile',
    },
    { name: 'twitter:card', content: 'summary_large_image' },
    { name: 'twitter:title', content: title },
    { name: 'twitter:description', content: description },
    { name: 'twitter:image', content: socialImageUrl },
    {
      name: 'twitter:image:alt',
      content: 'Worthward financial planning dashboards on desktop and mobile',
    },
  ],
  script: [
    {
      type: 'application/ld+json',
      children: JSON.stringify({
        '@context': 'https://schema.org',
        '@graph': [
          organizationNode(),
          websiteNode(),
          {
            '@type': 'SoftwareApplication',
            name: BRAND.name,
            url: homeUrl,
            applicationCategory: 'FinanceApplication',
            operatingSystem: 'Web, Android',
          },
        ],
      }),
    },
  ],
})
const keyFeatures = [
  {
    icon: 'table_view',
    title: 'Google Sheets portfolio tracking',
    description:
      'Link a Google Sheet to keep holdings, market value, returns and dividend income together in Worthward.',
    image: '/images/app/investment-portfolio.png',
    alt: 'Investment portfolio connected to Google Sheets in Worthward',
    highlights: [
      'Holdings, market value and returns',
      'Dividend income in one place',
      'Live link to your own Google Sheet',
    ],
  },
  {
    icon: 'home',
    title: 'Financial models',
    description:
      'Bring your mortgage, real estate appreciation and cash models together, all linked to your strategy and long-term plan.',
    image: '/images/app/mortgage-model.png',
    alt: 'Financial models linked to strategy and planning in Worthward',
    highlights: ['Mortgage repayment model', 'Real estate appreciation model', 'Cash growth model'],
  },
  {
    icon: 'scatter_plot',
    title: 'Monte Carlo simulation',
    description:
      'Explore thousands of possible paths and see a range of outcomes instead of relying on one deterministic forecast.',
    image: '/images/app/monte-carlo.png',
    alt: 'Monte Carlo simulation results in Worthward',
    highlights: [
      'Thousands of simulated paths',
      'Range of outcomes, not one forecast',
      'Percentiles for net worth and investments',
    ],
  },
  {
    icon: 'waterfall_chart',
    title: 'Deep insights',
    description:
      'Explore detailed progress analysis, understand how your finances evolve and see the key milestones you achieve along the way.',
    image: '/images/app/analysis-net-worth-bridge.png',
    alt: 'Detailed financial progress and milestone insights in Worthward',
    highlights: [
      'Detailed progress analysis',
      'Financial evolution over time',
      'Key milestone achievements',
    ],
  },
]
const activeFeatureIndex = ref(0)
const featureTransition = ref('feature-next')
const featureSwipeStartX = ref(null)
const activeFeature = computed(() => keyFeatures[activeFeatureIndex.value])

function showFeature(index) {
  if (index === activeFeatureIndex.value) return
  featureTransition.value = index > activeFeatureIndex.value ? 'feature-next' : 'feature-previous'
  activeFeatureIndex.value = index
}

function showPreviousFeature() {
  featureTransition.value = 'feature-previous'
  activeFeatureIndex.value =
    (activeFeatureIndex.value - 1 + keyFeatures.length) % keyFeatures.length
}

function showNextFeature() {
  featureTransition.value = 'feature-next'
  activeFeatureIndex.value = (activeFeatureIndex.value + 1) % keyFeatures.length
}

function startFeatureSwipe(event) {
  featureSwipeStartX.value = event.changedTouches[0]?.clientX ?? null
}

function endFeatureSwipe(event) {
  if (featureSwipeStartX.value === null) return

  const distance =
    (event.changedTouches[0]?.clientX ?? featureSwipeStartX.value) - featureSwipeStartX.value
  featureSwipeStartX.value = null
  if (Math.abs(distance) < 48) return

  if (distance > 0) showPreviousFeature()
  else showNextFeature()
}
const freeFeatures = [
  'One personal workspace',
  'Assets, liabilities, income and expenses',
  'Expense tracking and progress',
  'Plan and What If scenarios',
]
const proFeatures = [
  'Everything in Free',
  'Multiple workspaces and member invitations',
  'Your Strategy',
  'Advanced cash, property, mortgage and portfolio models',
  'Automatic model updates and supported synchronisations',
]
</script>
