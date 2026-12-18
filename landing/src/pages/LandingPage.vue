<template>
  <div class="landing">
    <header class="site-header">
      <div class="wrap header-inner">
        <a class="brand" href="#top" :aria-label="`${BRAND.name} home`"
          ><WorthwardMark /><span>{{ BRAND.wordmark }}<b>.</b></span></a
        >
        <nav class="desktop-nav">
          <a href="#product">Product</a><a href="#how">How it works</a
          ><a href="#key-features">Key features</a><a href="#pricing">Pricing</a>
        </nav>
        <div class="header-actions">
          <a :href="loginUrl">Log in</a
          ><a class="button primary small" :href="registerUrl"
            >Get started free <q-icon name="arrow_forward"
          /></a>
        </div>
        <q-btn
          class="mobile-menu"
          flat
          round
          :icon="menuOpen ? 'close' : 'menu'"
          :aria-label="menuOpen ? 'Close menu' : 'Open menu'"
          @click="menuOpen = !menuOpen"
        />
      </div>
      <nav v-if="menuOpen" class="mobile-nav" @click="menuOpen = false">
        <a href="#product">Product</a><a href="#how">How it works</a
        ><a href="#key-features">Key features</a><a href="#pricing">Pricing</a
        ><a :href="loginUrl">Log in</a
        ><a class="button primary" :href="registerUrl">Get started free</a>
      </nav>
    </header>

    <main id="top">
      <section class="hero">
        <div class="hero-glow"></div>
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

      <section class="proof">
        <div class="wrap proof-grid">
          <div v-for="item in proof" :key="item.label">
            <q-icon :name="item.icon" />{{ item.label }}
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

      <section class="decision">
        <div class="wrap decision-grid">
          <div>
            <p class="eyebrow inverse">DECISIONS, NOT JUST DATA</p>
            <h2>See the road ahead before you commit.</h2>
            <p>
              Explore uncertainty, compare outcomes and understand the trade-offs behind the choices
              that shape your financial life.
            </p>
            <div class="stats">
              <div><strong>10–30 years</strong><small>Projection horizons</small></div>
              <div><strong>10,000</strong><small>Monte Carlo simulations</small></div>
            </div>
          </div>
          <div class="decision-visual">
            <img src="/images/app/monte-carlo.png" alt="Monte Carlo simulation in Worthward" />
          </div>
        </div>
      </section>

      <section id="how" class="section wrap">
        <div class="section-heading">
          <p class="eyebrow">HOW IT WORKS</p>
          <h2>A better financial picture, one step at a time.</h2>
        </div>
        <div class="steps">
          <article v-for="(step, index) in steps" :key="step.title">
            <b>0{{ index + 1 }}</b
            ><q-icon :name="step.icon" />
            <h3>{{ step.title }}</h3>
            <p>{{ step.description }}</p>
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
          <div class="key-features-grid">
            <article v-for="feature in keyFeatures" :key="feature.title" class="key-feature-card">
              <div class="key-feature-image">
                <img :src="feature.image" :alt="feature.alt" />
              </div>
              <div class="key-feature-content">
                <span class="key-feature-icon"><q-icon :name="feature.icon" /></span>
                <h3>{{ feature.title }}</h3>
                <p>{{ feature.description }}</p>
                <a :href="feature.href">
                  {{ feature.linkLabel }} <q-icon name="arrow_forward" />
                </a>
              </div>
            </article>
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
            price="€0"
            suffix="forever"
            :items="freeFeatures"
            :href="registerUrl"
            action="Get started free"
          /><PriceCard
            featured
            name="Pro"
            intro="Go deeper with collaboration and advanced models."
            price="More ways"
            suffix="to plan ahead"
            :items="proFeatures"
            :href="registerUrl"
            action="Explore Worthward"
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

    <footer>
      <div class="wrap footer-grid">
        <div>
          <div class="brand">
            <WorthwardMark /><span>{{ BRAND.wordmark }}<b>.</b></span>
          </div>
          <p>A clearer view of your finances and the path ahead.</p>
        </div>
        <nav>
          <a href="#product">Product</a><a href="#key-features">Key features</a
          ><a href="#pricing">Pricing</a>
        </nav>
        <nav>
          <router-link to="/privacy/">Privacy</router-link
          ><router-link to="/terms/">Terms</router-link
          ><a href="/privacy/#delete-account">Delete account</a>
        </nav>
      </div>
      <div class="wrap copyright">© {{ new Date().getFullYear() }} {{ BRAND.name }}</div>
    </footer>
  </div>
</template>

<script setup>
import { defineComponent, h, ref } from 'vue'
import { QIcon } from 'quasar'
import WorthwardMark from '../components/WorthwardMark.vue'
import { BRAND } from '../config/brand.js'

const FeatureList = defineComponent({
  props: { items: Array },
  setup: (props) => () =>
    h(
      'ul',
      { class: 'feature-list' },
      props.items.map((item) => h('li', [h(QIcon, { name: 'check' }), item])),
    ),
})

const PriceCard = defineComponent({
  props: {
    name: String,
    intro: String,
    price: String,
    suffix: String,
    items: Array,
    href: String,
    action: String,
    featured: Boolean,
  },
  setup: (props) => () =>
    h('article', { class: ['price-card', { featured: props.featured }] }, [
      props.featured ? h('span', { class: 'badge' }, 'COMING SOON') : null,
      h('h3', props.name),
      h('p', props.intro),
      h('strong', [props.price, h('small', props.suffix)]),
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
    ]),
})

const appUrl = BRAND.currentAppUrl
const loginUrl = `${appUrl}/#/`
const registerUrl = `${appUrl}/#/?register=1`
const menuOpen = ref(false)
const proof = [
  { icon: 'account_balance_wallet', label: 'Net worth' },
  { icon: 'payments', label: 'Cost of Life' },
  { icon: 'route', label: 'Long-term plan' },
  { icon: 'monitoring', label: 'Financial progress' },
]
const steps = [
  {
    icon: 'add_chart',
    title: 'Build your picture',
    description: 'Add the assets, debts, income and expenses you already know.',
  },
  {
    icon: 'tune',
    title: 'Shape your plan',
    description: 'Set priorities and compare the paths your money could take.',
  },
  {
    icon: 'insights',
    title: 'Learn and adjust',
    description: 'Track meaningful changes and keep your plan connected to real life.',
  },
]
const keyFeatures = [
  {
    icon: 'table_view',
    title: 'Google Sheets portfolio tracking',
    description:
      'Link a Google Sheet to keep holdings, market value, returns and dividend income together in Worthward.',
    image: '/images/app/investment-portfolio.png',
    alt: 'Investment portfolio connected to Google Sheets in Worthward',
    linkLabel: 'Track your portfolio',
    href: registerUrl,
  },
  {
    icon: 'home',
    title: 'Mortgage model',
    description:
      'Follow principal and interest, view the amortisation path and understand when your mortgage will be paid off.',
    image: '/images/app/mortgage-model.png',
    alt: 'Mortgage balance and payment model in Worthward',
    linkLabel: 'Model your mortgage',
    href: registerUrl,
  },
  {
    icon: 'scatter_plot',
    title: 'Monte Carlo simulation',
    description:
      'Explore thousands of possible paths and see a range of outcomes instead of relying on one deterministic forecast.',
    image: '/images/app/monte-carlo.png',
    alt: 'Monte Carlo simulation results in Worthward',
    linkLabel: 'Explore possible outcomes',
    href: registerUrl,
  },
  {
    icon: 'fact_check',
    title: 'Expense Tracker',
    description:
      'Record the expenses that matter, compare actual spending with your plan and learn from each month.',
    image: '/images/app/expense-tracker.png',
    alt: 'Expense Tracker showing recorded and planned spending in Worthward',
    linkLabel: 'Track meaningful spending',
    href: registerUrl,
  },
]
const freeFeatures = [
  'One personal workspace',
  'Assets, liabilities, income and expenses',
  'Expense tracking and progress',
  'Plan and What If scenarios',
]
const proFeatures = [
  'Everything in Free',
  'Multiple and shared workspaces',
  'Your Strategy and advanced models',
  'Connected values and automations',
]
</script>
