import LandingPage from '../pages/LandingPage.vue'
import ContentPage from '../pages/ContentPage.vue'
import LegalPage from '../pages/LegalPage.vue'
import LearnIndexPage from '../pages/learn/LearnIndexPage.vue'
import InflationArticle from '../pages/learn/InflationArticle.vue'
import AmortizationArticle from '../pages/learn/AmortizationArticle.vue'
import EarlyRepaymentArticle from '../pages/learn/EarlyRepaymentArticle.vue'
import StocksVsBondsArticle from '../pages/learn/StocksVsBondsArticle.vue'
import BondPricesArticle from '../pages/learn/BondPricesArticle.vue'
import CompoundInterestArticle from '../pages/learn/CompoundInterestArticle.vue'
import PayYourselfFirstArticle from '../pages/learn/PayYourselfFirstArticle.vue'
import FourPercentRuleArticle from '../pages/learn/FourPercentRuleArticle.vue'

export const routes = [
  { path: '/', component: LandingPage },
  { path: '/how-to/', component: ContentPage, props: { section: 'how-to' } },
  { path: '/learn/', component: LearnIndexPage },
  { path: '/learn/inflation/', component: InflationArticle },
  { path: '/learn/mortgage-amortization/', component: AmortizationArticle },
  { path: '/learn/mortgage-early-repayment/', component: EarlyRepaymentArticle },
  { path: '/learn/stocks-vs-bonds/', component: StocksVsBondsArticle },
  { path: '/learn/bond-prices-interest-rates/', component: BondPricesArticle },
  { path: '/learn/compound-interest/', component: CompoundInterestArticle },
  { path: '/learn/pay-yourself-first/', component: PayYourselfFirstArticle },
  { path: '/learn/4-percent-rule/', component: FourPercentRuleArticle },
  { path: '/pricing/', component: ContentPage, props: { section: 'pricing' } },
  {
    path: '/how-to/getting-started/',
    component: ContentPage,
    props: { section: 'getting-started' },
  },
  { path: '/privacy/', component: LegalPage, props: { pageType: 'privacy' } },
  { path: '/terms/', component: LegalPage, props: { pageType: 'terms' } },
]
