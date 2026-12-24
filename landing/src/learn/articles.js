/** Editorial registry for Worthward Learn. Only categories with a published article are shown. */
export const LEARN_CATEGORIES = [
  {
    slug: 'financial-foundations',
    title: 'Financial Foundations',
    icon: 'lightbulb',
    tone: 'amber',
    description: 'Understand money, inflation, interest and the value of time.',
  },
  {
    slug: 'saving-and-budgeting',
    title: 'Saving & Budgeting',
    icon: 'savings',
    tone: 'green',
    description: 'Build healthy financial habits and make the most of your income.',
  },
  {
    slug: 'debt-and-borrowing',
    title: 'Debt & Borrowing',
    icon: 'credit_score',
    tone: 'red',
    description: 'Understand loans, mortgages and the real cost of borrowing.',
  },
  {
    slug: 'investing',
    title: 'Investing',
    icon: 'trending_up',
    tone: 'blue',
    description: 'Learn how investments work, grow and carry risk.',
  },
  {
    slug: 'retirement-and-financial-independence',
    title: 'Retirement & Financial Independence',
    icon: 'flight_takeoff',
    tone: 'purple',
    description: 'Plan for your future and understand what financial freedom means.',
  },
]

/**
 * Article URLs are `/learn/<slug>/`, without the category, so they survive reorganisation.
 *
 * Everything the SEO layer needs lives here, so a new article inherits it: `about` (topics),
 * `simulator` (name, purpose and results shown in the page), `sources` (rendered at the end of the
 * article and cited in structured data) and, only once they are real, `published` and `updated`
 * (YYYY-MM-DD, set when the article is deployed or materially revised; never invent them).
 */
export const LEARN_ARTICLES = [
  {
    slug: 'inflation',
    category: 'financial-foundations',
    title: "You're getting poorer without noticing.",
    subtitle: 'Inflation and purchasing power explained — with an interactive calculator.',
    seoTitle: 'Inflation & purchasing power: interactive inflation calculator',
    description:
      'Understand how inflation affects the real value of your savings. Explore nominal value, purchasing power and cash interest with an interactive inflation calculator.',
    intro: [
      'Your savings can grow while your purchasing power falls.',
      'Imagine checking your bank account twenty years from now and seeing a considerably larger balance. It feels like you have more money. But what if groceries, housing and everyday expenses have become even more expensive?',
      'You might be able to buy less than you can today, despite having more money in your account.',
      'That is the difference between nominal value and purchasing power.',
    ],
    about: ['Inflation', 'Purchasing power', 'Real interest rate'],
    simulator: {
      name: 'Interactive inflation calculator',
      purpose: 'Compare a cash balance with its purchasing power in today’s money.',
      outputs: [
        'the final cash balance',
        'its value in today’s money',
        'the purchasing power lost or gained',
        'the real annual return',
      ],
    },
    sources: [
      {
        label: 'World Bank — annual consumer price inflation by country',
        href: 'https://data.worldbank.org/indicator/FP.CPI.TOTL.ZG',
      },
      {
        label: 'IMF — A history of inflation',
        href: 'https://www.imf.org/en/publications/fandd/issues/2023/12/history-inflation-lessons-ari-ratnovski',
      },
    ],
  },
  {
    slug: 'mortgage-amortization',
    category: 'debt-and-borrowing',
    title: 'Where does your mortgage payment actually go?',
    subtitle: 'Mortgage amortization explained — principal, interest and your monthly payment.',
    seoTitle: 'Mortgage amortization: how your payments work',
    description:
      'Understand how principal and interest change over a fixed-rate mortgage. Explore monthly payments, outstanding debt and total interest with an interactive amortization calculator.',
    intro: [
      'Imagine paying 1,000 every month towards your mortgage.',
      'After a year, you have paid 12,000. Yet when you check your outstanding balance, your debt may have decreased by much less.',
      'Where did the rest of the money go?',
      'The answer lies in how your mortgage payments are divided between borrowing costs and repayment of the debt itself.',
    ],
    about: ['Mortgage amortization', 'Principal and interest', 'Fixed-rate mortgage'],
    simulator: {
      name: 'Mortgage amortization calculator',
      purpose: 'Follow a fixed-rate mortgage from the first payment to the last.',
      outputs: [
        'the monthly instalment',
        'total interest',
        'total principal and interest paid',
        'the outstanding balance over time',
        'the split of each payment between principal and interest',
      ],
    },
    sources: [
      {
        label: 'Consumer Financial Protection Bureau (US) — How does paying down a mortgage work?',
        href: 'https://www.consumerfinance.gov/ask-cfpb/how-does-paying-down-a-mortgage-work-en-1943/',
      },
    ],
  },
  {
    slug: 'mortgage-early-repayment',
    category: 'debt-and-borrowing',
    title: 'Pay less every month or get out of debt sooner?',
    subtitle:
      'Early mortgage repayment explained — lower monthly payment versus shorter loan term.',
    seoTitle: 'Early mortgage repayment: lower payment or shorter term?',
    description:
      'Compare reducing monthly payments with shortening a mortgage term after a lump-sum overpayment. Explore interest savings, remaining duration and monthly cash flow.',
    intro: [
      'You have saved 20,000 and are considering using it to repay part of your mortgage.',
      'Would you use that payment to reduce your monthly instalment, or would you keep paying the same amount and finish your mortgage sooner?',
      'The same 20,000 can produce two very different outcomes.',
      'One creates more room in your monthly budget. The other can reduce the time you stay in debt.',
    ],
    about: ['Mortgage prepayment', 'Loan term', 'Interest savings'],
    simulator: {
      name: 'Early mortgage repayment calculator',
      purpose:
        'Compare the original mortgage with a lower payment or a shorter term after a one-off repayment.',
      outputs: [
        'the balance after the repayment',
        'the monthly payment',
        'the remaining repayment period',
        'remaining interest and interest saved',
        'the monthly cash-flow improvement',
      ],
    },
    sources: [
      {
        label: 'Financial Consumer Agency of Canada — Mortgage prepayment penalties',
        href: 'https://www.canada.ca/en/financial-consumer-agency/services/mortgages/reduce-prepayment-penalties.html',
        note: 'its rules are specific to Canada',
      },
    ],
  },
  {
    slug: 'stocks-vs-bonds',
    category: 'investing',
    title: 'Own a business or lend it money?',
    subtitle:
      'Stocks vs bonds explained — how prices, dividends, coupons and reinvestment shape returns.',
    seoTitle: 'Stocks vs bonds: how returns really work',
    description:
      'Understand how stocks and bonds generate returns from prices, dividends, coupons and reinvestment. Compare both investment mechanisms interactively.',
    intro: [
      'When you buy a stock, you become an owner.',
      'When you buy a bond, you become a lender.',
      'This simple difference changes almost everything about how these two investments work: where returns come from, how income is generated, and what happens if the organisation behind them runs into trouble.',
    ],
    about: ['Stocks', 'Bonds', 'Investment returns', 'Reinvestment'],
    simulator: {
      name: 'Stocks vs bonds return simulator',
      purpose:
        'Compare how coupons, dividends, price growth and reinvestment shape the value of a hypothetical investment.',
      outputs: [
        'the final bond and stock values',
        'annualized total returns',
        'a breakdown of each final value',
      ],
    },
    sources: [
      {
        label: 'Investor.gov — Stocks',
        href: 'https://www.investor.gov/introduction-investing/investing-basics/investment-products/stocks',
      },
      {
        label: 'Investor.gov — Bonds',
        href: 'https://www.investor.gov/introduction-investing/investing-basics/investment-products/bonds-or-fixed-income-products/bonds',
      },
    ],
  },
  {
    slug: 'bond-prices-interest-rates',
    category: 'investing',
    title: 'Why do bonds lose value when interest rates rise?',
    subtitle:
      'Bond pricing, coupon rates and yield to maturity explained — with an interactive simulator.',
    seoTitle: 'Bond prices and interest rates: why they move in opposite directions',
    description:
      'Understand bond prices, coupon rates, current yield and yield to maturity. Explore how changes in required yields affect a fixed-coupon bond’s theoretical price.',
    intro: [
      'Imagine buying a bond with a 4% annual coupon.',
      'A year later, market yields have risen to 6%.',
      'Your bond still promises the same coupon payments. So why might somebody offer considerably less than you originally paid for it?',
      'The answer reveals one of the most important relationships in fixed-income investing.',
    ],
    about: ['Bond pricing', 'Interest rates', 'Yield to maturity'],
    simulator: {
      name: 'Bond price and interest rate simulator',
      purpose:
        'See how the required market yield changes the theoretical price of a fixed-coupon bond.',
      outputs: [
        'the theoretical price',
        'the difference from face value',
        'current yield and modeled yield to maturity',
        'the price at different required yields',
      ],
    },
    sources: [
      {
        label: 'Investor.gov — Investor bulletin on interest-rate risk',
        href: 'https://www.investor.gov/introduction-investing/general-resources/news-alerts/alerts-bulletins/investor-bulletins-86',
      },
    ],
  },
  {
    slug: 'compound-interest',
    category: 'financial-foundations',
    title: 'Money makes money. And then it makes more.',
    subtitle: 'Compound interest explained — with an interactive calculator.',
    seoTitle: 'Compound interest calculator: how time grows your money',
    description:
      'Learn how compound interest, regular contributions and time shape your savings. Compare deposits and growth with an interactive compound interest calculator.',
    intro: [
      'Imagine investing 10,000 at the age of 25 and leaving it untouched for 30 years.',
      'Someone else invests exactly the same amount at 35. They have the same starting capital and the same return, but ten fewer years for their money to grow.',
      'The difference is not talent, luck or a bigger salary. In this example, it is simply time.',
    ],
    about: ['Compound interest', 'Regular contributions', 'Investment growth'],
    simulator: {
      name: 'Interactive compound interest calculator',
      purpose: 'Compare the money contributed with a hypothetical balance over time.',
      outputs: ['the final balance', 'total contributions', 'accumulated growth'],
    },
    sources: [
      {
        label: 'Investor.gov — Compound interest',
        href: 'https://www.investor.gov/introduction-investing/investing-basics/glossary/compound-interest',
      },
      {
        label: 'Investor.gov — Compound interest calculator',
        href: 'https://www.investor.gov/financial-tools-calculators/calculators/compound-interest-calculator',
      },
    ],
  },
  {
    slug: 'pay-yourself-first',
    category: 'saving-and-budgeting',
    title: 'Pay yourself first, you idiot!',
    subtitle: 'How a savings rate and a simple habit can change your financial future.',
    seoTitle: 'Pay yourself first: savings rate and monthly savings calculator',
    description:
      'Understand the pay-yourself-first method, how to calculate a savings rate and how lifestyle inflation affects your savings. Explore a monthly savings calculator.',
    intro: [
      'Your salary arrives. The rent is paid, the bills go out, the supermarket gets its share, and your favourite subscriptions renew.',
      'Everyone gets paid. If there is anything left at the end of the month, it goes into savings.',
      'Why is your future always the last one in the queue?',
    ],
    about: ['Pay yourself first', 'Savings rate', 'Lifestyle inflation'],
    simulator: {
      name: 'Monthly savings calculator',
      purpose: 'See how a target savings rate translates into monthly and accumulated savings.',
      outputs: ['the monthly savings target', 'the annual savings target', 'accumulated savings'],
    },
    sources: [
      {
        label:
          'Consumer Financial Protection Bureau — An essential guide to building an emergency fund',
        href: 'https://www.consumerfinance.gov/an-essential-guide-to-building-an-emergency-fund/',
      },
      {
        label: 'Investor.gov — Compound interest calculator',
        href: 'https://www.investor.gov/financial-tools-calculators/calculators/compound-interest-calculator',
      },
    ],
  },
  {
    slug: '4-percent-rule',
    category: 'retirement-and-financial-independence',
    title: 'How much money do you need to never work again?',
    subtitle: 'The 4% rule, the 25x rule and financial freedom — explained.',
    seoTitle: 'The 4% rule explained: financial independence calculator',
    description:
      'Understand the 4% and 3% withdrawal rules, the 25x rule, financial independence and retirement risk. Compare portfolio targets and hypothetical withdrawal paths.',
    intro: [
      'Do you need a million to become financially independent?',
      'Imagine two people with the same investment portfolio. One spends twice as much as the other. Even with identical returns, their financial freedom may look completely different.',
      'The number that matters is not just the value of your portfolio. It is the relationship between your wealth and what your life costs.',
    ],
    about: ['4% rule', 'Financial independence', 'Sequence-of-returns risk'],
    simulator: {
      name: 'Financial independence calculator',
      purpose:
        'Compare capital targets and two hypothetical withdrawal paths with the same returns in a different order.',
      outputs: ['the capital target', 'cost-of-life coverage', 'the remaining real portfolio'],
    },
    sources: [
      {
        label: 'William P. Bengen (1994) — Determining Withdrawal Rates Using Historical Data',
        href: 'https://www.retailinvestor.org/pdf/Bengen1.pdf',
      },
      {
        label: 'AAII — Revisiting the Risks of Retirement Spending Rules',
        href: 'https://www.aaii.com/journal/article/revisiting-the-risks-of-retirement-spending-rules',
      },
    ],
  },
]

/** The simulator block of an article, for the shared simulator shell. */
export const simulatorFor = (slug) =>
  LEARN_ARTICLES.find((article) => article.slug === slug).simulator

export const articlePath = (article) => `/learn/${article.slug}/`

export function publishedCategories() {
  return LEARN_CATEGORIES.map((category) => ({
    ...category,
    articles: LEARN_ARTICLES.filter((article) => article.category === category.slug),
  })).filter((category) => category.articles.length)
}
