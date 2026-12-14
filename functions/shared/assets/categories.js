/**
 * Canonical taxonomy of Assets: the single definition read by the SPA and the Functions. The last
 * subcategory of each category is its generic one, the classification of the Simple total.
 */
export const assetCategories = [
  {
    id: 'real_estate',
    icon: 'home',
    nameKey: 'assets.categories.real_estate.name',
    descriptionKey: 'assets.categories.real_estate.description',
    itemNameKey: 'assets.categories.real_estate.itemName',
    itemNamePluralKey: 'assets.categories.real_estate.itemNamePlural',
    defaultNameKey: 'assets.categories.real_estate.defaultName',
    addLabelKey: 'assets.categories.real_estate.addLabel',
    subcategories: ['primary_home', 'rental_property', 'land', 'real_estate_other'],
    // Name stored on the Simple total of the category.
    simpleItemName: 'Real estate',
  },
  {
    id: 'investment',
    icon: 'show_chart',
    nameKey: 'assets.categories.investment.name',
    descriptionKey: 'assets.categories.investment.description',
    itemNameKey: 'assets.categories.investment.itemName',
    itemNamePluralKey: 'assets.categories.investment.itemNamePlural',
    defaultNameKey: 'assets.categories.investment.defaultName',
    addLabelKey: 'assets.categories.investment.addLabel',
    subcategories: [
      'brokerage',
      'pension',
      'bonds',
      'crypto',
      'precious_metals',
      'investment_other',
    ],
    // Name stored on the Simple total of the category.
    simpleItemName: 'Investments',
  },
  {
    id: 'cash',
    icon: 'account_balance',
    nameKey: 'assets.categories.cash.name',
    descriptionKey: 'assets.categories.cash.description',
    itemNameKey: 'assets.categories.cash.itemName',
    itemNamePluralKey: 'assets.categories.cash.itemNamePlural',
    defaultNameKey: 'assets.categories.cash.defaultName',
    addLabelKey: 'assets.categories.cash.addLabel',
    subcategories: [
      'current_account',
      'savings_account',
      'joint_account',
      'emergency_fund',
      'cash_other',
    ],
    // Name stored on the Simple total of the category.
    simpleItemName: 'Cash & savings',
  },
  {
    id: 'business',
    icon: 'business_center',
    nameKey: 'assets.categories.business.name',
    descriptionKey: 'assets.categories.business.description',
    itemNameKey: 'assets.categories.business.itemName',
    itemNamePluralKey: 'assets.categories.business.itemNamePlural',
    defaultNameKey: 'assets.categories.business.defaultName',
    addLabelKey: 'assets.categories.business.addLabel',
    subcategories: ['private_business', 'business_other'],
    // Name stored on the Simple total of the category.
    simpleItemName: 'Business',
  },
  {
    id: 'vehicle_valuable',
    icon: 'directions_car',
    nameKey: 'assets.categories.vehicle_valuable.name',
    descriptionKey: 'assets.categories.vehicle_valuable.description',
    itemNameKey: 'assets.categories.vehicle_valuable.itemName',
    itemNamePluralKey: 'assets.categories.vehicle_valuable.itemNamePlural',
    defaultNameKey: 'assets.categories.vehicle_valuable.defaultName',
    addLabelKey: 'assets.categories.vehicle_valuable.addLabel',
    subcategories: ['vehicle', 'collectible', 'valuable_property', 'vehicle_valuable_other'],
    // Name stored on the Simple total of the category.
    simpleItemName: 'Vehicles & valuables',
  },
  {
    id: 'other',
    icon: 'category',
    nameKey: 'assets.categories.other.name',
    descriptionKey: 'assets.categories.other.description',
    itemNameKey: 'assets.categories.other.itemName',
    itemNamePluralKey: 'assets.categories.other.itemNamePlural',
    defaultNameKey: 'assets.categories.other.defaultName',
    addLabelKey: 'assets.categories.other.addLabel',
    subcategories: ['other'],
    // Name stored on the Simple total of the category.
    simpleItemName: 'Other',
  },
]

export const assetCategoryIds = assetCategories.map((category) => category.id)

export function getAssetCategory(categoryId) {
  return assetCategories.find((category) => category.id === categoryId) || null
}
