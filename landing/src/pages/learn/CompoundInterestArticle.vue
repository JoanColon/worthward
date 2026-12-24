<template>
  <ArticleLayout :article="article" :toc="toc">
    <section id="concept">
      <h2>What is compound interest?</h2>
      <p>
        Compound interest is the return earned on your original capital and on returns already
        accumulated. When those returns remain invested, they can generate returns of their own.
      </p>
      <div class="learn-example">
        <strong>Example</strong>
        <p>
          Start with 1,000 at an effective annual rate of 5%. After one year you have 1,050. In year
          two you earn 52.50 rather than 50, because the first year’s interest also earns interest.
        </p>
      </div>
      <p>
        With simple interest, earnings are calculated only on the original principal. With
        compounding, the balance used for that calculation changes over time.
      </p>
    </section>
    <section id="time">
      <h2>Time is the multiplier</h2>
      <p>
        Compounding becomes more visible over long periods. At a constant 5%, an untouched 10,000
        would grow to about 16,289 in ten years, 26,533 in twenty and 43,219 in thirty.
      </p>
      <p>
        The same mechanism can work against you: interest-bearing debts can accumulate when payments
        do not cover the interest.
      </p>
    </section>
    <section id="contributions">
      <h2>Small contributions, repeated often</h2>
      <p>
        Each regular contribution has its own time to grow. The earliest contributions have the
        longest horizon and the last ones the shortest.
      </p>
      <p>
        Showing deposits separately from growth makes it easier to understand where a final balance
        comes from.
      </p>
    </section>
    <section id="reality">
      <h2>The difference between a model and reality</h2>
      <p>
        Investment returns are not fixed: markets rise and fall, while fees, taxes and inflation can
        reduce the value that remains. Compound growth is a mathematical mechanism, not a promise of
        performance.
      </p>
    </section>
    <template #model><NewLearnSimulator kind="compound" /></template>
  </ArticleLayout>
</template>
<script setup>
import ArticleLayout from '../../components/learn/ArticleLayout.vue'
import NewLearnSimulator from '../../components/learn/NewLearnSimulator.vue'
import { LEARN_ARTICLES } from '../../learn/articles.js'
const article = LEARN_ARTICLES.find((a) => a.slug === 'compound-interest')
const toc = [
  { id: 'concept', label: 'What is compound interest?' },
  { id: 'time', label: 'Time is the multiplier' },
  { id: 'contributions', label: 'Regular contributions' },
  { id: 'reality', label: 'Model and reality' },
  { id: 'simulator', label: 'Try the model' },
]
</script>
