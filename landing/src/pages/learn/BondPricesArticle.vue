<template>
  <ArticleLayout :article="article" :toc="toc">
    <section id="concept">
      <h2>What a bond promises — and what the market values</h2>
      <p>
        A conventional fixed-coupon bond promises a series of future interest payments and repayment
        of its face value at maturity.
      </p>
      <p>The coupon is fixed. The market price does not have to be.</p>
      <p>
        Bond prices and market interest rates move in opposite directions: when the yield investors
        require rises, the price of an existing fixed-coupon bond generally falls, and when it
        falls, the price generally rises.
      </p>
      <p>
        Imagine two otherwise comparable bonds in the market. One pays a fixed 4% coupon on its face
        value, while another offers a 6% coupon and trades at face value.
      </p>
      <p>
        If the older bond offers smaller coupon payments, an investor may only be willing to buy it
        at a lower price. The discount changes the return that its future payments imply at the
        price paid.
      </p>
      <p>
        When required market yields fall, the relationship generally works in the opposite
        direction: existing fixed payments become more valuable.
      </p>
    </section>

    <section id="yields">
      <h2>Three different meanings of yield</h2>
      <p>
        These terms can be easy to confuse because all are expressed as percentages. But they answer
        different questions.
      </p>
      <dl class="learn-implications">
        <div>
          <dt>Coupon rate</dt>
          <dd>
            How much annual contractual interest does the bond pay relative to its face value? A 4%
            coupon on a face value of 10,000 produces 400 per year.
          </dd>
        </div>
        <div>
          <dt>Current yield</dt>
          <dd>
            How much annual coupon income does that bond provide relative to its market price? If
            the price falls to about {{ examplePrice }}, the same 400 coupon corresponds to a
            current yield of approximately {{ exampleCurrentYield }}. This excludes the gain or loss
            between the purchase price and repayment at maturity.
          </dd>
        </div>
        <div>
          <dt>Yield to maturity (YTM)</dt>
          <dd>
            What annual discount rate makes the present value of the remaining scheduled coupons and
            face value equal to the bond’s price? This gives a modeled annual return measure under
            the stated assumptions, but the realised return can differ, including because of
            reinvestment rates, default or an early sale.
          </dd>
        </div>
      </dl>
      <p>
        The simulator calculates the theoretical price by discounting each expected payment at the
        required market yield.
      </p>
    </section>

    <section id="maturity">
      <h2>Why the remaining term matters</h2>
      <p>
        Consider three bonds, all with face value of 10,000, annual coupons of 4% and the same
        required market yield of 6%.
      </p>
      <table class="sim-table">
        <thead>
          <tr>
            <th scope="col">Remaining maturity</th>
            <th scope="col">Theoretical price</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in maturityRows" :key="row.years">
            <th scope="row">{{ row.years }} years</th>
            <td>{{ row.price }}</td>
          </tr>
        </tbody>
      </table>
      <p>
        The same change from a 4% required yield to a 6% required yield produces very different
        price movements.
      </p>
      <p>
        More of the long-maturity bond’s cash flows are further in the future, making the present
        valuation more sensitive to the assumed discount rate, all else being equal.
      </p>
      <p>
        Maturity is the final date of repayment. Duration is a distinct concept measuring the timing
        of cash flows and sensitivity to changes in yields. Coupon size, yield, and payment
        structure also matter.
      </p>
      <p>
        For a deeper explanation, see
        <a
          class="learn-link"
          :href="article.sources[0].href"
          target="_blank"
          rel="noopener noreferrer"
          >the SEC’s investor bulletin on interest-rate risk</a
        >.
      </p>
    </section>

    <section id="implications">
      <h2>What this means for your finances</h2>
      <dl class="learn-implications">
        <div>
          <dt>Holding to maturity</dt>
          <dd>
            Market price changes do not alter the stipulated fixed coupons or face value, but actual
            payments depend on the issuer performing.
          </dd>
        </div>
        <div>
          <dt>Selling early</dt>
          <dd>
            The market price at the time of sale may be higher or lower than the amount you paid.
          </dd>
        </div>
        <div>
          <dt>Interest-rate risk</dt>
          <dd>
            The valuation of existing fixed cash flows is sensitive to changes in required yields.
          </dd>
        </div>
        <div>
          <dt>Other risks</dt>
          <dd>
            Credit events and liquidity conditions affect actual bond prices. The simple valuation
            model assumes scheduled payments occur.
          </dd>
        </div>
        <div>
          <dt>Bond funds</dt>
          <dd>
            A fund can continually buy and sell bonds and may not have one maturity date or a fixed
            redemption at face value.
          </dd>
        </div>
      </dl>
      <p>
        A fixed coupon does not mean a fixed market value. Understanding that distinction is the
        first step towards understanding how fixed-income investments behave.
      </p>
    </section>

    <template #model>
      <BondPriceSimulator />
    </template>
  </ArticleLayout>
</template>

<script setup>
import ArticleLayout from '../../components/learn/ArticleLayout.vue'
import BondPriceSimulator from '../../components/learn/BondPriceSimulator.vue'
import { LEARN_ARTICLES } from '../../learn/articles.js'
import { PRICING_FIELDS, runPricing } from '../../learn/investmentSimulator.js'
import { defaultValues, formatAmount } from '../../learn/simulator.js'

const article = LEARN_ARTICLES.find(({ slug }) => slug === 'bond-prices-interest-rates')
const toc = [
  { id: 'concept', label: 'Promise and price' },
  { id: 'yields', label: 'Three yields' },
  { id: 'maturity', label: 'Remaining term' },
  { id: 'implications', label: 'Your finances' },
  { id: 'simulator', label: 'Try the model' },
]

const example = runPricing(defaultValues(PRICING_FIELDS))
const examplePrice = formatAmount(example.marketPrice)
const exampleCurrentYield = `${example.currentYield.toFixed(2)}%`
const maturityRows = [2, 10, 20].map((years) => ({
  years,
  price: formatAmount(runPricing({ ...defaultValues(PRICING_FIELDS), years }).marketPrice),
}))
</script>
