import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { flowPeriodAmount, normalizeFlowPeriod } from '@/utils/flow-period'

// One in-memory display period shared by Income and Expenses screens during the
// session. It is intentionally not persisted and never changes stored amounts.
const sharedPeriod = ref('annual')

export function useFlowPeriod() {
  const { t } = useI18n()
  const period = computed({
    get: () => sharedPeriod.value,
    set: (value) => {
      sharedPeriod.value = normalizeFlowPeriod(value)
    },
  })
  const isMonthly = computed(() => period.value === 'monthly')
  const periodOptions = computed(() => [
    { value: 'annual', label: t('dashboard.costOfLife.annual') },
    { value: 'monthly', label: t('dashboard.costOfLife.monthly') },
  ])
  const periodUnit = computed(() => t(isMonthly.value ? 'dashboard.month' : 'dashboard.year'))

  return {
    period,
    isMonthly,
    periodOptions,
    periodUnit,
    amount: (annualValue) => flowPeriodAmount(annualValue, period.value),
  }
}
