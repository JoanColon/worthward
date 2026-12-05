import { expenseCategories } from './expense-categories'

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
