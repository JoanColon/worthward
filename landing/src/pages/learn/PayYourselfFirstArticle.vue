<template>
  <ArticleLayout :article="article" :toc="toc">
    <section id="concept">
      <h2>What does paying yourself first mean?</h2>
      <p>
        Paying yourself first means making a deliberate provision for savings when income arrives,
        rather than treating savings as an accidental remainder after spending.
      </p>
      <p>
        It is a budgeting method: choose a sustainable amount, give it a purpose and keep spending
        within what remains. It must still respect essential bills and obligations.
      </p>
    </section>
    <section id="rate">
      <h2>The number that matters: your savings rate</h2>
      <p>The savings rate is the proportion of disposable income set aside over a period.</p>
      <div class="learn-example">
        <strong>Example</strong>
        <p>
          If you receive 2,500 after tax and spend 2,125, savings capacity is 375, or 15%.
          Transferring 375 does not create that surplus if unpaid bills remain: the budget still has
          to balance.
        </p>
      </div>
      <p>
        No universal savings rate fits every household. Essential spending, income stability and
        commitments affect what is realistic.
      </p>
    </section>
    <section id="lifestyle">
      <h2>The trap of earning more</h2>
      <p>
        If monthly income rises by 300 and spending rises by the same amount, savings capacity has
        not improved. This is often called lifestyle inflation, although spending more may be a
        deliberate choice.
      </p>
    </section>
    <section id="purpose">
      <h2>Give your savings a purpose</h2>
      <p>
        Planned expenses, emergency reserves and long-term investments are different. A transfer
        between your own accounts is not consumption, and a savings contribution is not
        automatically an investment return.
      </p>
      <p>
        If income barely covers essentials, a smaller target—or no positive target for now—can be
        realistic. This is a habit, not a judgement.
      </p>
    </section>
    <template #model><NewLearnSimulator kind="savings" /></template>
  </ArticleLayout>
</template>
<script setup>
import ArticleLayout from '../../components/learn/ArticleLayout.vue'
import NewLearnSimulator from '../../components/learn/NewLearnSimulator.vue'
import { LEARN_ARTICLES } from '../../learn/articles.js'
const article = LEARN_ARTICLES.find((a) => a.slug === 'pay-yourself-first')
const toc = [
  { id: 'concept', label: 'Pay yourself first' },
  { id: 'rate', label: 'Your savings rate' },
  { id: 'lifestyle', label: 'Lifestyle inflation' },
  { id: 'purpose', label: 'Give savings a purpose' },
  { id: 'simulator', label: 'Try the model' },
]
</script>
