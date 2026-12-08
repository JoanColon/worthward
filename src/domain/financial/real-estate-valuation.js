import { calculateAnniversaryRealEstateValuation } from '../../../functions/shared/assets/real-estate.js'
import { dateInFinancialTimeZone } from '../../../functions/shared/core/dates.js'

export function annualRealEstateValue(model, asOfDate = dateInFinancialTimeZone()) {
  return calculateAnniversaryRealEstateValuation(model, asOfDate)
}
