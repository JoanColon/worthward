<template>
  <ArticleLayout :article="article" :toc="toc">
    <section id="concept">
      <h2>What happens when you make a payment?</h2>
      <p>
        Mortgage amortization is the gradual repayment of a loan through scheduled instalments, each
        covering interest and part of the principal, until the balance reaches zero. Each scheduled
        instalment on a typical repayment mortgage contains two parts.
      </p>
      <p>
        <strong>Interest</strong> is the cost of borrowing the money. <strong>Principal</strong> is
        the portion that actually reduces the amount you owe.
      </p>
      <p>
        Under the French amortization method, also called a level-payment or constant-instalment
        method, the combined principal-and-interest payment stays broadly the same while the
        interest rate and loan term remain unchanged.
      </p>
      <p>What changes is its composition.</p>
      <p>
        At the beginning, your outstanding balance is at its highest, so more interest is charged
        than later in the loan. As you repay the principal, interest costs decline, leaving more of
        each regular payment available to reduce the remaining debt.
      </p>
      <p>By the end, most of the final instalments may be going toward principal.</p>
    </section>

    <section id="composition">
      <h2>Why the same payment works differently over time</h2>
      <p>
        Imagine borrowing 200,000 at a fixed nominal annual interest rate of 3.5%, with a repayment
        period of 25 years.
      </p>
      <div class="learn-example">
        <strong>Example</strong>
        <p>
          Your regular monthly principal-and-interest payment is approximately
          {{ example.payment }}.
        </p>
        <p>In the first month:</p>
        <ul>
          <li>Interest: approximately {{ example.interest }}.</li>
          <li>Principal repaid: approximately {{ example.principal }}.</li>
        </ul>
        <p>
          Both amounts are part of the same payment. But only the principal reduces your mortgage
          balance.
        </p>
      </div>
      <p>
        The level payment is calculated so that, with interest charged each month on the remaining
        balance, the loan reaches exactly zero at the end of the term.
      </p>
      <p>
        In this model, the interest charged each month is based on the opening balance multiplied by
        the nominal annual interest rate divided by twelve. The remainder of the instalment reduces
        principal.
      </p>
      <p>
        As that balance becomes smaller, there is less interest to pay. That is why the same regular
        monthly instalment can repay more debt near the end of the mortgage than it did at the
        beginning.
      </p>
      <p>
        For more background, see the
        <a
          class="learn-link"
          :href="article.sources[0].href"
          target="_blank"
          rel="noopener noreferrer"
          >Consumer Financial Protection Bureau’s explanation of repayment mortgages</a
        >.
      </p>
    </section>

    <section id="context">
      <h2>The trade-off between monthly payments and total cost</h2>
      <p>
        A longer repayment period can make a mortgage feel more affordable because the required
        monthly instalment is lower.
      </p>
      <p>
        But with the same borrowed amount and the same positive interest rate, the balance remains
        outstanding for longer. That generally means paying more interest over the life of the loan.
      </p>
      <p>
        A shorter term normally produces the opposite result: higher monthly payments and lower
        total interest.
      </p>
      <div class="learn-example">
        <strong>Example</strong>
        <p>
          Borrowing 200,000 at 3.5%: over 15 years the instalment is about
          {{ terms.short.payment }} and total interest about {{ terms.short.interest }}. Over 30
          years the instalment falls to about {{ terms.long.payment }}, but total interest rises to
          about {{ terms.long.interest }}.
        </p>
      </div>
      <p>
        Neither figure tells the whole story on its own. The monthly instalment describes a
        cash-flow commitment. Total interest describes the modeled cost of borrowing over time.
      </p>
      <p>
        Real mortgage contracts also vary. Some interest rates reset, and different payment
        frequencies or compounding conventions may apply. The model uses a fixed nominal annual
        interest rate divided by twelve; a quoted APR may include other costs and is not necessarily
        the appropriate input.
      </p>
    </section>

    <section id="implications">
      <h2>What this means for your finances</h2>
      <dl class="learn-implications">
        <div>
          <dt>Cash flow</dt>
          <dd>
            The full principal-and-interest instalment reduces the cash available in your monthly
            budget. Taxes, insurance and maintenance can add to housing costs separately.
          </dd>
        </div>
        <div>
          <dt>Debt</dt>
          <dd>Only principal repayment reduces the outstanding liability.</dd>
        </div>
        <div>
          <dt>Net worth</dt>
          <dd>
            Abstracting from fees and changes in property value, principal repayment reduces both
            cash and debt by the same amount, while interest reduces net assets. As the debt falls,
            your equity in the property increases, assuming its value is unchanged.
          </dd>
        </div>
        <div>
          <dt>Long-term cost</dt>
          <dd>A small monthly payment is not necessarily a low-cost mortgage.</dd>
        </div>
      </dl>
      <p>
        Understanding the split is what connects a mortgage payment to both your monthly budget and
        the evolution of your financial position.
      </p>
    </section>

    <template #model>
      <AmortizationSimulator />
    </template>
  </ArticleLayout>
</template>

<script setup>
import ArticleLayout from '../../components/learn/ArticleLayout.vue'
import AmortizationSimulator from '../../components/learn/AmortizationSimulator.vue'
import { LEARN_ARTICLES } from '../../learn/articles.js'
import { LOAN_FIELDS, runAmortization } from '../../learn/mortgageSimulator.js'
import { defaultValues, formatAmount, formatMoney } from '../../learn/simulator.js'

const article = LEARN_ARTICLES.find(({ slug }) => slug === 'mortgage-amortization')
const toc = [
  { id: 'concept', label: 'Your monthly payment' },
  { id: 'composition', label: 'Payment composition' },
  { id: 'context', label: 'Payment and total cost' },
  { id: 'implications', label: 'Your finances' },
  { id: 'simulator', label: 'Try the model' },
]

const { monthlyPayment, schedule } = runAmortization(defaultValues(LOAN_FIELDS))
const term = (years) => {
  const result = runAmortization({ ...defaultValues(LOAN_FIELDS), years })
  return {
    payment: formatMoney(result.monthlyPayment),
    interest: formatAmount(result.totalInterest),
  }
}
const terms = { short: term(15), long: term(30) }
const example = {
  payment: formatMoney(monthlyPayment),
  interest: formatMoney(schedule[0].interest),
  principal: formatMoney(schedule[0].principal),
}
</script>
