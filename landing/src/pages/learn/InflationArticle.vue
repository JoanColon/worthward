<template>
  <ArticleLayout :article="article" :toc="toc">
    <section id="concept">
      <h2>What is inflation?</h2>
      <p>
        Inflation is the rate at which the general price level of goods and services increases over
        time, reducing the purchasing power of money. When prices rise, the same amount of money
        usually buys fewer goods and services.
      </p>
      <p>
        Economists often measure inflation using a consumer price index (CPI). It follows the price
        of a representative basket of household purchases, from food and transport to other everyday
        expenses.
      </p>
      <p>
        But your personal experience may be different. If the things you spend most of your money on
        become particularly expensive, the pressure on your budget might be greater than the
        national average suggests.
      </p>
      <p>
        The number in your bank account is its <strong>nominal value</strong>. What that amount can
        buy is its <strong>purchasing power</strong>. Inflation changes the relationship between the
        two.
      </p>
    </section>

    <section id="why">
      <h2>Why time makes such a difference</h2>
      <p>
        A year of 3% inflation may not feel particularly dramatic. Ten years of 3% inflation tell a
        different story.
      </p>
      <p>
        Prices compound: each year’s increase builds on prices that may already be higher than the
        year before.
      </p>
      <div class="learn-example">
        <strong>Example</strong>
        <p>
          Imagine keeping 10,000 in cash for ten years without earning any interest. At a constant
          annual inflation rate of 3%, your account would still contain 10,000, but its purchasing
          power would be equivalent to about {{ exampleValue }} today.
        </p>
        <p>The money has not disappeared. What it can buy has changed.</p>
      </div>
      <p>
        To see whether a savings rate keeps up with inflation, compare a
        <strong>nominal</strong> return (what the account pays) with a <strong>real</strong> return
        (what is left after inflation, roughly the interest rate minus the inflation rate). With
        1.5% interest and 2.5% inflation, the balance grows every year while the real return is
        about {{ exampleRealReturn }}.
      </p>
      <p>
        Earning interest helps offset this effect, but it does not automatically preserve purchasing
        power. If the effective annual interest rate and inflation rate are the same, their effects
        offset each other in this simplified model. If inflation is higher, real purchasing power
        declines.
      </p>
    </section>

    <section id="history">
      <h2>Inflation through time</h2>
      <p>
        Inflation is not a constant feature of the economy. It rises and falls in response to
        changes in demand, supply, energy costs and monetary conditions.
      </p>
      <p>
        The energy shocks of the 1970s contributed to periods of high inflation. Many countries
        subsequently experienced lower inflation before renewed pressure in 2021–2022, when supply
        disruptions, shifts in demand and energy prices affected household budgets again.
      </p>
      <p>
        There is also an important distinction between falling inflation and falling prices. If
        inflation drops from 8% to 2%, prices are generally still rising, just more slowly. They
        have not automatically returned to their previous levels.
      </p>
      <p>
        For historical context, see
        <a
          class="learn-link"
          :href="article.sources[1].href"
          target="_blank"
          rel="noopener noreferrer"
          >the IMF’s analysis of inflation history</a
        >.
      </p>
      <h3>What is average inflation?</h3>
      <p>
        There is no single average inflation rate that applies to everyone. It depends on the
        country, the period and how the rate is calculated.
      </p>
      <p>
        If a basket that costs 100 today costs 125 ten years later, its price has risen by 25%
        overall. The equivalent compounded annual inflation rate is about 2.26%.
      </p>
      <p>
        A historical average can provide context for a long-term scenario, but it does not predict
        the future. You can compare annual inflation figures across countries in the
        <a
          class="learn-link"
          :href="article.sources[0].href"
          target="_blank"
          rel="noopener noreferrer"
          >World Bank’s consumer price inflation data</a
        >.
      </p>
    </section>

    <section id="implications">
      <h2>What this means for your finances</h2>
      <dl class="learn-implications">
        <div>
          <dt>Savings</dt>
          <dd>
            Cash can provide liquidity and stability in nominal terms even when its purchasing power
            declines.
          </dd>
        </div>
        <div>
          <dt>Income</dt>
          <dd>
            A pay rise does not necessarily mean greater purchasing power if prices are rising
            faster.
          </dd>
        </div>
        <div>
          <dt>Debt</dt>
          <dd>
            Inflation can reduce the real value of a fixed nominal debt, but affordable payments
            still depend on income, borrowing terms and cash flow.
          </dd>
        </div>
        <div>
          <dt>Investments</dt>
          <dd>Nominal returns and returns after inflation are not the same thing.</dd>
        </div>
      </dl>
      <p>
        The number alone does not tell the whole story. To understand how your finances may evolve,
        you also need to know what those numbers represent in today’s money.
      </p>
    </section>

    <template #model>
      <InflationSimulator />
    </template>
  </ArticleLayout>
</template>

<script setup>
import ArticleLayout from '../../components/learn/ArticleLayout.vue'
import InflationSimulator from '../../components/learn/InflationSimulator.vue'
import { LEARN_ARTICLES } from '../../learn/articles.js'
import { formatAmount, formatPercent, runScenario } from '../../learn/inflationSimulator.js'

const article = LEARN_ARTICLES.find(({ slug }) => slug === 'inflation')
const toc = [
  { id: 'concept', label: 'What is inflation?' },
  { id: 'why', label: 'Why time matters' },
  { id: 'history', label: 'Inflation through time' },
  { id: 'implications', label: 'Your finances' },
  { id: 'simulator', label: 'Try the model' },
]

const example = runScenario({ initialCash: 10000, inflationRate: 3, interestRate: 0, years: 10 })
const exampleRealReturn = formatPercent(
  runScenario({ initialCash: 100, inflationRate: 2.5, interestRate: 1.5, years: 1 })
    .realAnnualReturn,
)
const exampleValue = formatAmount(example.finalPurchasingPower)
</script>
