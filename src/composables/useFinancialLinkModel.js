import { computed } from 'vue'
import { assetCategories } from '@/config/asset-categories'
import { useAssetsStore } from '@/stores/assets-store'
import { useExpensesStore } from '@/stores/expenses-store'
import { useIncomeStore } from '@/stores/income-store'
import { useLiabilitiesStore } from '@/stores/liabilities-store'

/**
 * The loaded documents of the four sections, as the financial-link rules read them. `ready` is true
 * once every section is loaded: a reference stored by another section is only known then, so a
 * missing document must never be read as "no link".
 */
export function useFinancialLinkModel() {
  const assets = useAssetsStore()
  const liabilities = useLiabilitiesStore()
  const income = useIncomeStore()
  const expenses = useExpensesStore()

  const model = computed(() => ({
    assets: assetCategories.flatMap(({ id }) => assets.itemsForCategory(id)),
    liabilities: liabilities.allItems,
    income: income.allItems,
    expenses: expenses.allItems,
  }))
  const ready = computed(() =>
    [assets, liabilities, income, expenses].every((store) => store.modelStatus === 'ready'),
  )
  return { model, ready }
}
