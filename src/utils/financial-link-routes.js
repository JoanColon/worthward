const ROUTE_BY_SECTION = Object.freeze({
  assets: 'asset-category',
  liabilities: 'liability-category',
  income: 'income-category',
  expenses: 'expense-category',
})

/** Location that opens a linked item's own form in its category page. */
export function linkedItemLocation(workspaceId, section, item) {
  return {
    name: ROUTE_BY_SECTION[section],
    params: { workspaceId, category: item.categoryId },
    query: { edit: item.id },
  }
}
