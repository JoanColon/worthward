<template>
  <section class="income-sources" :aria-label="t('retirement.sources.title')">
    <ul v-if="modeled.length" class="income-sources__list">
      <li v-for="row in modeled" :key="row.id" class="income-source income-source--modeled">
        <q-icon name="lock_outline" size="sm" aria-hidden="true" />
        <div class="income-source__copy">
          <strong class="app-row-title">{{ row.label }}</strong>
          <small class="app-caption">{{ row.caption }}</small>
        </div>
        <span class="income-source__amount">
          <strong class="app-row-title">{{ formatCurrency(row.amount) }}</strong>
          <small class="app-caption">{{ t('retirement.sources.perYear') }}</small>
        </span>
      </li>
    </ul>
    <ul v-if="sources.length" class="income-sources__list">
      <li
        v-for="source in sources"
        :key="source.id"
        :class="{ 'is-disabled': !source.enabled }"
        class="income-source"
      >
        <q-toggle
          dense
          :model-value="source.enabled"
          :aria-label="`${t('retirement.sources.active')}: ${label(source)}`"
          @update:model-value="toggle(source, $event)"
        />
        <div class="income-source__copy">
          <strong class="app-row-title">{{ label(source) }}</strong>
          <small class="app-caption">
            {{ t(`retirement.sources.types.${source.type}`) }}
            · {{ period(source) }} ·
            {{
              t('retirement.sources.growth', { value: formatPercentage(source.growthPercent, 1) })
            }}
            <template v-if="source.origin === 'model'">
              · {{ t('retirement.sources.modelSource') }}
            </template>
          </small>
          <small v-if="source.origin === 'model' && !source.netGuaranteed" class="app-caption">
            {{ t('retirement.sources.netUnknown') }}
          </small>
        </div>
        <span class="income-source__amount">
          <strong class="app-row-title">{{ formatCurrency(source.amount) }}</strong>
          <small class="app-caption">{{ t('retirement.sources.perYear') }}</small>
        </span>
        <span class="income-source__actions">
          <q-btn
            flat
            round
            dense
            size="sm"
            icon="edit"
            :aria-label="t('retirement.sources.edit')"
            @click="openEdit(source)"
          />
          <q-btn
            v-if="source.origin === 'custom'"
            flat
            round
            dense
            size="sm"
            icon="delete_outline"
            color="negative"
            :aria-label="t('retirement.sources.remove')"
            @click="emit('remove', source.id)"
          />
        </span>
      </li>
    </ul>

    <q-btn
      flat
      dense
      no-caps
      color="primary"
      icon="add"
      class="income-sources__add"
      :label="t('retirement.sources.add')"
      @click="openAdd"
    />

    <div class="income-sources__total">
      <span class="income-source__copy">
        <strong class="app-row-title">{{ t('retirement.sources.total') }}</strong>
        <small class="app-caption">
          {{ t('retirement.sources.totalCaption', { year: plan.year }) }}
          <template v-if="sources.length">{{ t('retirement.sources.totalTodayNote') }}</template>
        </small>
      </span>
      <strong class="app-row-value app-tone-positive">{{
        formatCurrency(firstIncome.total)
      }}</strong>
    </div>

    <RetirementIncomeSourceDialog
      v-model="dialogOpen"
      :source="editing"
      @save="emit('save', $event)"
      @restore="emit('restore', $event)"
    />
  </section>
</template>

<script setup>
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import RetirementIncomeSourceDialog from '@/components/retirement/RetirementIncomeSourceDialog.vue'
import { formatCurrency, formatPercentage } from '@/utils/formatters'

const props = defineProps({
  // A ready plan from `buildRetirementPlan`.
  plan: { type: Object, required: true },
})
const emit = defineEmits(['toggle', 'save', 'restore', 'remove'])
const { t } = useI18n()

// The sources of the model and the ones the user added, with their assumptions.
const sources = computed(() => props.plan.sources)
const firstIncome = computed(() => props.plan.result.years[0].income)
// What the portfolio and the cash produce by themselves in the first year, shown without editing.
const modeled = computed(() =>
  ['portfolioDividends', 'cashInterest']
    .filter((id) => firstIncome.value[id] > 0)
    .map((id) => ({
      id,
      label: t(`retirement.sources.${id}`),
      caption: t(`retirement.sources.${id}Help`),
      amount: firstIncome.value[id],
    })),
)

const dialogOpen = ref(false)
const editing = ref(null)

const label = (source) => source.name || t(`retirement.sources.types.${source.type}`)
function period(source) {
  if (source.startYear != null && source.endYear != null) {
    return `${source.startYear} – ${source.endYear}`
  }
  if (source.startYear != null) return t('retirement.sources.from', { year: source.startYear })
  if (source.endYear != null) return t('retirement.sources.until', { year: source.endYear })
  return t('retirement.sources.always')
}
function openAdd() {
  editing.value = null
  dialogOpen.value = true
}
function openEdit(source) {
  editing.value = source
  dialogOpen.value = true
}
function toggle(source, enabled) {
  emit('toggle', { id: source.id, origin: source.origin, enabled })
}
</script>

<style scoped lang="scss">
.income-sources {
  display: grid;
  gap: var(--space-3);
}
.income-sources__add {
  justify-self: start;
}
.income-sources__total {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  padding-top: var(--space-4);
  border-top: 1px solid var(--color-line);
}
.income-sources__list {
  display: grid;
  gap: var(--space-3);
  margin: 0;
  padding: 0;
  list-style: none;
}
.income-source {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto auto;
  align-items: center;
  gap: var(--space-3);
}
.income-source--modeled {
  grid-template-columns: auto minmax(0, 1fr) auto;
}
.income-source.is-disabled .income-source__copy,
.income-source.is-disabled .income-source__amount {
  opacity: 0.5;
}
.income-source__copy {
  display: grid;
  min-width: 0;
}
.income-source__amount {
  display: grid;
  justify-items: end;
}
.income-source__actions {
  display: inline-flex;
}
</style>
