<template>
  <ArticleLayout :article="article" :toc="toc">
    <section id="concept">
      <h2>Ownership versus lending</h2>
      <p>
        A stock (or share) is an ownership interest in a company. A bond is a loan to an issuer,
        such as a company or a government, which pays interest and repays its face value at
        maturity.
      </p>
      <p>Imagine a company that needs money to expand.</p>
      <p>
        It could sell shares, giving investors an ownership interest in the business. Alternatively,
        it could borrow money by issuing bonds.
      </p>
      <p>
        As a shareholder, the value of your investment depends on what the market is willing to pay
        for your share of the company. You may also receive dividends if the company decides to
        distribute cash.
      </p>
      <p>
        As a bondholder, you are a creditor. A conventional fixed-coupon bond sets out a schedule of
        coupon payments and a face value to be repaid at maturity, subject to the issuer meeting
        those obligations.
      </p>
      <p>
        The relationships are different. If a company struggles financially, payments to bondholders
        and shareholders are not treated in the same way. Creditors typically rank ahead of common
        shareholders in liquidation, although that does not make repayment certain.
      </p>
    </section>

    <section id="returns">
      <h2>Where your returns come from</h2>
      <div class="learn-example">
        <strong>Example</strong>
        <p>
          Suppose you invest 10,000 in a bond with a fixed annual coupon of 4%, purchased at face
          value.
        </p>
        <p>
          It is scheduled to pay 400 a year and return its face value when it matures, assuming the
          issuer performs as agreed. If you sell the bond before maturity, its market price may
          differ from the original purchase price.
        </p>
      </div>
      <p>With shares, the picture is different.</p>
      <p>
        A shareholding initially worth 10,000 might generate 300 in dividends in a year under a 3%
        dividend yield assumption, but the company’s share price may rise or fall. Dividends may
        also increase, decrease or stop.
      </p>
      <p>
        That is why comparing a coupon rate with a dividend yield does not tell you which investment
        has produced a greater total return. You also need to consider changes in value and any
        income received.
      </p>
    </section>

    <section id="reinvestment">
      <h2>What happens when you reinvest the income?</h2>
      <p>
        Suppose you receive 400 in bond coupons. You might keep that money as uninvested cash, or
        reinvest it at a different interest rate.
      </p>
      <p>
        The same applies to dividends. Keeping a dividend as cash and using it to acquire more
        shares have different consequences. The additional shares can generate further dividends,
        but they are also exposed to market price changes.
      </p>
      <p>
        This is how compounding works: previous earnings become part of the capital that may produce
        future returns.
      </p>
      <p class="learn-example">
        <strong>Example</strong>
        In a simplified example, 10,000 growing at a constant compounded rate of 5% for twenty years
        reaches approximately {{ compounded }}.
      </p>
      <p>
        It does not matter whether the mathematical compounding assumption is labelled “bond” or
        “stock”. If the effective assumptions are identical, the result can be identical. Their
        actual risks, however, are not identical.
      </p>
    </section>

    <section id="implications">
      <h2>What this means for your finances</h2>
      <dl class="learn-implications">
        <div>
          <dt>Income</dt>
          <dd>
            Fixed coupons are contractual payments; company dividends are generally discretionary.
          </dd>
        </div>
        <div>
          <dt>Capital value</dt>
          <dd>
            Shares can rise or fall in value. Fixed-coupon bond prices also change when traded
            before maturity.
          </dd>
        </div>
        <div>
          <dt>Risk</dt>
          <dd>
            Both assets involve uncertainty, including the possibility of loss. Bonds have often
            been less volatile than shares because their payments are contractual, but that is not a
            rule: long-term bonds can fall sharply when yields rise. Credit, interest-rate,
            inflation and liquidity risk can all matter.
          </dd>
        </div>
        <div>
          <dt>Time and compounding</dt>
          <dd>
            Reinvestment can materially change the accumulated outcome, but future reinvestment
            rates and share returns are uncertain.
          </dd>
        </div>
        <div>
          <dt>Inflation</dt>
          <dd>
            A higher nominal final balance does not automatically translate into a corresponding
            increase in purchasing power.
          </dd>
        </div>
      </dl>
      <p>
        Stocks and bonds can also be accessed through funds, which may have different
        characteristics and costs from a single share or bond. See the independent educational
        guides to
        <a
          class="learn-link"
          :href="article.sources[0].href"
          target="_blank"
          rel="noopener noreferrer"
          >stocks</a
        >
        and
        <a
          class="learn-link"
          :href="article.sources[1].href"
          target="_blank"
          rel="noopener noreferrer"
          >bonds</a
        >.
      </p>
      <p>
        What matters for this experiment is not predicting which investment will outperform. It is
        understanding how the different sources of return contribute to the final outcome.
      </p>
    </section>

    <template #model>
      <StocksVsBondsSimulator />
    </template>
  </ArticleLayout>
</template>

<script setup>
import ArticleLayout from '../../components/learn/ArticleLayout.vue'
import StocksVsBondsSimulator from '../../components/learn/StocksVsBondsSimulator.vue'
import { LEARN_ARTICLES } from '../../learn/articles.js'
import { EQUAL_RETURN, comparisonFields, runComparison } from '../../learn/investmentSimulator.js'
import { defaultValues, formatAmount } from '../../learn/simulator.js'

const article = LEARN_ARTICLES.find(({ slug }) => slug === 'stocks-vs-bonds')
const toc = [
  { id: 'concept', label: 'Ownership and lending' },
  { id: 'returns', label: 'Sources of return' },
  { id: 'reinvestment', label: 'Reinvestment' },
  { id: 'implications', label: 'Your finances' },
  { id: 'simulator', label: 'Try the model' },
]

const compounded = formatAmount(
  runComparison(
    { ...defaultValues(comparisonFields()), ...EQUAL_RETURN.values },
    EQUAL_RETURN.reinvestment,
  ).bond.finalValue,
)
</script>
