<template>
  <ArticleLayout :article="article" :toc="toc">
    <section id="concept">
      <h2>What an early repayment changes</h2>
      <p>
        An early mortgage repayment, or prepayment, is an additional payment towards the outstanding
        principal, made before it is due under the original schedule.
      </p>
      <p>
        When you make a regular mortgage payment, part of it covers interest and the rest reduces
        the outstanding principal.
      </p>
      <p>
        A lump-sum repayment is different. In this model, the additional payment goes directly
        toward the remaining principal.
      </p>
      <p>That immediately reduces the balance on which future interest is charged.</p>
      <p>
        Depending on the mortgage agreement, a lender may offer different ways to adjust the
        remaining schedule. Here, we compare two common possibilities under the same fixed-rate
        assumptions.
      </p>
    </section>

    <section id="options">
      <h2>The same repayment, two different paths</h2>
      <p>
        <strong>Option 1 — Reduce monthly payments.</strong> Recalculate the instalment based on the
        lower outstanding balance and the original remaining term. The regular payment becomes
        smaller, creating additional monthly cash flow. The contractual end date is intended to
        remain the same.
      </p>
      <p>
        <strong>Option 2 — Shorten the mortgage term.</strong> Keep the original regular monthly
        payment. Since interest charges are now calculated on a smaller balance, more of each
        payment can repay principal, and the mortgage finishes sooner.
      </p>
      <p>
        In the simplified model, with the same positive fixed interest rate and no charges,
        shortening the term generally saves more interest than reducing payments. The two options
        nevertheless serve different purposes.
      </p>
    </section>

    <section id="example">
      <h2>Let’s put some numbers on it</h2>
      <p>
        Imagine a mortgage of 200,000 at 3.5% over 25 years. Five years into the mortgage, you
        decide to make an additional payment of 20,000.
      </p>
      <div class="learn-example">
        <strong>Example</strong>
        <p>
          At that point, the outstanding mortgage balance has fallen to approximately
          {{ example.before }}. After the extra repayment, it becomes approximately
          {{ example.after }}.
        </p>
        <p>Here is what the two paths look like in the model:</p>
        <ul>
          <li>
            Reducing the monthly payment takes the regular instalment from {{ example.payment }} to
            {{ example.lowerPayment }}, creating about {{ example.improvement }} of additional
            monthly cash flow and saving about {{ example.lowerInterestSaved }} in interest.
          </li>
          <li>
            Keeping the original instalment shortens the remaining repayment period from about
            twenty years to sixteen years and ten months, saving about
            {{ example.shorterInterestSaved }} in interest.
          </li>
        </ul>
      </div>
      <p>
        The original lump sum is identical. What changes is the way the remaining mortgage is
        repaid.
      </p>
    </section>

    <section id="timing">
      <h2>Why timing and liquidity matter</h2>
      <p>
        An earlier lump-sum repayment generally gives the reduction in principal more time to reduce
        future interest, provided the same positive interest rate and other assumptions apply.
      </p>
      <p>But interest savings are only one part of the picture.</p>
      <p>
        Money used to repay debt is no longer available as liquid cash. If you have other expenses
        or financial commitments, the reduction in your savings may matter just as much as the
        reduction in debt.
      </p>
      <p>
        And each mortgage agreement can have different rules. Some lenders limit additional
        repayments, impose charges or require a specific arrangement to change monthly payments. The
        <a
          class="learn-link"
          :href="article.sources[0].href"
          target="_blank"
          rel="noopener noreferrer"
          >Financial Consumer Agency of Canada’s overview of prepayment conditions</a
        >
        illustrates why checking the contract matters; these specific rules are not universal.
      </p>
    </section>

    <section id="implications">
      <h2>What this means for your finances</h2>
      <dl class="learn-implications">
        <div>
          <dt>Monthly flexibility</dt>
          <dd>Reducing the required instalment releases cash sooner.</dd>
        </div>
        <div>
          <dt>Interest expense</dt>
          <dd>
            Shortening the term can reduce the total remaining interest by a larger amount under the
            model assumptions.
          </dd>
        </div>
        <div>
          <dt>Liquidity</dt>
          <dd>Both options use the same amount of cash immediately.</dd>
        </div>
        <div>
          <dt>Net worth</dt>
          <dd>
            Before fees, using cash to repay principal reduces assets and liabilities equally at the
            moment of payment.
          </dd>
        </div>
        <div>
          <dt>Other uses of money</dt>
          <dd>
            The model does not measure what would happen if the lump sum or future cash-flow savings
            were invested elsewhere.
          </dd>
        </div>
      </dl>
      <p>
        The question is not simply which option saves more interest. It is also about when the
        benefit arrives, what it means for your cash flow and what other options become unavailable.
      </p>
    </section>

    <template #model>
      <EarlyRepaymentSimulator />
    </template>
  </ArticleLayout>
</template>

<script setup>
import ArticleLayout from '../../components/learn/ArticleLayout.vue'
import EarlyRepaymentSimulator from '../../components/learn/EarlyRepaymentSimulator.vue'
import { LEARN_ARTICLES } from '../../learn/articles.js'
import { earlyRepaymentFields, runEarlyRepayment } from '../../learn/mortgageSimulator.js'
import { defaultValues, formatAmount, formatMoney } from '../../learn/simulator.js'

const article = LEARN_ARTICLES.find(({ slug }) => slug === 'mortgage-early-repayment')
const toc = [
  { id: 'concept', label: 'What changes' },
  { id: 'options', label: 'Two paths' },
  { id: 'example', label: 'The numbers' },
  { id: 'timing', label: 'Timing and liquidity' },
  { id: 'implications', label: 'Your finances' },
  { id: 'simulator', label: 'Try the model' },
]

const result = runEarlyRepayment(defaultValues(earlyRepaymentFields()))
const example = {
  before: formatAmount(result.balanceBeforeRepayment),
  after: formatAmount(result.balanceAfterRepayment),
  payment: formatMoney(result.monthlyPayment),
  lowerPayment: formatMoney(result.lower.monthlyPayment),
  improvement: formatAmount(result.lower.cashFlowImprovement),
  lowerInterestSaved: formatAmount(result.lower.interestSaved),
  shorterInterestSaved: formatAmount(result.shorter.interestSaved),
}
</script>
