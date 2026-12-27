import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parse } from '@vue/compiler-sfc'

const read = (file) => parse(readFileSync(file, 'utf8')).descriptor

describe('Achievements before their data is ready', () => {
  const panel = read('src/components/milestones/AchievementsPanel.vue')

  it('measures nothing until the financial year and the achievements are read', () => {
    expect(panel.scriptSetup.content).toMatch(
      /const progress = computed\(\(\) => \{\s*if \(!financialYear\.value \|\| !achievementsReady\.value\) return \[\]\s*return calculateMilestoneProgress/,
    )
  })

  it('leaves the summary out while there is nothing to measure', () => {
    expect(panel.template.content).toMatch(/<MilestoneSummary\s+v-if="progress\.length"/)
  })
})

describe('Mortgage reference date', () => {
  it('passes the workspace id, already unwrapped in the template', () => {
    const { content } = read('src/pages/MortgageDetailPage.vue').template
    expect(content).toContain('financialAsOfDate(workspaceId)')
    expect(content).not.toMatch(/workspaceId\.value/)
  })
})
