<template>
  <article class="investment-lesson">
    <span class="learn-lesson__eyebrow">{{ t('learn.investmentLesson.eyebrow') }}</span>
    <h2>{{ t('learn.investmentLesson.title') }}</h2>
    <p class="lesson-lead">{{ t('learn.investmentLesson.lead') }}</p>

    <LearnLessonSection :label="t('learn.investmentLesson.relationship.heading')">
      <div class="relationship-grid">
        <div class="relationship relationship--bond">
          <span class="relationship__icon"><q-icon name="handshake" /></span>
          <small>{{ t('learn.investmentLesson.relationship.bond.label') }}</small
          ><strong>{{ t('learn.investmentLesson.relationship.bond.title') }}</strong>
          <p>{{ t('learn.investmentLesson.relationship.bond.body') }}</p>
          <ul>
            <li v-for="point in 3" :key="point">
              {{ t(`learn.investmentLesson.relationship.bond.points.${point}`) }}
            </li>
          </ul>
        </div>
        <div class="relationship relationship--stock">
          <span class="relationship__icon"><q-icon name="domain" /></span>
          <small>{{ t('learn.investmentLesson.relationship.stock.label') }}</small
          ><strong>{{ t('learn.investmentLesson.relationship.stock.title') }}</strong>
          <p>{{ t('learn.investmentLesson.relationship.stock.body') }}</p>
          <ul>
            <li v-for="point in 3" :key="point">
              {{ t(`learn.investmentLesson.relationship.stock.points.${point}`) }}
            </li>
          </ul>
        </div>
      </div>
      <p class="key-line">
        <strong>{{ t('learn.investmentLesson.relationship.keyLine') }}</strong>
      </p>
    </LearnLessonSection>

    <LearnLessonSection :label="t('learn.investmentLesson.comparison.heading')">
      <p>{{ t('learn.investmentLesson.comparison.intro') }}</p>
      <div class="learn-simulation-card">
        <div class="card-heading">
          <strong>{{ t('learn.investmentLesson.comparison.cardTitle') }}</strong
          ><q-btn
            flat
            dense
            no-caps
            icon="restart_alt"
            :label="t('learn.investmentLesson.reset')"
            @click="resetComparison"
          />
        </div>
        <div class="input-grid">
          <LearnInput
            v-model="initialInvestment"
            :label="t('learn.investmentLesson.fields.initialInvestment')"
            prefix="€"
            :min="0"
            :step="500"
          />
          <LearnInput
            v-model="horizon"
            :label="t('learn.investmentLesson.fields.investmentHorizon')"
            :suffix="t('learn.investmentLesson.fields.years')"
            :min="1"
            :max="100"
            :step="1"
          />
        </div>
        <div class="asset-inputs">
          <div>
            <span class="asset-label asset-label--bond">{{
              t('learn.investmentLesson.comparison.bondAssumptions')
            }}</span>
            <LearnInput
              v-model="couponRate"
              :label="t('learn.investmentLesson.fields.annualCouponRate')"
              suffix="%"
              :min="0"
              :max="100"
              :step="0.1"
            />
            <q-toggle
              v-model="reinvestCoupons"
              :label="t('learn.investmentLesson.fields.reinvestCoupons')"
              color="purple"
            />
            <LearnInput
              v-if="reinvestCoupons"
              v-model="couponReinvestmentRate"
              :label="t('learn.investmentLesson.fields.couponReinvestmentRate')"
              suffix="%"
              :min="0"
              :max="100"
              :step="0.1"
            />
          </div>
          <div>
            <span class="asset-label asset-label--stock">{{
              t('learn.investmentLesson.comparison.stockAssumptions')
            }}</span>
            <LearnInput
              v-model="shareGrowth"
              :label="t('learn.investmentLesson.fields.sharePriceGrowth')"
              suffix="%"
              :min="-99"
              :max="100"
              :step="0.1"
            />
            <LearnInput
              v-model="dividendYield"
              :label="t('learn.investmentLesson.fields.dividendYield')"
              suffix="%"
              :min="0"
              :max="100"
              :step="0.1"
            />
            <q-toggle
              v-model="reinvestDividends"
              :label="t('learn.investmentLesson.fields.reinvestDividends')"
              color="primary"
            />
          </div>
        </div>
        <q-btn
          outline
          no-caps
          icon="science"
          :label="t('learn.investmentLesson.comparison.sameReturnPreset')"
          class="preset-button"
          @click="applySameReturnPreset"
        />
        <InvestmentLearnChart
          :series="comparisonSeries"
          :aria-label="t('learn.investmentLesson.comparison.chartAria')"
        />
        <div v-if="sameReturnMessage" class="feedback">
          <q-icon name="sync_alt" /><span>{{ sameReturnMessage }}</span>
        </div>
        <div class="result-grid">
          <InvestmentResult
            :title="t('learn.investmentLesson.comparison.bondResult')"
            tone="bond"
            :result="bondResult"
          />
          <InvestmentResult
            :title="t('learn.investmentLesson.comparison.stockResult')"
            tone="stock"
            :result="stockResult"
          />
        </div>
        <div class="composition-grid">
          <CompositionBreakdown
            :title="t('learn.investmentLesson.comparison.bondFinal')"
            :items="bondComposition"
            :total="comparison.bond.finalValue"
          />
          <CompositionBreakdown
            :title="t('learn.investmentLesson.comparison.stockFinal')"
            :items="stockComposition"
            :total="comparison.stock.finalValue"
          />
        </div>
        <p class="note">{{ t('learn.investmentLesson.comparison.note') }}</p>
      </div>
      <q-expansion-item
        dense
        expand-separator
        icon="autorenew"
        :label="t('learn.investmentLesson.compounding.heading')"
        class="explanation-expansion"
      >
        <div class="expansion-content">
          <strong>{{ t('learn.investmentLesson.compounding.title') }}</strong>
          <p>{{ t('learn.investmentLesson.compounding.body') }}</p>
          <div class="mechanism-grid">
            <span
              ><small>{{ t('learn.investmentLesson.compounding.bonds') }}</small
              ><strong>{{ t('learn.investmentLesson.compounding.bondsKind') }}</strong>
              {{ t('learn.investmentLesson.compounding.bondsDetail') }}</span
            ><span
              ><small>{{ t('learn.investmentLesson.compounding.stocks') }}</small
              ><strong>{{ t('learn.investmentLesson.compounding.stocksKind') }}</strong>
              {{ t('learn.investmentLesson.compounding.stocksDetail') }}</span
            >
          </div>
          <p class="note">{{ t('learn.investmentLesson.compounding.note') }}</p>
        </div>
      </q-expansion-item>
    </LearnLessonSection>

    <LearnLessonSection :label="t('learn.investmentLesson.pricing.heading')">
      <p>{{ t('learn.investmentLesson.pricing.intro') }}</p>
      <div class="learn-simulation-card">
        <div class="card-heading">
          <strong>{{ t('learn.investmentLesson.pricing.cardTitle') }}</strong
          ><q-btn
            flat
            dense
            no-caps
            icon="restart_alt"
            :label="t('learn.investmentLesson.reset')"
            @click="resetBondPricing"
          />
        </div>
        <div class="input-grid input-grid--four">
          <LearnInput
            v-model="faceValue"
            :label="t('learn.investmentLesson.pricing.faceValue')"
            prefix="€"
            :min="0"
            :step="500"
          />
          <LearnInput
            v-model="pricingCoupon"
            :label="t('learn.investmentLesson.fields.annualCouponRate')"
            suffix="%"
            :min="0"
            :max="100"
            :step="0.1"
          />
          <LearnInput
            v-model="marketYield"
            :label="t('learn.investmentLesson.pricing.marketYield')"
            suffix="%"
            :min="0"
            :max="100"
            :step="0.1"
          />
          <LearnInput
            v-model="remainingYears"
            :label="t('learn.investmentLesson.pricing.yearsToMaturity')"
            :suffix="t('learn.investmentLesson.fields.years')"
            :min="1"
            :max="100"
            :step="1"
          />
        </div>
        <div class="price-comparison">
          <PriceBar
            :label="t('learn.investmentLesson.pricing.faceValue')"
            :value="bondPrice.faceValue"
            :maximum="priceBarMaximum"
            tone="face"
          />
          <PriceBar
            :label="t('learn.investmentLesson.pricing.theoreticalValue')"
            :value="bondPrice.marketPrice"
            :maximum="priceBarMaximum"
            tone="market"
          />
        </div>
        <div class="kpi-grid">
          <KpiValue
            :label="t('learn.investmentLesson.pricing.annualCoupon')"
            :value="formatCurrency(bondPrice.annualCoupon)"
          />
          <KpiValue
            :label="t('learn.investmentLesson.pricing.priceDifference')"
            :value="signedCurrency(bondPrice.priceDifference)"
            :supporting="signedPercent(bondPrice.priceDifferencePercent)"
            :tone="bondPriceTone"
          />
          <KpiValue
            :label="t('learn.investmentLesson.pricing.currentYield')"
            :value="percent(bondPrice.currentYield)"
          />
          <KpiValue
            :label="t('learn.investmentLesson.pricing.yieldToMaturity')"
            :value="percent(bondPrice.yieldToMaturity)"
          />
        </div>
        <div class="feedback" :class="`feedback--${bondPriceTone}`">
          <q-icon name="swap_vert" /><span>{{ bondPriceFeedback }}</span>
        </div>
        <InvestmentLearnChart
          :series="yieldCurveSeries"
          x-key="yield"
          x-suffix="%"
          :highlight="yieldHighlight"
          :aria-label="t('learn.investmentLesson.pricing.chartAria')"
        />
        <p class="note">{{ t('learn.investmentLesson.pricing.note') }}</p>
      </div>
      <q-expansion-item
        dense
        expand-separator
        icon="percent"
        :label="t('learn.investmentLesson.pricing.definitionsHeading')"
        class="explanation-expansion"
      >
        <div class="expansion-content definition-list">
          <p v-for="term in ['couponRate', 'currentYield', 'yieldToMaturity']" :key="term">
            <strong>{{ t(`learn.investmentLesson.pricing.definitions.${term}.term`) }}</strong>
            — {{ t(`learn.investmentLesson.pricing.definitions.${term}.body`) }}
          </p>
        </div>
      </q-expansion-item>
      <p class="key-line">
        <strong>{{ t('learn.investmentLesson.pricing.keyLineTitle') }}</strong>
        {{ t('learn.investmentLesson.pricing.keyLineBody') }}
      </p>
    </LearnLessonSection>

    <LearnLessonSection :label="t('learn.investmentLesson.scenarios.heading')">
      <p>{{ t('learn.investmentLesson.scenarios.intro') }}</p>
      <div class="learn-simulation-card">
        <div class="card-heading">
          <strong>{{ t('learn.investmentLesson.scenarios.cardTitle') }}</strong
          ><q-btn
            flat
            dense
            no-caps
            icon="restart_alt"
            :label="t('learn.investmentLesson.reset')"
            @click="resetScenarios"
          />
        </div>
        <div class="input-grid">
          <LearnInput
            v-model="scenarioInitial"
            :label="t('learn.investmentLesson.fields.initialInvestment')"
            prefix="€"
            :min="0"
            :step="500"
          />
          <LearnInput
            v-model="scenarioYears"
            :label="t('learn.investmentLesson.fields.investmentHorizon')"
            :suffix="t('learn.investmentLesson.fields.years')"
            :min="1"
            :max="50"
            :step="1"
          />
          <LearnInput
            v-model="scenarioCoupon"
            :label="t('learn.investmentLesson.scenarios.bondCoupon')"
            suffix="%"
            :min="0"
            :max="100"
            :step="0.1"
          />
          <LearnInput
            v-model="scenarioVolatility"
            :label="t('learn.investmentLesson.scenarios.volatility')"
            suffix="%"
            :min="0"
            :max="100"
            :step="1"
          />
          <LearnInput
            v-model="favourableGrowth"
            :label="t('learn.investmentLesson.scenarios.favourable')"
            suffix="%"
            :min="-99"
            :max="100"
            :step="0.1"
          />
          <LearnInput
            v-model="moderateGrowth"
            :label="t('learn.investmentLesson.scenarios.moderate')"
            suffix="%"
            :min="-99"
            :max="100"
            :step="0.1"
          />
          <LearnInput
            v-model="unfavourableGrowth"
            :label="t('learn.investmentLesson.scenarios.unfavourable')"
            suffix="%"
            :min="-99"
            :max="100"
            :step="0.1"
          />
        </div>
        <InvestmentLearnChart
          :series="scenarioSeries"
          :aria-label="t('learn.investmentLesson.scenarios.chartAria')"
        />
        <p class="note">{{ t('learn.investmentLesson.scenarios.note') }}</p>
      </div>
      <div class="risk-grid">
        <div>
          <span class="asset-label asset-label--bond">{{
            t('learn.investmentLesson.risks.bondTitle')
          }}</span>
          <ul>
            <li v-for="risk in 5" :key="risk">
              {{ t(`learn.investmentLesson.risks.bond.${risk}`) }}
            </li>
          </ul>
        </div>
        <div>
          <span class="asset-label asset-label--stock">{{
            t('learn.investmentLesson.risks.stockTitle')
          }}</span>
          <ul>
            <li v-for="risk in 5" :key="risk">
              {{ t(`learn.investmentLesson.risks.stock.${risk}`) }}
            </li>
          </ul>
        </div>
      </div>
      <p class="priority-note">{{ t('learn.investmentLesson.risks.priorityNote') }}</p>
      <div
        class="comparison-table"
        role="table"
        :aria-label="t('learn.investmentLesson.table.aria')"
      >
        <div class="comparison-row comparison-row--header">
          <span></span><strong>{{ t('learn.investmentLesson.relationship.bond.label') }}</strong
          ><strong>{{ t('learn.investmentLesson.relationship.stock.label') }}</strong>
        </div>
        <div v-for="row in finalComparison" :key="row" class="comparison-row">
          <span>{{ t(`learn.investmentLesson.table.${row}.label`) }}</span
          ><span>{{ t(`learn.investmentLesson.table.${row}.bond`) }}</span
          ><span>{{ t(`learn.investmentLesson.table.${row}.stock`) }}</span>
        </div>
      </div>
    </LearnLessonSection>

    <aside class="final-takeaway">
      <strong>{{ t('learn.investmentLesson.takeaway.title') }}</strong>
      <div class="role-grid">
        <span v-for="role in takeawayRoles" :key="role.key"
          ><q-icon :name="role.icon" /><strong>{{
            t(`learn.investmentLesson.takeaway.${role.key}.title`)
          }}</strong
          ><small>{{ t(`learn.investmentLesson.takeaway.${role.key}.body`) }}</small></span
        >
      </div>
      <p>{{ t('learn.investmentLesson.takeaway.body') }}</p>
    </aside>
  </article>
</template>

<script setup>
import { computed, defineComponent, h, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { QInput } from 'quasar'
import InvestmentLearnChart from '@/components/learn/InvestmentLearnChart.vue'
import LearnLessonSection from '@/components/learn/LearnLessonSection.vue'
import {
  bondYieldCurve,
  buildRiskScenarioPaths,
  compareBondAndStock,
  priceFixedCouponBond,
} from '../../../functions/shared/assets/securities.js'
import { ACCENT_COLORS } from '@/config/chart-theme'
import { formatCurrency } from '@/utils/formatters'

const { t } = useI18n()
const initialInvestment = ref(10_000),
  horizon = ref(20),
  couponRate = ref(4),
  reinvestCoupons = ref(false),
  couponReinvestmentRate = ref(4),
  shareGrowth = ref(5),
  dividendYield = ref(3),
  reinvestDividends = ref(false)
const faceValue = ref(10_000),
  pricingCoupon = ref(4),
  marketYield = ref(6),
  remainingYears = ref(10)
const scenarioInitial = ref(10_000),
  scenarioYears = ref(10),
  scenarioCoupon = ref(4),
  favourableGrowth = ref(10.8),
  moderateGrowth = ref(6),
  unfavourableGrowth = ref(-3.5),
  scenarioVolatility = ref(18)
const bondColor = ACCENT_COLORS.violet,
  stockColor = ACCENT_COLORS.blue

const comparison = computed(() =>
  compareBondAndStock({
    initialInvestment: money(initialInvestment.value),
    years: years(horizon.value, 100),
    couponRate: positiveRate(couponRate.value),
    reinvestCoupons: reinvestCoupons.value,
    couponReinvestmentRate: positiveRate(couponReinvestmentRate.value),
    sharePriceGrowth: flexibleRate(shareGrowth.value),
    dividendYield: positiveRate(dividendYield.value),
    reinvestDividends: reinvestDividends.value,
  }),
)
const comparisonSeries = computed(() => [
  {
    name: t('learn.investmentLesson.comparison.bondResult'),
    color: bondColor,
    points: comparison.value.bond.projection,
  },
  {
    name: t('learn.investmentLesson.comparison.stockResult'),
    color: stockColor,
    points: comparison.value.stock.projection,
  },
])
const bondResult = computed(() => resultView(comparison.value.bond))
const stockResult = computed(() => resultView(comparison.value.stock))
const bondComposition = computed(() => [
  {
    label: t('learn.investmentLesson.composition.faceValue'),
    value: comparison.value.bond.faceValue,
    color: bondColor,
  },
  {
    label: t('learn.investmentLesson.composition.coupons'),
    value: comparison.value.bond.contractualCoupons,
    color: '#b399ef',
  },
  {
    label: t('learn.investmentLesson.composition.couponReinvestment'),
    value: comparison.value.bond.reinvestmentReturn,
    color: '#dfd4fa',
  },
])
const stockComposition = computed(() => [
  {
    label: t('learn.investmentLesson.composition.originalInvestment'),
    value: money(initialInvestment.value),
    color: stockColor,
  },
  {
    label: t('learn.investmentLesson.composition.capitalGain'),
    value: comparison.value.stock.capitalGain,
    color: comparison.value.stock.capitalGain < 0 ? '#c44750' : '#65a9ea',
  },
  {
    label: t('learn.investmentLesson.composition.dividends'),
    value: comparison.value.stock.dividendsReceived,
    color: '#36cdb0',
  },
  {
    label: t('learn.investmentLesson.composition.dividendReinvestment'),
    value: comparison.value.stock.reinvestmentReturn,
    color: '#a9e8dc',
  },
])
const sameReturnMessage = computed(() =>
  Number(couponRate.value) === 5 &&
  Number(couponReinvestmentRate.value) === 5 &&
  Number(shareGrowth.value) === 5 &&
  Number(dividendYield.value) === 0
    ? reinvestCoupons.value
      ? t('learn.investmentLesson.comparison.sameReturnConverged')
      : t('learn.investmentLesson.comparison.sameReturnHint')
    : '',
)

const bondPrice = computed(() =>
  priceFixedCouponBond({
    faceValue: money(faceValue.value),
    couponRate: positiveRate(pricingCoupon.value),
    marketYield: positiveRate(marketYield.value),
    years: years(remainingYears.value, 100),
  }),
)
const priceBarMaximum = computed(() =>
  Math.max(bondPrice.value.faceValue, bondPrice.value.marketPrice, 1),
)
const bondPriceTone = computed(() =>
  Math.abs(bondPrice.value.priceDifferencePercent) < 0.01
    ? 'neutral'
    : bondPrice.value.priceDifference > 0
      ? 'positive'
      : 'negative',
)
const bondPriceFeedback = computed(() =>
  bondPriceTone.value === 'neutral'
    ? t('learn.investmentLesson.pricing.feedback.neutral')
    : bondPriceTone.value === 'positive'
      ? t('learn.investmentLesson.pricing.feedback.positive')
      : t('learn.investmentLesson.pricing.feedback.negative'),
)
const yieldCurve = computed(() =>
  bondYieldCurve({
    faceValue: money(faceValue.value),
    couponRate: positiveRate(pricingCoupon.value),
    years: years(remainingYears.value, 100),
    maximumYield: Math.max(12, positiveRate(marketYield.value) * 1.5),
  }),
)
const yieldCurveSeries = computed(() => [
  {
    name: t('learn.investmentLesson.pricing.theoreticalPrice'),
    color: bondColor,
    points: yieldCurve.value,
  },
])
const yieldHighlight = computed(() => ({
  name: t('learn.investmentLesson.pricing.selectedYield'),
  x: positiveRate(marketYield.value),
  value: bondPrice.value.marketPrice,
  color: ACCENT_COLORS.orange,
}))

const scenarioPaths = computed(() =>
  buildRiskScenarioPaths({
    initialInvestment: money(scenarioInitial.value),
    years: years(scenarioYears.value, 50),
    couponRate: positiveRate(scenarioCoupon.value),
    favourableGrowth: flexibleRate(favourableGrowth.value),
    moderateGrowth: flexibleRate(moderateGrowth.value),
    unfavourableGrowth: flexibleRate(unfavourableGrowth.value),
    volatility: positiveRate(scenarioVolatility.value),
  }),
)
const scenarioSeries = computed(() => [
  {
    name: t('learn.investmentLesson.scenarios.bondValue'),
    color: bondColor,
    points: scenarioPaths.value.bond,
  },
  {
    name: t('learn.investmentLesson.scenarios.equityFavourable'),
    color: ACCENT_COLORS.teal,
    points: scenarioPaths.value.favourable,
  },
  {
    name: t('learn.investmentLesson.scenarios.equityModerate'),
    color: stockColor,
    points: scenarioPaths.value.moderate,
  },
  {
    name: t('learn.investmentLesson.scenarios.equityUnfavourable'),
    color: ACCENT_COLORS.orange,
    points: scenarioPaths.value.unfavourable,
  },
])

const takeawayRoles = [
  { key: 'cash', icon: 'account_balance_wallet' },
  { key: 'bonds', icon: 'receipt_long' },
  { key: 'stocks', icon: 'trending_up' },
]
const finalComparison = [
  'relationship',
  'income',
  'maturity',
  'capital',
  'growth',
  'predictability',
  'fluctuations',
  'compounding',
]

const LearnInput = defineComponent({
  props: {
    modelValue: [Number, String],
    label: String,
    prefix: String,
    suffix: String,
    min: Number,
    max: Number,
    step: Number,
  },
  emits: ['update:modelValue'],
  setup(props, { emit }) {
    return () =>
      h('label', { class: 'learn-input' }, [
        h('span', props.label),
        h(QInput, {
          modelValue: props.modelValue,
          'onUpdate:modelValue': (value) => emit('update:modelValue', value),
          outlined: true,
          dense: true,
          hideBottomSpace: true,
          type: 'number',
          inputmode: 'decimal',
          prefix: props.prefix,
          suffix: props.suffix,
          min: props.min,
          max: props.max,
          step: props.step,
        }),
      ])
  },
})
const KpiValue = defineComponent({
  props: { label: String, value: String, supporting: String, tone: String },
  setup: (props) => () =>
    h('div', { class: ['kpi', props.tone && `kpi--${props.tone}`] }, [
      h('small', props.label),
      h('strong', props.value),
      props.supporting ? h('span', props.supporting) : null,
    ]),
})
const InvestmentResult = defineComponent({
  props: { title: String, tone: String, result: Object },
  setup: (props) => () =>
    h('div', { class: ['investment-result', `investment-result--${props.tone}`] }, [
      h('small', props.title),
      h('strong', props.result.final),
      h('dl', [
        h('div', [
          h('dt', t('learn.investmentLesson.result.income')),
          h('dd', props.result.income),
        ]),
        h('div', [
          h('dt', t('learn.investmentLesson.result.capital')),
          h('dd', props.result.capital),
        ]),
        h('div', [
          h('dt', t('learn.investmentLesson.result.cumulative')),
          h('dd', props.result.cumulative),
        ]),
        h('div', [
          h('dt', t('learn.investmentLesson.result.annualized')),
          h('dd', props.result.annualized),
        ]),
      ]),
    ]),
})
const CompositionBreakdown = defineComponent({
  props: { title: String, items: Array, total: Number },
  setup: (props) => () =>
    h('div', { class: 'composition' }, [
      h('strong', props.title),
      h(
        'div',
        { class: 'composition__bar' },
        props.items
          .filter((item) => item.value > 0)
          .map((item) =>
            h('span', {
              style: {
                width: `${(item.value / Math.max(props.total, 1)) * 100}%`,
                background: item.color,
              },
            }),
          ),
      ),
      props.items.map((item) =>
        h('div', { class: ['composition__row', item.value < 0 && 'composition__row--loss'] }, [
          h('i', { style: { background: item.color } }),
          h('span', item.label),
          h('strong', signedCurrency(item.value)),
        ]),
      ),
    ]),
})
const PriceBar = defineComponent({
  props: { label: String, value: Number, maximum: Number, tone: String },
  setup: (props) => () =>
    h('div', { class: 'price-bar' }, [
      h('div', [h('span', props.label), h('strong', formatCurrency(props.value))]),
      h('i', [
        h('span', {
          class: `price-bar__fill price-bar__fill--${props.tone}`,
          style: { width: `${(props.value / props.maximum) * 100}%` },
        }),
      ]),
    ]),
})

function resultView(result) {
  return {
    final: formatCurrency(result.finalValue),
    income: formatCurrency(result.totalIncome ?? result.dividendsReceived),
    capital: signedCurrency(result.capitalGain),
    cumulative: signedPercent(result.cumulativeReturn),
    annualized: t('learn.investmentLesson.result.perYear', {
      value: signedPercent(result.annualizedReturn),
    }),
  }
}
function resetComparison() {
  initialInvestment.value = 10_000
  horizon.value = 20
  couponRate.value = 4
  reinvestCoupons.value = false
  couponReinvestmentRate.value = 4
  shareGrowth.value = 5
  dividendYield.value = 3
  reinvestDividends.value = false
}
function applySameReturnPreset() {
  initialInvestment.value = 10_000
  horizon.value = 20
  couponRate.value = 5
  couponReinvestmentRate.value = 5
  shareGrowth.value = 5
  dividendYield.value = 0
  reinvestCoupons.value = false
  reinvestDividends.value = false
}
function resetBondPricing() {
  faceValue.value = 10_000
  pricingCoupon.value = 4
  marketYield.value = 6
  remainingYears.value = 10
}
function resetScenarios() {
  scenarioInitial.value = 10_000
  scenarioYears.value = 10
  scenarioCoupon.value = 4
  favourableGrowth.value = 10.8
  moderateGrowth.value = 6
  unfavourableGrowth.value = -3.5
  scenarioVolatility.value = 18
}
function money(value) {
  return Math.max(0, Number(value) || 0)
}
function years(value, maximum) {
  return Math.min(maximum, Math.max(1, Math.round(Number(value) || 1)))
}
function positiveRate(value) {
  return Math.min(100, Math.max(0, Number(value) || 0))
}
function flexibleRate(value) {
  return Math.min(100, Math.max(-99, Number(value) || 0))
}
function percent(value) {
  return `${(Number(value) || 0).toFixed(2)}%`
}
function signedPercent(value) {
  const number = Number(value) || 0
  return `${number > 0 ? '+' : number < 0 ? '−' : ''}${Math.abs(number).toFixed(1)}%`
}
function signedCurrency(value) {
  const number = Number(value) || 0
  return `${number > 0 ? '+' : number < 0 ? '−' : ''}${formatCurrency(Math.abs(number))}`
}
</script>

<style scoped lang="scss">
@use '@/css/foundation/breakpoints' as bp;
.investment-lesson {
  --learn-lesson-section-gap: var(--space-8);
  color: var(--color-ink);
}
h2 {
  margin: 0;
  font-family: var(--font-family-display);
  font-size: 1.85rem;
  line-height: 1.12;
}
.lesson-lead {
  margin: var(--space-3) 0 0;
  color: var(--color-copy);
  line-height: var(--line-height-body);
}
.relationship-grid,
.result-grid,
.composition-grid,
.risk-grid,
.role-grid,
.asset-inputs,
.mechanism-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-3);
}
.relationship {
  padding: var(--space-4);
  border: 1px solid var(--color-line);
  border-radius: var(--radius-sm);
  background: var(--color-surface-soft);
}
.relationship--bond {
  background: var(--color-purple-soft);
}
.relationship--stock {
  background: var(--color-blue-soft);
}
.relationship__icon {
  display: grid;
  width: 2rem;
  height: 2rem;
  place-items: center;
  margin-bottom: var(--space-3);
  border-radius: 50%;
  background: var(--color-surface);
}
.relationship small,
.asset-label {
  display: block;
  color: var(--color-muted);
  font-size: var(--font-size-section-label);
  font-weight: var(--font-weight-bold);
  text-transform: uppercase;
  letter-spacing: 0.06em;
}
.relationship p,
.relationship li {
  color: var(--color-copy);
  font-size: 0.82rem;
  line-height: 1.4;
}
.relationship p {
  margin: var(--space-2) 0;
}
.relationship ul {
  margin: 0;
  padding-left: var(--space-4);
}
.key-line {
  margin-top: var(--space-5) !important;
  padding: var(--space-4);
  border-left: 3px solid var(--color-primary);
  background: var(--color-blue-soft);
  color: var(--color-ink) !important;
}
.card-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  margin-bottom: var(--space-4);
}
.input-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-3);
  margin-bottom: var(--space-4);
}
.input-grid--four {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.asset-inputs > div {
  display: grid;
  align-content: start;
  gap: var(--space-3);
  padding: var(--space-4);
  border: 1px solid var(--color-line);
  border-radius: var(--radius-sm);
  background: var(--color-surface);
}
.asset-label--bond {
  color: var(--color-purple);
}
.asset-label--stock {
  color: var(--color-primary);
}
:deep(.learn-input) {
  display: grid;
  min-width: 0;
  gap: var(--space-1);
}
:deep(.learn-input > span) {
  color: var(--color-muted);
  font-size: 0.75rem;
}
:deep(.learn-input .q-field__control) {
  min-height: 2.7rem;
  height: 2.7rem;
  border-radius: var(--radius-button);
  background: var(--color-surface);
}
:deep(.learn-input .q-field__native),
:deep(.learn-input .q-field__prefix),
:deep(.learn-input .q-field__suffix) {
  font-weight: var(--font-weight-semibold);
  font-variant-numeric: tabular-nums;
}
.preset-button {
  margin: var(--space-4) 0;
  color: var(--color-primary-dark);
}
.feedback {
  display: flex;
  gap: var(--space-2);
  align-items: flex-start;
  margin: var(--space-4) 0;
  padding: var(--space-3);
  border-radius: var(--radius-button);
  background: var(--color-blue-soft);
  color: var(--color-primary-dark);
  font-size: 0.84rem;
  line-height: 1.4;
}
.feedback--positive {
  background: var(--color-green-soft);
  color: var(--color-success-dark);
}
.feedback--negative {
  background: var(--color-red-soft);
  color: var(--color-danger-dark);
}
:deep(.investment-result) {
  padding: var(--space-4);
  border: 1px solid var(--color-line);
  border-radius: var(--radius-sm);
  background: var(--color-surface);
}
:deep(.investment-result--bond) {
  background: var(--color-purple-soft);
}
:deep(.investment-result--stock) {
  background: var(--color-blue-soft);
}
:deep(.investment-result > small) {
  color: var(--color-muted);
}
:deep(.investment-result > strong) {
  display: block;
  margin: var(--space-1) 0 var(--space-3);
  font-size: 1.3rem;
}
:deep(.investment-result dl) {
  display: grid;
  gap: var(--space-1);
  margin: 0;
}
:deep(.investment-result dl div) {
  display: flex;
  justify-content: space-between;
  gap: var(--space-2);
  font-size: 0.75rem;
}
:deep(.investment-result dt) {
  color: var(--color-muted);
}
:deep(.investment-result dd) {
  margin: 0;
  font-weight: var(--font-weight-semibold);
  text-align: right;
}
.composition-grid {
  margin-top: var(--space-4);
}
:deep(.composition) {
  padding: var(--space-4);
  border: 1px solid var(--color-line);
  border-radius: var(--radius-sm);
  background: var(--color-surface);
}
:deep(.composition > strong) {
  font-size: 0.82rem;
}
:deep(.composition__bar) {
  display: flex;
  height: 0.65rem;
  margin: var(--space-3) 0;
  overflow: hidden;
  border-radius: 999px;
  background: var(--color-surface-muted);
}
:deep(.composition__bar span) {
  display: block;
}
:deep(.composition__row) {
  display: grid;
  grid-template-columns: 0.5rem 1fr auto;
  align-items: center;
  gap: var(--space-2);
  margin-top: var(--space-1);
  color: var(--color-muted);
  font-size: 0.7rem;
}
:deep(.composition__row i) {
  width: 0.5rem;
  height: 0.5rem;
  border-radius: 50%;
}
:deep(.composition__row strong) {
  color: var(--color-ink);
}
:deep(.composition__row--loss strong) {
  color: var(--color-danger-dark);
}
.note {
  margin-top: var(--space-4) !important;
  color: var(--color-muted) !important;
  font-size: 0.76rem;
}
.explanation-expansion {
  margin-top: var(--space-4);
  border-block: 1px solid var(--color-line);
}
.expansion-content {
  padding: var(--space-4);
  color: var(--color-copy);
  font-size: 0.86rem;
}
.mechanism-grid span {
  display: grid;
  gap: var(--space-1);
  padding: var(--space-3);
  border-radius: var(--radius-sm);
  background: var(--color-surface-soft);
}
.mechanism-grid small {
  color: var(--color-muted);
}
.price-comparison {
  display: grid;
  gap: var(--space-4);
  margin: var(--space-5) 0;
}
:deep(.price-bar > div) {
  display: flex;
  justify-content: space-between;
  gap: var(--space-3);
  margin-bottom: var(--space-1);
  font-size: 0.78rem;
}
:deep(.price-bar > i) {
  display: block;
  height: 0.75rem;
  overflow: hidden;
  border-radius: 999px;
  background: var(--color-surface-muted);
}
:deep(.price-bar__fill) {
  display: block;
  height: 100%;
  border-radius: inherit;
}
:deep(.price-bar__fill--face) {
  background: var(--color-muted);
}
:deep(.price-bar__fill--market) {
  background: var(--color-purple);
}
.kpi-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-4);
  padding-top: var(--space-4);
  border-top: 1px solid var(--color-line);
}
:deep(.kpi) {
  display: grid;
  gap: 0.1rem;
}
:deep(.kpi small),
:deep(.kpi span) {
  color: var(--color-muted);
  font-size: 0.74rem;
}
:deep(.kpi strong) {
  font-size: 1.05rem;
}
:deep(.kpi--positive strong),
:deep(.kpi--positive span) {
  color: var(--color-success-dark);
}
:deep(.kpi--negative strong),
:deep(.kpi--negative span) {
  color: var(--color-danger-dark);
}
.definition-list p + p {
  margin-top: var(--space-3);
}
.risk-grid {
  margin-top: var(--space-5);
}
.risk-grid > div {
  padding: var(--space-4);
  border: 1px solid var(--color-line);
  border-radius: var(--radius-sm);
}
.risk-grid ul {
  margin: var(--space-3) 0 0;
  padding-left: var(--space-5);
  color: var(--color-copy);
  font-size: 0.82rem;
}
.priority-note {
  color: var(--color-copy);
  font-size: 0.84rem;
}
.comparison-table {
  margin-top: var(--space-5);
  border: 1px solid var(--color-line);
  border-radius: var(--radius-sm);
  overflow: hidden;
}
.comparison-row {
  display: grid;
  grid-template-columns: 1fr 1fr 1fr;
}
.comparison-row > * {
  padding: var(--space-2) var(--space-3);
  border-bottom: 1px solid var(--color-line);
  font-size: 0.75rem;
}
.comparison-row > span:first-child {
  color: var(--color-muted);
}
.comparison-row--header {
  background: var(--color-surface-soft);
}
.comparison-row:last-child > * {
  border-bottom: 0;
}
.final-takeaway {
  margin-top: var(--space-8);
  padding: var(--space-5);
  border: 1px solid var(--color-primary-border);
  border-radius: var(--radius-md);
  background: var(--color-blue-soft);
}
.final-takeaway > strong {
  color: var(--color-primary-dark);
  font-size: 1.05rem;
}
.role-grid {
  grid-template-columns: repeat(3, minmax(0, 1fr));
  margin-top: var(--space-4);
}
.role-grid > span {
  display: grid;
  gap: var(--space-2);
  padding: var(--space-3);
  border-radius: var(--radius-sm);
  background: var(--color-surface);
}
.role-grid .q-icon {
  color: var(--color-primary-dark);
  font-size: 1.3rem;
}
.role-grid small {
  color: var(--color-copy);
  line-height: 1.35;
}
.final-takeaway p {
  margin: var(--space-4) 0 0;
  color: var(--color-copy);
  font-size: 0.85rem;
  line-height: 1.5;
}
@media (max-width: bp.$xs-max) {
  .relationship-grid,
  .result-grid,
  .composition-grid,
  .risk-grid,
  .asset-inputs,
  .mechanism-grid {
    grid-template-columns: 1fr;
  }
  .role-grid {
    grid-template-columns: 1fr;
  }
  .input-grid,
  .input-grid--four {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .comparison-row > * {
    padding: var(--space-2);
    font-size: 0.68rem;
  }
  h2 {
    font-size: 1.65rem;
  }
}
</style>
