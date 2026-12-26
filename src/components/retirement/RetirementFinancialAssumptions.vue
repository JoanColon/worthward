<template>
  <section
    class="financial-assumptions"
    :aria-label="t('retirement.settings.financialAssumptions')"
  >
    <AppPeriodSwitch
      v-model="tab"
      class="financial-assumptions__tabs"
      variant="compact"
      :options="tabOptions"
      :aria-label="t('retirement.settings.financialAssumptions')"
    />

    <template v-if="tab === 'returns'">
      <p class="app-caption">{{ t('retirement.settings.financialAssumptionsHelp') }}</p>

      <div class="financial-assumptions__classes">
        <q-expansion-item
          v-for="row in plan.classes"
          :key="row.type"
          :default-opened="row.value > 0"
          switch-toggle-side
          expand-icon="chevron_right"
          expanded-icon="expand_more"
          dense
          class="class-assumptions"
          header-class="class-assumptions__header"
        >
          <template #header>
            <span class="class-assumptions__title">
              <span class="app-row-title">{{ classLabel(row.type) }}</span>
              <span class="app-row-value">{{ formatCurrency(row.value) }}</span>
            </span>
          </template>
          <div class="class-assumptions__panel">
            <div class="class-assumptions__cell">
              <span class="app-caption" :title="t('retirement.financial.appreciationHelp')">
                {{ t('retirement.financial.appreciation') }}
              </span>
              <span class="assumption-value">
                <InlineValueEdit
                  :value="row.capitalAppreciationPercent"
                  :label="`${classLabel(row.type)} · ${t('retirement.financial.appreciation')}`"
                  suffix="%"
                  :min="-100"
                  :max="100"
                  :step="0.1"
                  :parse="appreciationParser(row)"
                  @save="setAppreciation(row, $event)"
                >
                  <strong
                    class="app-row-title"
                    :class="{ 'app-tone-negative': row.capitalAppreciationPercent < 0 }"
                    >{{ percent(row.capitalAppreciationPercent) }}</strong
                  >
                  <q-icon :name="row.linked.totalReturn ? 'link' : 'edit'" aria-hidden="true" />
                </InlineValueEdit>
                <q-btn
                  v-if="!row.linked.totalReturn"
                  flat
                  round
                  dense
                  size="sm"
                  icon="link"
                  :aria-label="t('retirement.useScenario')"
                  @click="emit('set-class', 'returnPercent', row.type, null)"
                >
                  <q-tooltip>
                    {{ t('retirement.useScenario') }} ·
                    {{ percent(row.reference.totalReturnPercent - row.dividendYieldPercent) }}
                  </q-tooltip>
                </q-btn>
              </span>
            </div>
            <div class="class-assumptions__cell">
              <span class="app-caption" :title="t('retirement.financial.dividendYieldHelp')">
                {{ yieldLabel(row) }}
              </span>
              <span class="assumption-value">
                <InlineValueEdit
                  :value="row.dividendYieldPercent"
                  :label="`${classLabel(row.type)} · ${yieldLabel(row)}`"
                  suffix="%"
                  :min="0"
                  :max="100"
                  :step="0.1"
                  :parse="percentParser(0, 100)"
                  @save="emit('set-class', 'dividendYieldPercent', row.type, $event)"
                >
                  <strong class="app-row-title">{{ percent(row.dividendYieldPercent) }}</strong>
                  <q-icon :name="row.linked.dividendYield ? 'link' : 'edit'" aria-hidden="true" />
                </InlineValueEdit>
                <q-btn
                  v-if="!row.linked.dividendYield"
                  flat
                  round
                  dense
                  size="sm"
                  icon="link"
                  :aria-label="t('retirement.useScenario')"
                  @click="emit('set-class', 'dividendYieldPercent', row.type, null)"
                >
                  <q-tooltip>
                    {{ t('retirement.useScenario') }} ·
                    {{ percent(row.reference.dividendYieldPercent ?? 0) }}
                  </q-tooltip>
                </q-btn>
              </span>
              <small v-if="row.taxPercent > 0" class="app-caption">
                {{
                  t('retirement.financial.netYieldCaption', {
                    value: percent(row.netDividendYieldPercent),
                    tax: percent(row.taxPercent),
                  })
                }}
              </small>
            </div>
            <div class="class-assumptions__cell">
              <span class="app-caption" :title="t('retirement.financial.totalReturnHelp')">
                {{ t('retirement.financial.totalReturn') }}
              </span>
              <strong class="app-row-value">{{ percent(row.totalReturnPercent) }}</strong>
            </div>
            <div v-if="paysDividends(row)" class="class-assumptions__growth">
              <span class="class-assumptions__growth-label">
                <span class="app-caption" :title="t('retirement.financial.dividendGrowthHelp')">
                  {{ t('retirement.financial.dividendGrowth') }}
                </span>
                <small v-if="growthDiffers(row)" class="app-caption">
                  {{
                    t('retirement.financial.finalYield', {
                      value: percent(row.finalDividendYieldPercent),
                    })
                  }}
                </small>
              </span>
              <span class="assumption-value">
                <InlineValueEdit
                  :value="row.dividendGrowthPercent"
                  :label="`${classLabel(row.type)} · ${t('retirement.financial.dividendGrowth')}`"
                  suffix="%"
                  :min="-50"
                  :max="100"
                  :step="0.1"
                  :parse="percentParser(-50, 100)"
                  @save="emit('set-class', 'dividendGrowthPercent', row.type, $event)"
                >
                  <strong class="app-row-title">{{ percent(row.dividendGrowthPercent) }}</strong>
                  <q-icon :name="row.linked.dividendGrowth ? 'link' : 'edit'" aria-hidden="true" />
                </InlineValueEdit>
                <q-btn
                  v-if="!row.linked.dividendGrowth"
                  flat
                  round
                  dense
                  size="sm"
                  icon="link"
                  :aria-label="t('retirement.financial.useAppreciation')"
                  @click="emit('set-class', 'dividendGrowthPercent', row.type, null)"
                >
                  <q-tooltip>
                    {{ t('retirement.financial.useAppreciation') }} ·
                    {{ percent(row.reference.dividendGrowthPercent) }}
                  </q-tooltip>
                </q-btn>
              </span>
            </div>
          </div>
        </q-expansion-item>
      </div>

      <div class="financial-assumptions__group">
        <h3 class="app-section-label">{{ t('retirement.financial.growthTitle') }}</h3>
        <div v-for="row in growthRows" :key="row.field" class="assumption-row">
          <span class="app-body retirement-field__label">
            {{ row.label }}
            <q-icon v-if="row.help" name="info_outline" size="xs" aria-hidden="true" />
            <q-tooltip v-if="row.help" anchor="top middle" self="bottom middle" max-width="18rem">
              {{ row.help }}
            </q-tooltip>
          </span>
          <span class="assumption-value">
            <InlineValueEdit
              :value="row.value"
              :label="row.label"
              suffix="%"
              :min="row.min"
              :max="row.max"
              :step="0.1"
              :parse="percentParser(row.min, row.max)"
              @save="emit('update', { [row.field]: $event })"
            >
              <strong class="app-row-title">{{ percent(row.value) }}</strong>
              <q-icon :name="row.linked ? 'link' : 'edit'" aria-hidden="true" />
            </InlineValueEdit>
            <q-btn
              v-if="!row.linked"
              flat
              round
              dense
              size="sm"
              icon="link"
              :aria-label="t('retirement.useScenario')"
              @click="emit('reset-field', row.field)"
            >
              <q-tooltip>
                {{ t('retirement.useScenario') }} · {{ percent(row.reference) }}
              </q-tooltip>
            </q-btn>
          </span>
        </div>
      </div>
    </template>

    <template v-else-if="tab === 'taxes'">
      <div class="financial-assumptions__group">
        <h3 class="app-section-label">{{ t('retirement.financial.taxTitle') }}</h3>
        <div v-for="row in taxRows" :key="row.field" class="assumption-row">
          <span class="app-body retirement-field__label">
            {{ row.label }}
            <q-icon name="info_outline" size="xs" aria-hidden="true" />
            <q-tooltip anchor="top middle" self="bottom middle" max-width="18rem">
              {{ row.help }}
            </q-tooltip>
          </span>
          <span class="assumption-value">
            <InlineValueEdit
              :value="row.value"
              :label="row.label"
              suffix="%"
              :min="row.min"
              :max="row.max"
              :step="0.1"
              :parse="percentParser(row.min, row.max)"
              @save="emit('update', { [row.field]: $event })"
            >
              <strong class="app-row-title">{{ percent(row.value) }}</strong>
              <q-icon :name="row.linked ? 'link' : 'edit'" aria-hidden="true" />
            </InlineValueEdit>
            <q-btn
              v-if="!row.linked"
              flat
              round
              dense
              size="sm"
              icon="link"
              :aria-label="row.resetLabel"
              @click="emit('reset-field', row.field)"
            >
              <q-tooltip>{{ row.resetLabel }} · {{ percent(row.reference) }}</q-tooltip>
            </q-btn>
          </span>
        </div>
      </div>

      <div v-if="basisRows.length" class="financial-assumptions__group">
        <h3 class="app-section-label retirement-field__label">
          {{ t('retirement.financial.costBasisTitle') }}
          <q-icon name="info_outline" size="xs" aria-hidden="true" />
          <q-tooltip anchor="top middle" self="bottom middle" max-width="20rem">
            {{ t('retirement.financial.costBasisHelp') }}
          </q-tooltip>
        </h3>
        <div class="basis-panel">
          <div v-for="row in basisRows" :key="row.type" class="basis-panel__row">
            <span class="app-body">{{ classLabel(row.type) }}</span>
            <InlineValueEdit
              :value="row.costBasis"
              :label="`${classLabel(row.type)} · ${t('retirement.financial.costBasis')}`"
              :prefix="currencySymbol"
              :min="0"
              :step="1"
              :parse="basisParser(row)"
              @save="emit('set-class', 'gainPercent', row.type, $event)"
            >
              <strong class="app-row-title">{{ formatCurrency(row.costBasis) }}</strong>
              <q-icon :name="row.gainLinked ? 'link' : 'edit'" aria-hidden="true" />
            </InlineValueEdit>
            <span class="basis-panel__gain app-caption">
              <InlineValueEdit
                :value="row.gainPercent"
                :label="`${classLabel(row.type)} · ${t('retirement.financial.gain')}`"
                suffix="%"
                :min="-200"
                :max="100"
                :step="1"
                :parse="percentParser(-200, 100)"
                @save="emit('set-class', 'gainPercent', row.type, $event)"
              >
                <strong class="app-body">{{ percent(row.gainPercent) }}</strong>
              </InlineValueEdit>
              {{
                row.gainLinked
                  ? t('retirement.financial.estimatedGain')
                  : t('retirement.financial.manualGain')
              }}
              <q-btn
                v-if="!row.gainLinked"
                flat
                round
                dense
                size="sm"
                icon="link"
                :aria-label="t('retirement.financial.useProjectionBasis')"
                @click="emit('set-class', 'gainPercent', row.type, null)"
              >
                <q-tooltip>
                  {{ t('retirement.financial.useProjectionBasis') }} ·
                  {{ percent(row.referenceGainPercent) }}
                </q-tooltip>
              </q-btn>
            </span>
          </div>
        </div>
      </div>

      <div class="financial-assumptions__group">
        <h3 class="app-section-label retirement-field__label">
          {{ t('retirement.surplus.title') }}
          <q-icon name="info_outline" size="xs" aria-hidden="true" />
          <q-tooltip anchor="top middle" self="bottom middle" max-width="18rem">
            {{ t('retirement.surplus.help') }}
          </q-tooltip>
        </h3>
        <AppPeriodSwitch
          class="financial-assumptions__tabs"
          variant="compact"
          :model-value="state.surplusDestination"
          :options="surplusOptions"
          :aria-label="t('retirement.surplus.label')"
          @update:model-value="emit('update', { surplusDestination: $event })"
        />
      </div>

      <div class="financial-assumptions__footer">
        <p v-if="excludedTotal > 0" class="app-caption retirement-field__label">
          <q-icon name="info_outline" size="xs" aria-hidden="true" />
          {{ t('retirement.financial.excluded', { amount: formatCurrency(excludedTotal) }) }}
        </p>
        <router-link class="text-link" :to="strategyRoute">
          {{ t('retirement.settings.editInStrategy') }}
          <q-icon name="open_in_new" aria-hidden="true" />
        </router-link>
      </div>
    </template>

    <RetirementIncomeSources
      v-else
      :modeled="modeledIncome"
      :sources="plan.sources"
      @toggle="emit('toggle-source', $event)"
      @save="emit('save-source', $event)"
      @restore="emit('restore-source', $event)"
      @remove="emit('remove-source', $event)"
    />
  </section>
</template>

<script setup>
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import InlineValueEdit from '@/components/financial/InlineValueEdit.vue'
import AppPeriodSwitch from '@/components/ui/AppPeriodSwitch.vue'
import RetirementIncomeSources from '@/components/retirement/RetirementIncomeSources.vue'
import { DEFAULT_RETIREMENT_STATE } from '@/domain/financial/retirement-plan'
import { currencySymbol, formatCurrency } from '@/utils/formatters'

const props = defineProps({
  // A ready plan from `buildRetirementPlan`.
  plan: { type: Object, required: true },
  state: { type: Object, required: true },
  strategyRoute: { type: Object, required: true },
  initialTab: { type: String, default: 'returns' },
})
const emit = defineEmits([
  'update',
  'reset-field',
  'set-class',
  'toggle-source',
  'save-source',
  'restore-source',
  'remove-source',
])
const { t } = useI18n()
const defaults = DEFAULT_RETIREMENT_STATE

const tab = ref(props.initialTab)
const tabOptions = computed(() => [
  { value: 'returns', label: t('retirement.financial.tabs.returns') },
  { value: 'taxes', label: t('retirement.financial.tabs.taxes') },
  { value: 'income', label: t('retirement.financial.tabs.income') },
])
const surplusOptions = computed(() =>
  ['cash', 'portfolio'].map((value) => ({ value, label: t(`retirement.surplus.${value}`) })),
)

// What the model itself produces in the first year, which only changes with the portfolio and the cash.
const modeledIncome = computed(() => {
  const { portfolioDividends, cashInterest } = props.plan.result.years[0].income
  return [
    ['portfolioDividends', portfolioDividends],
    ['cashInterest', cashInterest],
  ]
    .filter(([, amount]) => amount > 0)
    .map(([id, amount]) => ({
      id,
      label: t(`retirement.sources.${id}`),
      caption: t(`retirement.sources.${id}Help`, { year: props.plan.year }),
      amount,
    }))
})

// The yield is before tax when its gross is known, and what is received is net of the scenario's tax.
const yieldLabel = ({ grossKnown }) =>
  t(`retirement.financial.${grossKnown ? 'grossYield' : 'netYield'}`)
const classLabel = (type) => t(`retirement.financial.classes.${type}`)
// Only shares grow their dividend: the income of the other classes (interest, coupons) does not.
const paysDividends = (row) => row.type === 'stockMarket' && row.dividendYieldPercent > 0
// The yield only moves from its starting point when the dividend grows apart from the capital.
const growthDiffers = (row) =>
  row.finalDividendYieldPercent != null &&
  Math.abs(row.dividendGrowthPercent - row.capitalAppreciationPercent) > 0.05
const percent = (value) => `${Number(value).toFixed(1)}%`
const percentParser = (min, max) => (raw) => {
  const value = raw === '' || raw === null ? NaN : Number(raw)
  return value >= min && value <= max ? value : null
}

// The appreciation is what the total return leaves after the yield: editing it sets the total.
const appreciationParser = (row) => (raw) => {
  const value = raw === '' || raw === null ? NaN : Number(raw)
  const total = value + row.dividendYieldPercent
  return Number.isFinite(value) && total >= -50 && total <= 100 ? value : null
}
function setAppreciation(row, value) {
  emit('set-class', 'returnPercent', row.type, value + row.dividendYieldPercent)
}

const basisRows = computed(() => props.plan.classes.filter(({ value }) => value > 0))
// Editing the cost basis sets the gain of the class: both stay in sync.
const basisParser = (row) => (raw) => {
  const value = raw === '' || raw === null ? NaN : Number(raw)
  if (!(value >= 0) || !(row.value > 0)) return null
  const gain = (1 - value / row.value) * 100
  return gain >= -200 && gain <= 100 ? gain : null
}

const taxRows = computed(() => {
  const { taxes } = props.plan
  return [
    {
      field: 'capitalGainsTaxPercent',
      label: t('retirement.financial.tax'),
      help: t('retirement.financial.taxHelp'),
      value: taxes.capitalGainsTaxPercent,
      linked: taxes.capitalGainsTaxPercent === defaults.capitalGainsTaxPercent,
      reference: defaults.capitalGainsTaxPercent,
      min: 0,
      max: 100,
      resetLabel: t('retirement.financial.useDefaultTax'),
    },
    {
      field: 'currentGainPercent',
      label: t('retirement.financial.currentGain'),
      help: t('retirement.financial.currentGainHelp'),
      value: taxes.currentGainPercent,
      linked: taxes.currentGainLinked,
      reference: taxes.estimatedGainPercent,
      min: -200,
      max: 100,
      resetLabel: t('retirement.financial.useEstimate'),
    },
  ]
})
const growthRows = computed(() => {
  const { effective, linked, reference } = props.plan
  return [
    {
      field: 'cashReturnPercent',
      label: t('retirement.financial.cashReturn'),
      value: effective.cashReturnPercent,
      linked: linked.cashReturn,
      reference: reference.cashReturnPercent,
      min: -10,
      max: 30,
    },
    {
      field: 'inflationPercent',
      label: t('retirement.financial.inflation'),
      help: t('retirement.financial.inflationHelp'),
      value: effective.inflationPercent,
      linked: linked.inflation,
      reference: reference.inflationPercent,
      min: -10,
      max: 30,
    },
  ]
})
const excludedTotal = computed(
  () => props.plan.excluded.realEstate + props.plan.excluded.businessEquity,
)
</script>

<style scoped lang="scss">
.financial-assumptions {
  display: grid;
  align-content: start;
  gap: var(--space-4);
}
.financial-assumptions h3,
.financial-assumptions p {
  margin: 0;
}
.financial-assumptions__tabs {
  width: 100%;
}
.financial-assumptions__classes {
  display: grid;
}
.financial-assumptions__group {
  display: grid;
  gap: var(--space-3);
  padding-top: var(--space-4);
  border-top: 1px solid var(--color-line);
}
.class-assumptions {
  border-bottom: 1px solid var(--color-line);
}
.class-assumptions :deep(.class-assumptions__header) {
  padding: var(--space-2) 0;
}
.class-assumptions__title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  width: 100%;
}
.class-assumptions__panel {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  margin-bottom: var(--space-3);
  padding: var(--space-3) var(--space-4);
  border-radius: var(--radius-button);
  background: var(--color-surface-muted);
}
.class-assumptions__cell {
  display: grid;
  align-content: start;
  gap: var(--space-1);
  padding: 0 var(--space-3);
  border-left: 1px solid var(--color-line);
}
.class-assumptions__growth {
  display: flex;
  grid-column: 1 / -1;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  margin-top: var(--space-3);
  padding-top: var(--space-3);
  border-top: 1px solid var(--color-line);
}
.class-assumptions__growth-label {
  display: grid;
}
.class-assumptions__cell:first-child {
  padding-left: 0;
  border-left: 0;
}
.assumption-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
}
.assumption-value {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
}
.assumption-value :deep(.inline-value-trigger),
.basis-panel :deep(.inline-value-trigger) {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
}
.basis-panel {
  display: grid;
  border-radius: var(--radius-button);
  background: var(--color-surface-muted);
}
.basis-panel__row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1.2fr);
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-2) var(--space-4);
}
.basis-panel__row + .basis-panel__row {
  border-top: 1px solid var(--color-line);
}
.basis-panel__gain {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  padding-left: var(--space-3);
  border-left: 1px solid var(--color-line);
}
.financial-assumptions__footer {
  display: grid;
  gap: var(--space-2);
  padding-top: var(--space-4);
  border-top: 1px solid var(--color-line);
}
.retirement-field__label {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
}
.text-link {
  display: inline-flex;
  align-items: center;
  justify-self: start;
  gap: 0.3rem;
  color: var(--color-primary);
  font-size: 0.78rem;
  font-weight: 700;
  text-decoration: none;
}
</style>
