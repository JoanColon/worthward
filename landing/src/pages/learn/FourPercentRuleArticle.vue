<template>
  <ArticleLayout :article="article" :toc="toc">
    <section id="freedom">
      <h2>What does financial independence mean?</h2>
      <p>
        Financial independence describes a situation in which available resources can support living
        costs without relying entirely on employment income. It depends on spending, other income,
        assets, liabilities, time and uncertainty.
      </p>
      <p>
        There is no single amount everyone needs. A household spending 24,000 a year has a different
        capital requirement from one spending 48,000.
      </p>
    </section>
    <section id="rule">
      <h2>What is the 4% rule?</h2>
      <p>
        The 4% rule is a retirement-withdrawal heuristic: withdraw 4% of the starting portfolio in
        year one, then adjust that monetary withdrawal for inflation.
      </p>
      <div class="learn-example">
        <strong>Example</strong>
        <p>
          With 600,000, a 4% first withdrawal is 24,000. With 2% inflation, year two would be
          24,480—even if the portfolio balance changed.
        </p>
      </div>
      <p>
        It is not a rule to spend 4% of whatever remains each year, nor a claim that investments
        earn 4%. Historical studies made it a recognised reference, not a guarantee.
      </p>
    </section>
    <section id="target">
      <h2>From 4% to 25 years of freedom</h2>
      <p>
        Dividing annual portfolio-funded spending by the starting withdrawal rate gives a capital
        target. A 4% rate gives 25 times annual spending; 3% gives about 33.3 times.
      </p>
      <p>
        Worthward’s Freedom metric is related but distinct: net investable wealth divided by annual
        cost of life. Some included assets may not be immediately liquid, so the metric is not a
        withdrawal plan or a guarantee.
      </p>
    </section>
    <section id="sequence">
      <h2>Why the order of returns matters</h2>
      <p>
        A loss early in retirement can be more damaging than the same loss late because withdrawals
        leave less capital available to recover. Inflation, fees, taxes, spending flexibility and
        liquidity add uncertainty.
      </p>
      <p>
        The calculator reverses the order of the same hypothetical returns. It illustrates sequence
        risk; it does not estimate a probability of success.
      </p>
    </section>
    <template #model><NewLearnSimulator kind="freedom" /></template>
  </ArticleLayout>
</template>
<script setup>
import ArticleLayout from '../../components/learn/ArticleLayout.vue'
import NewLearnSimulator from '../../components/learn/NewLearnSimulator.vue'
import { LEARN_ARTICLES } from '../../learn/articles.js'
const article = LEARN_ARTICLES.find((a) => a.slug === '4-percent-rule')
const toc = [
  { id: 'freedom', label: 'Financial independence' },
  { id: 'rule', label: 'The 4% rule' },
  { id: 'target', label: 'The 25x rule' },
  { id: 'sequence', label: 'Order of returns' },
  { id: 'simulator', label: 'Try the model' },
]
</script>
