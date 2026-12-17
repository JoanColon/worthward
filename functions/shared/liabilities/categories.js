/**
 * Canonical taxonomy of Liabilities: the single definition read by the SPA and the Functions. The last
 * subcategory of each category is its generic one, the classification of the Simple total.
 */
export const liabilityCategories = [
  {
    id: 'mortgage',
    icon: 'house_siding',
    nameKey: 'liabilities.categories.mortgage.name',
    descriptionKey: 'liabilities.categories.mortgage.description',
    itemNameKey: 'liabilities.categories.mortgage.itemName',
    itemNamePluralKey: 'liabilities.categories.mortgage.itemNamePlural',
    addLabelKey: 'liabilities.categories.mortgage.addLabel',
    subcategories: ['mortgage'],
    // Name stored on the Simple total of the category.
    simpleItemName: 'Mortgage',
    loan: {
      payment: { categoryId: 'housing', subcategoryId: 'mortgage_rent' },
      collateral: { categoryId: 'real_estate' },
    },
  },
  {
    id: 'car_loan',
    icon: 'directions_car',
    nameKey: 'liabilities.categories.car_loan.name',
    descriptionKey: 'liabilities.categories.car_loan.description',
    itemNameKey: 'liabilities.categories.car_loan.itemName',
    itemNamePluralKey: 'liabilities.categories.car_loan.itemNamePlural',
    addLabelKey: 'liabilities.categories.car_loan.addLabel',
    subcategories: ['car_loan'],
    // Name stored on the Simple total of the category.
    simpleItemName: 'Car loan',
    loan: {
      payment: { categoryId: 'transportation', subcategoryId: 'vehicle_payment' },
      collateral: { categoryId: 'vehicle_valuable', subcategoryId: 'vehicle' },
    },
  },
  {
    id: 'student_loan',
    icon: 'school',
    nameKey: 'liabilities.categories.student_loan.name',
    descriptionKey: 'liabilities.categories.student_loan.description',
    itemNameKey: 'liabilities.categories.student_loan.itemName',
    itemNamePluralKey: 'liabilities.categories.student_loan.itemNamePlural',
    addLabelKey: 'liabilities.categories.student_loan.addLabel',
    subcategories: ['student_loan'],
    // Name stored on the Simple total of the category.
    simpleItemName: 'Student loan',
    loan: { payment: { categoryId: 'debt', subcategoryId: 'student_loan' } },
  },
  {
    id: 'personal_loan',
    icon: 'request_quote',
    nameKey: 'liabilities.categories.personal_loan.name',
    descriptionKey: 'liabilities.categories.personal_loan.description',
    itemNameKey: 'liabilities.categories.personal_loan.itemName',
    itemNamePluralKey: 'liabilities.categories.personal_loan.itemNamePlural',
    addLabelKey: 'liabilities.categories.personal_loan.addLabel',
    subcategories: ['personal_loan'],
    // Name stored on the Simple total of the category.
    simpleItemName: 'Personal loan',
    loan: { payment: { categoryId: 'debt', subcategoryId: 'personal_loan' } },
  },
  {
    id: 'credit_card_debt',
    icon: 'credit_card',
    nameKey: 'liabilities.categories.credit_card_debt.name',
    descriptionKey: 'liabilities.categories.credit_card_debt.description',
    itemNameKey: 'liabilities.categories.credit_card_debt.itemName',
    itemNamePluralKey: 'liabilities.categories.credit_card_debt.itemNamePlural',
    addLabelKey: 'liabilities.categories.credit_card_debt.addLabel',
    subcategories: ['credit_card_debt'],
    // Name stored on the Simple total of the category.
    simpleItemName: 'Credit card debt',
  },
  {
    id: 'other_debt',
    icon: 'account_balance_wallet',
    nameKey: 'liabilities.categories.other_debt.name',
    descriptionKey: 'liabilities.categories.other_debt.description',
    itemNameKey: 'liabilities.categories.other_debt.itemName',
    itemNamePluralKey: 'liabilities.categories.other_debt.itemNamePlural',
    addLabelKey: 'liabilities.categories.other_debt.addLabel',
    subcategories: ['other_debt'],
    // Name stored on the Simple total of the category.
    simpleItemName: 'Other debt',
    loan: { payment: { categoryId: 'debt', subcategoryId: 'other_debt' } },
  },
]

export const liabilityCategoryIds = liabilityCategories.map((category) => category.id)

export function getLiabilityCategory(categoryId) {
  return liabilityCategories.find((category) => category.id === categoryId) || null
}

/**
 * A loan category amortizes a principal over a term and can carry the loan model
 * (`detail.mortgage`, the persisted key shared by all of them). `loan` declares the only things
 * that differ between them: the expense that can be its installment and the asset it can finance.
 * Credit card debt is revolving and has no loan model.
 */
export function supportsLoanModel(categoryId) {
  return Boolean(getLiabilityCategory(categoryId)?.loan)
}

function matchesLoanRole(item, role) {
  return Boolean(
    role &&
      item?.categoryId === role.categoryId &&
      (!role.subcategoryId || item?.subcategoryId === role.subcategoryId),
  )
}

/** Whether an Expense can be the installment of a loan of this category (of any loan if omitted). */
export function isLoanPaymentExpense(expense, liabilityCategoryId = null) {
  return liabilityCategories.some(
    ({ id, loan }) =>
      (!liabilityCategoryId || id === liabilityCategoryId) && matchesLoanRole(expense, loan?.payment),
  )
}

export function supportsLoanCollateral(categoryId) {
  return Boolean(getLiabilityCategory(categoryId)?.loan?.collateral)
}

/** Whether an Asset can be financed by a loan of this category (by any loan if omitted). */
export function isLoanCollateralAsset(asset, liabilityCategoryId = null) {
  return liabilityCategories.some(
    ({ id, loan }) =>
      (!liabilityCategoryId || id === liabilityCategoryId) &&
      matchesLoanRole(asset, loan?.collateral),
  )
}
