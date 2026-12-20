<template>
  <div>
    <div class="sim-legend">
      <span v-for="item in legend" :key="item.label"
        ><i class="sim-key" :class="item.className"></i>{{ item.label }}</span
      >
    </div>
    <div ref="box">
      <svg
        class="sim-chart"
        :viewBox="`0 0 ${size.width} ${height}`"
        role="img"
        :aria-label="label"
      >
        <g v-for="tick in chart.yTicks" :key="tick.value">
          <line :x1="chart.frame.left" :x2="chart.frame.right" :y1="tick.y" :y2="tick.y" />
          <text :x="chart.frame.left - 8" :y="tick.y + 4" text-anchor="end">
            {{ compact.format(tick.value) }}
          </text>
        </g>
        <text
          v-for="(tick, index) in chart.xTicks"
          :key="tick.year"
          :x="tick.x"
          :y="height - 8"
          :text-anchor="index === chart.xTicks.length - 1 ? 'end' : 'middle'"
        >
          {{ tick.year }}{{ chart.xSuffix ?? ' yr' }}
        </text>
        <path
          v-for="path in chart.paths"
          :key="path.className"
          :class="path.className"
          :d="path.d"
        />
        <g v-if="chart.marker" class="sim-marker">
          <line
            :x1="chart.marker.x"
            :x2="chart.marker.x"
            :y1="chart.marker.y"
            :y2="chart.frame.bottom"
          />
          <circle :cx="chart.marker.x" :cy="chart.marker.y" r="5" />
        </g>
      </svg>
    </div>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'

const props = defineProps({
  /** `(size) => geometry`, from the builders in `learn/simulator.js`. */
  build: { type: Function, required: true },
  legend: { type: Array, required: true },
  label: { type: String, required: true },
  height: { type: Number, default: 280 },
})

const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })
const box = ref(null)
// The SVG is drawn at its rendered width so that axis labels keep their size on small screens.
const size = reactive({ width: 640 })
const chart = computed(() => props.build({ width: size.width, height: props.height }))
let observer

onMounted(() => {
  observer = new ResizeObserver(([entry]) => {
    size.width = Math.max(260, Math.round(entry.contentRect.width))
  })
  observer.observe(box.value)
})
onBeforeUnmount(() => observer?.disconnect())
</script>
