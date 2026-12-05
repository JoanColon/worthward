import { expenseCategories, getExpenseCategory } from './expense-categories'

const trackingIcons = {
  groceries: 'shopping_cart',
  restaurants_takeaway: 'restaurant',
  fuel_charging: 'local_gas_station',
  public_transport: 'directions_bus',
  clothes_shoes: 'checkroom',
  entertainment: 'movie',
  gym_fitness: 'fitness_center',
  home_repairs: 'home_repair_service',
}

export const expenseTrackingCategories = expenseCategories.flatMap((category) =>
  category.suggestions.map(({ id, nameKey, defaults }) => ({
    id,
    categoryId: category.id,
    categoryNameKey: category.nameKey,
    icon: trackingIcons[id] || category.icon,
    nameKey,
    defaults,
    quickAmounts: quickAmountsFor(id),
  })),
)

export const expenseTrackingCategoryIds = expenseTrackingCategories.map(({ id }) => id)

export function groupedExpenseTrackingCategories(subcategories = expenseTrackingCategories) {
  return subcategories.reduce((groups, subcategory) => {
    const category = getExpenseCategory(subcategory.categoryId)
    if (!category) return groups
    const group = groups.find(({ id }) => id === category.id)
    if (group) group.subcategories.push(subcategory)
    else groups.push({ ...category, subcategories: [subcategory] })
    return groups
  }, [])
}

export function reviewExpenseTrackingCategories(
  currentSubcategoryIds = [],
  trackingMonth = null,
  itemSubcategories = {},
) {
  const visible = new Set(currentSubcategoryIds)
  for (const entry of trackingMonth?.entries || []) {
    if (itemSubcategories[entry.itemId]) visible.add(itemSubcategories[entry.itemId])
  }
  for (const itemId of Object.keys(trackingMonth?.reconciliation || {})) {
    if (itemSubcategories[itemId]) visible.add(itemSubcategories[itemId])
  }
  return expenseTrackingCategories.filter(({ id }) => visible.has(id))
}

function quickAmountsFor(id) {
  return (
    {
      groceries: [20, 50, 100],
      restaurants_takeaway: [10, 20, 40],
      fuel_charging: [20, 50, 80],
      public_transport: [2, 10, 25],
      clothes_shoes: [20, 50, 100],
      entertainment: [10, 25, 50],
      gym_fitness: [10, 30, 50],
      home_repairs: [25, 75, 150],
    }[id] || [10, 25, 50]
  )
}
