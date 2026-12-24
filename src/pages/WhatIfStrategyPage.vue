<template>
  <q-page class="strategy-page">
    <main class="strategy-shell">
      <div v-if="loading" class="page-state">
        <q-spinner color="primary" size="2rem" />
        <span>{{ t('whatIf.strategy.loading') }}</span>
      </div>
      <div v-else-if="error" class="page-state">
        <q-icon name="cloud_off" size="2rem" />
        <strong>{{ t('whatIf.errors.loadTitle') }}</strong>
        <q-btn
          color="primary"
          unelevated
          no-caps
          :label="t('common.retry')"
          @click="prepare(true)"
        />
      </div>
      <template v-else>
        <AppPageHeader
          class="strategy-header"
          :title="t('whatIf.strategy.title')"
          :back-label="t('navigation.plan')"
          :back-to="{ name: 'plan', params: { workspaceId } }"
          inline-actions
        >
          <template #actions>
            <StrategyScenarioActions
              :active-scenario-id="activeScenario.id"
              :scenario-options="scenarioOptions"
              :scenario-count="config.scenarios.length"
              @select="selectScenario"
              @add="addScenario"
              @reset="resetScenario"
              @delete="deleteScenario"
            />
          </template>
        </AppPageHeader>

        <q-banner v-if="projectionWarnings.length" rounded class="projection-warning">
          <template #avatar><q-icon name="warning_amber" /></template>
          {{ t('whatIf.strategy.projectionIncomplete') }}
        </q-banner>
        <q-banner
          v-if="strategySimulation.monthlySavingsDeficit > 0"
          rounded
          class="projection-warning"
        >
          <template #avatar><q-icon name="warning_amber" /></template>
          {{
            t('whatIf.strategy.savingsDeficitWarning', {
              amount: formatCurrency(strategySimulation.monthlySavingsDeficit),
            })
          }}
        </q-banner>

        <div class="strategy-overview">
          <AppCard>
            <div class="overview-section-heading">
              <h2 class="app-card-title">{{ t('whatIf.strategy.settings') }}</h2>
              <AppPeriodSwitch
                v-model="capacityPeriod"
                size="responsive"
                :aria-label="t('plan.periodSelector')"
                :options="capacityPeriodOptions"
              />
            </div>

            <div class="overview-settings-content">
              <section :aria-label="t('whatIf.strategy.savingsAllocation')">
                <div class="allocation-overview-heading">
                  <h3 class="app-section-label">{{ t('whatIf.strategy.savingsAllocation') }}</h3>
                  <p>
                    <small v-if="annualSavings < 0" class="app-caption">{{
                      t('plan.shortfall')
                    }}</small>
                    <strong
                      :class="[
                        'app-kpi-value-secondary',
                        { 'app-tone-negative': annualSavings < 0 },
                      ]"
                      >{{
                        formatCurrency(
                          (annualSavings < 0 ? annualSavings / 12 : monthlySavings) * periodMonths,
                        )
                      }}</strong
                    >
                    <span class="app-caption">{{
                      capacityPeriod === 'annual' ? t('plan.perYear') : t('whatIf.perMonth')
                    }}</span>
                  </p>
                </div>

                <StrategyAllocationBar
                  :allocation="allocation"
                  :debt-available="hasStrategyDebts"
                  :labels="allocationLabels"
                  :aria-label="t('whatIf.strategy.allocation')"
                  :show-shares="false"
                />

                <div class="allocation-overview-metrics">
                  <article class="cash">
                    <span class="financial-list__icon"><q-icon name="health_and_safety" /></span>
                    <small class="app-caption">{{ t('whatIf.cash.title') }}</small>
                    <strong class="app-row-value">{{ allocation.cash }}%</strong>
                    <span class="app-caption"
                      >{{ formatCurrency(monthlyFor(allocation.cash) * periodMonths)
                      }}{{ periodShortLabel }}</span
                    >
                  </article>
                  <article class="invest">
                    <span class="financial-list__icon"><q-icon name="trending_up" /></span>
                    <small class="app-caption">{{ t('whatIf.strategy.investments') }}</small>
                    <strong class="app-row-value">{{ allocation.invest }}%</strong>
                    <span class="app-caption"
                      >{{ formatCurrency(monthlyFor(allocation.invest) * periodMonths)
                      }}{{ periodShortLabel }}</span
                    >
                  </article>
                  <article v-if="hasStrategyDebts" class="debt">
                    <span class="financial-list__icon"><q-icon name="home" /></span>
                    <small class="app-caption">{{ t('whatIf.debt.title') }}</small>
                    <strong class="app-row-value">{{ allocation.debt }}%</strong>
                    <span class="app-caption"
                      >{{ formatCurrency(monthlyFor(allocation.debt) * periodMonths)
                      }}{{ periodShortLabel }}</span
                    >
                  </article>
                </div>
              </section>

              <section
                class="settings-summary"
                :aria-label="t('whatIf.strategy.financialParameters')"
              >
                <div class="settings-summary__content">
                  <h3 class="app-section-label">{{ t('whatIf.strategy.financialParameters') }}</h3>
                  <dl>
                    <div>
                      <dt class="app-body">{{ t('whatIf.strategy.inflation') }}</dt>
                      <dd class="app-row-title">
                        {{ Number(activeScenario.inflationAnnualPercent).toFixed(1) }}%
                      </dd>
                    </div>
                    <div>
                      <dt class="app-body">{{ t('whatIf.strategy.cashReturn') }}</dt>
                      <dd class="app-row-title">
                        {{ Number(effectiveCashAnnualReturnPercent).toFixed(1) }}%
                      </dd>
                    </div>
                    <div>
                      <dt class="app-body">{{ t('whatIf.strategy.investmentReturnsLabel') }}</dt>
                      <dd class="app-row-title">{{ t('whatIf.strategy.byAssetType') }}</dd>
                    </div>
                  </dl>
                </div>
                <div class="overview-settings-actions">
                  <button
                    type="button"
                    class="text-link overview-heading-link"
                    @click="openSettings"
                  >
                    <q-icon name="edit" /> {{ t('whatIf.strategy.editSplit') }}
                  </button>
                </div>
              </section>
            </div>
          </AppCard>

          <AppCard>
            <div class="overview-section-heading">
              <h2 class="app-card-title">{{ t('whatIf.strategy.projectedOutcomes') }}</h2>
              <span class="app-caption">{{
                t('whatIf.strategy.projectedOutcomesHorizon', {
                  years: activeScenario.horizonYears,
                })
              }}</span>
            </div>

            <div class="overview-outcome-list">
              <button
                v-for="outcome in strategyOutcomes"
                :key="outcome.id"
                type="button"
                class="overview-outcome milestone-tone"
                :class="`milestone-tone--${outcome.tone}`"
                :aria-pressed="
                  $q.screen.gt.sm ? selectedDesktopOutcomeKind === outcomeKind(outcome) : undefined
                "
                @click="openOutcomeDetail(outcome)"
              >
                <span class="outcome-heading">
                  <span class="financial-list__icon">
                    <q-icon :name="outcome.icon" />
                  </span>
                  <strong class="app-row-title">{{ outcome.title }}</strong>
                  <q-icon name="chevron_right" class="outcome-arrow" />
                </span>
                <span class="app-row-value">{{ outcome.overviewValue }}</span>
                <small class="app-caption">{{ outcome.overviewLabel }}</small>
                <span :class="['outcome-status', 'app-caption', outcome.status]">
                  <q-icon :name="STATUS_ICONS[outcome.status]" />{{ outcome.result }}
                </span>
              </button>
            </div>
          </AppCard>
        </div>

        <div class="desktop-projections">
          <AppCard class="desktop-projection-panel">
            <template v-if="selectedDesktopOutcomeKind === 'cash'">
              <div class="desktop-projection-heading">
                <div>
                  <h2 class="app-card-title">{{ t('whatIf.strategy.cashDetails') }}</h2>
                </div>
                <StrategyHorizonSwitch
                  :model-value="activeScenario.horizonYears"
                  @update:model-value="updateScenario({ horizonYears: $event })"
                />
              </div>
              <StrategyProjectionChart
                :as-of-date="projectionAsOfDate"
                :strategy-points="cashProjectionPoints"
                :baseline-points="baselineCashProjectionPoints"
                :baseline-label="t('whatIf.strategy.currentPath')"
                :strategy-label="t('whatIf.strategy.strategyPath')"
                :aria-label="t('whatIf.strategy.cashChartAria')"
                class="desktop-strategy-chart"
              />
              <div class="result-breakdown desktop-result-breakdown four-values">
                <span class="projected-value-kpi">
                  <small class="app-caption">{{
                    t('whatIf.strategy.projectedCashAtHorizon', {
                      years: activeScenario.horizonYears,
                    })
                  }}</small>
                  <strong class="app-row-value">{{
                    formatCurrency(projection.strategy.cash)
                  }}</strong>
                  <small class="app-caption">{{
                    t('whatIf.strategy.inTodaysMoney', {
                      value: formatCurrency(finalProjectionPoint.realCash),
                    })
                  }}</small>
                </span>
                <span>
                  <small class="app-caption">{{ t('whatIf.strategy.startingValue') }}</small>
                  <strong class="app-row-value">{{ formatCurrency(startingPosition.cash) }}</strong>
                </span>
                <span>
                  <small class="app-caption">{{ t('whatIf.strategy.cashContributions') }}</small>
                  <strong class="app-row-value">{{
                    formatCurrency(projection.strategy.cashContributions)
                  }}</strong>
                </span>
                <span>
                  <small class="app-caption">{{ t('whatIf.strategy.cashGrowth') }}</small>
                  <strong class="app-row-value">{{
                    formatCurrency(projection.strategy.cashGrowth)
                  }}</strong>
                </span>
              </div>
            </template>

            <template v-else-if="selectedDesktopOutcomeKind === 'freedom'">
              <div class="desktop-projection-heading">
                <div class="desktop-projection-title">
                  <h2 class="app-card-title">{{ t('whatIf.strategy.freedomDetails') }}</h2>
                  <AppPeriodSwitch
                    v-model="freedomView"
                    variant="compact"
                    :options="freedomViewOptions"
                    :aria-label="t('whatIf.strategy.freedomView.label')"
                  />
                </div>
                <div class="desktop-projection-controls desktop-projection-controls--wrap">
                  <template v-if="freedomView === 'years'">
                    <StrategyHorizonSwitch
                      :model-value="activeScenario.horizonYears"
                      @update:model-value="updateScenario({ horizonYears: $event })"
                    />
                    <StrategyProjectionViewSwitch v-model="projectionChartMode" />
                  </template>
                  <q-btn
                    outline
                    dense
                    no-caps
                    no-wrap
                    color="primary"
                    icon="insights"
                    class="monte-carlo-action"
                    :label="t('whatIf.strategy.monteCarlo.action')"
                    :disable="freedomView === 'retirement' && retirementPlan?.status !== 'ready'"
                    @click="
                      freedomView === 'years'
                        ? openMonteCarlo('investments')
                        : openRetirementMonteCarlo()
                    "
                  />
                </div>
              </div>

              <StrategyRetirementPanel
                v-if="freedomView === 'retirement' && retirementPlan?.status === 'ready'"
                :plan="retirementPlan"
                :state="retirementState"
                @update="updateRetirement"
                @reset-field="resetRetirementField"
                @reset-all="resetRetirement"
              />
              <p
                v-else-if="freedomView === 'retirement'"
                class="app-caption retirement-unavailable"
              >
                {{
                  t(`whatIf.strategy.retirement.unavailable.${retirementPlan?.reason || 'invalid'}`)
                }}
              </p>
              <template v-if="freedomView === 'retirement' && retirementPlan?.status !== 'ready'">
                <InlineValueEdit
                  :value="retirementPlan?.year ?? 0"
                  :label="t('whatIf.strategy.retirement.year')"
                  :parse="parseRetirementYear"
                  :step="1"
                  inputmode="numeric"
                  @save="updateRetirement({ retirementYear: $event })"
                >
                  <strong class="app-row-value">{{ retirementPlan?.year ?? '—' }}</strong>
                  <q-icon name="edit" aria-hidden="true" />
                </InlineValueEdit>
                <q-btn
                  flat
                  dense
                  no-caps
                  color="primary"
                  :label="t('whatIf.strategy.retirement.resetAll')"
                  @click="resetRetirement"
                />
              </template>

              <StrategyProjectionChart
                :as-of-date="projectionAsOfDate"
                v-if="freedomView === 'years'"
                :strategy-points="availableWealthProjectionPoints"
                :baseline-points="baselineAvailableWealthProjectionPoints"
                :mode="projectionChartMode"
                :baseline-label="t('whatIf.strategy.currentPath')"
                :strategy-label="t('whatIf.strategy.strategyPath')"
                :aria-label="t('whatIf.strategy.freedomChartAria')"
                class="desktop-strategy-chart"
              />
              <div
                v-if="freedomView === 'years'"
                class="result-breakdown desktop-result-breakdown four-values"
              >
                <span class="projected-value-kpi">
                  <small class="app-caption">{{
                    t('whatIf.strategy.projectedAvailableWealthAtHorizon', {
                      years: activeScenario.horizonYears,
                    })
                  }}</small>
                  <strong class="app-row-value">{{
                    formatCurrency(availableWealthSummary.projected)
                  }}</strong>
                  <small class="app-caption">{{
                    t('whatIf.strategy.inTodaysMoney', {
                      value: formatCurrency(availableWealthSummary.projectedReal),
                    })
                  }}</small>
                </span>
                <span>
                  <small class="app-caption">{{ t('whatIf.strategy.startingValue') }}</small>
                  <strong class="app-row-value">{{
                    formatCurrency(availableWealthSummary.starting)
                  }}</strong>
                </span>
                <span>
                  <small class="app-caption">{{ t('whatIf.strategy.contributions') }}</small>
                  <strong class="app-row-value">{{
                    formatCurrency(availableWealthSummary.contributions)
                  }}</strong>
                </span>
                <span>
                  <small class="app-caption">{{ t('whatIf.strategy.growth') }}</small>
                  <strong class="app-row-value">{{
                    formatCurrency(availableWealthSummary.growth)
                  }}</strong>
                </span>
              </div>
            </template>

            <template v-else-if="selectedDesktopOutcomeKind === 'netWorth'">
              <div class="desktop-projection-heading">
                <div>
                  <h2 class="app-card-title">{{ t('whatIf.strategy.netWorthDetails') }}</h2>
                </div>
                <div class="desktop-projection-controls">
                  <StrategyHorizonSwitch
                    :model-value="activeScenario.horizonYears"
                    @update:model-value="updateScenario({ horizonYears: $event })"
                  />
                  <StrategyProjectionViewSwitch v-model="netWorthChartMode" />
                  <q-btn
                    outline
                    dense
                    no-caps
                    no-wrap
                    color="primary"
                    icon="insights"
                    class="monte-carlo-action"
                    :label="t('whatIf.strategy.monteCarlo.action')"
                    @click="openMonteCarlo('netWorth')"
                  />
                </div>
              </div>
              <StrategyProjectionChart
                :as-of-date="projectionAsOfDate"
                :strategy-points="netWorthPoints"
                :baseline-points="baselineNetWorthPoints"
                :mode="netWorthChartMode"
                :breakdown-types="netWorthBreakdownTypes"
                :baseline-label="t('whatIf.strategy.currentPath')"
                :strategy-label="t('whatIf.strategy.strategyPath')"
                :aria-label="t('whatIf.strategy.netWorthChartAria')"
                class="desktop-strategy-chart"
              />
              <div class="result-breakdown desktop-result-breakdown">
                <span class="projected-value-kpi">
                  <small class="app-caption">{{
                    t('whatIf.strategy.projectedInvestmentAtHorizon', {
                      years: activeScenario.horizonYears,
                    })
                  }}</small>
                  <strong class="app-row-value">{{ formatCurrency(projectedNetWorth) }}</strong>
                  <small class="app-caption">{{
                    t('whatIf.strategy.inTodaysMoney', {
                      value: formatCurrency(projectedRealNetWorth),
                    })
                  }}</small>
                </span>
                <span>
                  <small class="app-caption">{{ t('whatIf.strategy.currentNetWorth') }}</small>
                  <strong class="app-row-value">{{ formatCurrency(currentNetWorth) }}</strong>
                </span>
                <span>
                  <small class="app-caption">{{ t('whatIf.strategy.projectedGrowthLabel') }}</small>
                  <strong class="app-row-value">{{
                    formatCurrency(projectedNetWorth - currentNetWorth)
                  }}</strong>
                </span>
              </div>
            </template>

            <template v-else-if="hasStrategyDebts">
              <div class="desktop-projection-heading">
                <div>
                  <h2 class="app-card-title">{{ t('whatIf.strategy.debtProjection.title') }}</h2>
                </div>
              </div>
              <p class="app-caption">{{ t('whatIf.strategy.debtOrderNote') }}</p>
              <ol class="debt-order-list">
                <li v-for="(row, index) in debtOrderRows" :key="row.id">
                  <strong class="app-row-title">{{ index + 1 }}. {{ row.name }}</strong>
                  <small class="app-caption">{{ row.detail }}</small>
                </li>
              </ol>

              <template v-if="debtPayoffChart.normalSchedule.length">
                <MortgageComparisonChart
                  :normal-schedule="debtPayoffChart.normalSchedule"
                  :accelerated-schedule="debtPayoffChart.acceleratedSchedule"
                  :starting-balance="debtPayoffChart.startingBalance"
                  :current-date="debtPayoffChart.currentDate"
                  :show-current-marker="false"
                  :normal-label="t('whatIf.strategy.debtProjection.normalPayment')"
                  :accelerated-label="t('whatIf.strategy.debtProjection.withExtraPayment')"
                  :aria-label="t('whatIf.strategy.debtProjection.chartAria')"
                  class="desktop-mortgage-chart"
                />
                <div class="result-breakdown debt-result-breakdown desktop-result-breakdown">
                  <span class="projected-value-kpi">
                    <small class="app-caption">{{ t('whatIf.strategy.finishEarlier') }}</small>
                    <strong class="app-row-value">{{
                      formatDuration(strategyDebtPayoff.monthsEarlier, t)
                    }}</strong>
                  </span>
                  <span>
                    <small class="app-caption">{{
                      t('whatIf.strategy.debtProjection.normalPayoff')
                    }}</small>
                    <strong class="app-row-value">{{
                      formatMonthYear(debtPayoffChart.normalPayoffDate)
                    }}</strong>
                  </span>
                  <span>
                    <small class="app-caption">{{
                      t('whatIf.strategy.debtProjection.strategyPayoff')
                    }}</small>
                    <strong class="app-row-value">{{
                      formatMonthYear(strategyDebtPayoff.allPaidDate)
                    }}</strong>
                  </span>
                  <span>
                    <small class="app-caption">{{ t('whatIf.strategy.interestSaved') }}</small>
                    <strong class="app-row-value">{{
                      formatCurrency(strategyDebtPayoff.interestSaved)
                    }}</strong>
                  </span>
                </div>
              </template>
              <div v-else class="debt-projection-fallback">
                <q-icon name="info_outline" />
                <div>
                  <strong>{{ t('whatIf.strategy.debtProjection.title') }}</strong>
                  <p>{{ t('whatIf.strategy.debtDisclaimer') }}</p>
                </div>
              </div>
            </template>

            <StrategyMilestoneCard
              v-if="selectedDesktopOutcome"
              :milestone="selectedDesktopOutcome"
              :milestone-label="t('whatIf.strategy.milestone')"
              :today-label="t('progress.today')"
              :goal-reached-label="t('whatIf.strategy.goalReached')"
              :progress-label="t('whatIf.strategy.milestoneProgress')"
              :calculation-info-label="t('whatIf.strategy.calculationInfoAction')"
              @calculation-info="calculationInfoDialogOpen = true"
            />
          </AppCard>
        </div>
      </template>
    </main>

    <AppBottomSheet
      v-model="allocationSheetOpen"
      width="48rem"
      :title="t('whatIf.strategy.editSettings')"
      :subtitle="
        t('whatIf.strategy.editSettingsDescription', {
          amount: formatCurrency(monthlySavings),
        })
      "
      :persistent="settingsSaving"
      @hide="settingsDraft.discard()"
    >
      <template #subheader>
        <q-tabs
          v-model="settingsTab"
          dense
          no-caps
          align="left"
          active-color="primary"
          indicator-color="primary"
          class="settings-tabs"
        >
          <q-tab
            name="allocation"
            icon="account_balance_wallet"
            :label="t('whatIf.strategy.allocationTab')"
          />
          <q-tab name="financial" icon="tune" :label="t('whatIf.strategy.financialParameters')" />
          <q-tab
            name="debt"
            icon="credit_score"
            :label="t('whatIf.strategy.freedDebtPayments.tab')"
          />
        </q-tabs>
      </template>

      <div class="settings-tab-content">
        <q-tab-panels v-model="settingsTab" animated keep-alive>
          <q-tab-panel name="allocation">
            <section class="sheet-settings-section allocation-settings-section">
              <div class="sheet-allocation-list">
                <StrategyAllocationRow
                  icon="paid"
                  tone="cash"
                  :title="t('whatIf.cash.title')"
                  :description="t('whatIf.strategy.cashDescription')"
                  :percent="sheetAllocation.cash"
                  :amount="monthlyFor(sheetAllocation.cash)"
                  @change="setAllocation('cash', $event)"
                />
                <StrategyAllocationRow
                  icon="trending_up"
                  tone="invest"
                  expandable
                  :expanded="investmentMixOpen"
                  :title="t('whatIf.strategy.investments')"
                  :description="t('whatIf.strategy.investDescription')"
                  :percent="sheetAllocation.invest"
                  :amount="monthlyFor(sheetAllocation.invest)"
                  @change="setAllocation('invest', $event)"
                  @toggle="investmentMixOpen = !investmentMixOpen"
                >
                  <div class="nested-mix-heading">
                    <strong class="app-row-title">{{ t('whatIf.strategy.investmentMix') }}</strong>
                    <small class="app-caption">{{
                      t('whatIf.strategy.investmentMixDescription')
                    }}</small>
                  </div>
                  <div class="mix-list nested-mix-list">
                    <StrategyAllocationRow
                      v-for="entry in sheetMix"
                      :key="entry.id"
                      :icon="entry.icon"
                      :tone="entry.tone"
                      :title="entry.label"
                      :description="entry.description"
                      :percent="entry.allocation"
                      :amount="(monthlyFor(sheetAllocation.invest) * entry.allocation) / 100"
                      @change="setMixAllocation(entry.id, $event)"
                    >
                      <template v-if="sheetMix.length > 1" #actions>
                        <q-btn
                          flat
                          round
                          dense
                          icon="delete_outline"
                          color="negative"
                          size="sm"
                          :aria-label="t('whatIf.strategy.removeInvestmentType')"
                          @click="removeMix(entry.id)"
                        />
                      </template>
                    </StrategyAllocationRow>
                  </div>
                  <button
                    v-if="sheetMixOptions.length"
                    type="button"
                    class="add-investment-card"
                    @click="openInvestmentTypeDialog"
                  >
                    <q-icon name="add" />
                    {{ t('whatIf.strategy.addInvestmentType') }}
                  </button>
                </StrategyAllocationRow>
                <StrategyAllocationRow
                  v-if="hasStrategyDebts"
                  icon="home"
                  tone="debt"
                  :title="t('whatIf.debt.title')"
                  :description="t('whatIf.strategy.debtDescription')"
                  :percent="sheetAllocation.debt"
                  :amount="monthlyFor(sheetAllocation.debt)"
                  @change="setAllocation('debt', $event)"
                />
              </div>

              <div class="allocation-total sheet-allocation-total">
                <span>{{ t('whatIf.strategy.total') }}</span>
                <strong>100%</strong>
                <strong>{{ formatCurrency(monthlySavings) }}{{ t('whatIf.perMonth') }}</strong>
              </div>
            </section>
          </q-tab-panel>

          <q-tab-panel name="financial">
            <section class="sheet-settings-section model-parameters-section">
              <div class="sheet-subheading first-parameter-heading">
                <h3 class="app-card-title">{{ t('whatIf.strategy.inflation') }}</h3>
                <p class="app-card-subtitle">{{ t('whatIf.strategy.inflationDescription') }}</p>
              </div>
              <article class="investment-mix-card cash-return-card">
                <span class="mix-card-icon cash-return"><q-icon name="trending_up" /></span>
                <div class="mix-card-identity">
                  <strong class="app-row-title">{{ t('whatIf.strategy.costOfLife') }}</strong>
                  <small class="app-caption">{{ t('whatIf.strategy.inflationAdjusted') }}</small>
                </div>
                <InlineValueEdit
                  class="mix-card-metric editable-metric return-metric"
                  :value="Number(sheetScenario.inflationAnnualPercent)"
                  :label="t('whatIf.strategy.inflationAnnualPercent')"
                  :aria-label="t('whatIf.strategy.inflationAnnualPercent')"
                  :parse="parseDecimalPercent"
                  :min="0"
                  :max="100"
                  :step="0.1"
                  suffix="%"
                  @save="setInflation"
                >
                  <strong class="app-row-value"
                    >{{ Number(sheetScenario.inflationAnnualPercent).toFixed(1) }}%</strong
                  >
                  <small class="app-caption">{{ t('whatIf.strategy.perYear') }}</small>
                </InlineValueEdit>
              </article>

              <div class="sheet-subheading">
                <h3 class="app-card-title">{{ t('whatIf.strategy.cashReturn') }}</h3>
                <p class="app-card-subtitle">{{ t('whatIf.strategy.cashReturnDescription') }}</p>
              </div>
              <div class="mix-list sheet-mix-list">
                <q-expansion-item
                  group="strategy-investment-assumptions"
                  expand-icon="expand_more"
                  header-class="investment-return-header"
                >
                  <template #header>
                    <span class="investment-mix-card investment-return-card">
                      <span class="mix-card-icon cash-return"><q-icon name="savings" /></span>
                      <span class="mix-card-identity">
                        <strong class="app-row-title">{{ t('whatIf.cash.title') }}</strong>
                        <small class="app-caption">{{
                          t('whatIf.strategy.cashDescription')
                        }}</small>
                      </span>
                      <span class="mix-card-metric return-metric">
                        <strong class="app-row-value"
                          >{{ Number(sheetCashAnnualReturnPercent).toFixed(1) }}%</strong
                        >
                      </span>
                    </span>
                  </template>
                  <StrategyAssetAssumptions
                    type="cash"
                    :label="t('whatIf.cash.title')"
                    :annual-return="Number(sheetCashAnnualReturnPercent)"
                    :min-return="-100"
                    :model-return="cashModelReturnPercent"
                    :use-model-return="sheetUsesCashModelReturn"
                    @update:annual-return="setCashReturn"
                    @update:use-model-return="setUseModelReturn('cash', $event)"
                  />
                </q-expansion-item>
              </div>

              <div class="sheet-subheading">
                <h3 class="app-card-title">{{ t('whatIf.strategy.investments') }}</h3>
                <p class="app-card-subtitle">
                  {{ t('whatIf.strategy.investmentReturnsDescription') }}
                </p>
              </div>
              <div class="mix-list sheet-mix-list">
                <q-expansion-item
                  v-for="entry in sheetReturnEntries"
                  :key="entry.id"
                  group="strategy-investment-assumptions"
                  expand-icon="expand_more"
                  header-class="investment-return-header"
                >
                  <template #header>
                    <span class="investment-mix-card investment-return-card">
                      <span :class="['mix-card-icon', entry.tone]">
                        <q-icon :name="entry.icon" />
                      </span>
                      <span class="mix-card-identity">
                        <strong class="app-row-title">{{ entry.label }}</strong>
                        <small class="app-caption">{{ entry.description }}</small>
                      </span>
                      <span class="mix-card-metric return-metric">
                        <strong class="app-row-value"
                          >{{ Number(entry.headlineReturnPercent).toFixed(1) }}%</strong
                        >
                      </span>
                    </span>
                  </template>
                  <StrategyAssetAssumptions
                    :type="entry.id"
                    :label="entry.label"
                    :annual-return="Number(entry.annualReturnPercent)"
                    :volatility="entry.annualVolatilityPercent"
                    :model-return="entry.modelReturnPercent"
                    :use-model-return="entry.useModelReturn"
                    @update:annual-return="setReturn(entry.id, $event)"
                    @update:volatility="setVolatility(entry.id, $event)"
                    @update:use-model-return="setUseModelReturn(entry.id, $event)"
                    @restore-defaults="restoreDefaults(entry.id)"
                  />
                </q-expansion-item>
              </div>
            </section>
          </q-tab-panel>

          <q-tab-panel name="debt">
            <section class="sheet-settings-section">
              <div class="sheet-subheading first-parameter-heading">
                <h3 class="app-card-title">{{ t('whatIf.strategy.freedDebtPayments.title') }}</h3>
                <p class="app-card-subtitle">
                  {{ t('whatIf.strategy.freedDebtPayments.description') }}
                </p>
              </div>
              <q-option-group
                :model-value="sheetScenario.freedDebtPayments"
                type="radio"
                color="primary"
                class="financial-form-options"
                :options="freedDebtPaymentOptions"
                @update:model-value="setFreedDebtPayments"
              >
                <template #label="option">
                  <strong class="app-row-title">{{ option.label }}</strong>
                  <small class="app-caption freed-debt-description">{{ option.description }}</small>
                </template>
              </q-option-group>
              <p v-if="!hasStrategyDebts" class="app-caption">
                {{ t('whatIf.strategy.freedDebtPayments.noDebts') }}
              </p>
              <q-banner
                v-else-if="sheetScenario.freedDebtPayments === 'save'"
                rounded
                class="projection-warning"
              >
                <template #avatar><q-icon name="info" /></template>
                {{ t('whatIf.strategy.freedDebtPayments.saveNote') }}
              </q-banner>
            </section>
          </q-tab-panel>
        </q-tab-panels>
      </div>

      <template #actions>
        <q-btn
          outline
          no-caps
          :label="t('common.cancel')"
          :disable="settingsSaving"
          v-close-popup
        />
        <q-btn
          unelevated
          no-caps
          color="primary"
          :label="t('common.save')"
          :loading="settingsSaving"
          @click="saveSettings"
        />
      </template>
    </AppBottomSheet>

    <StrategyMonteCarloDialog
      v-if="monteCarloMounted"
      v-model="monteCarloOpen"
      :measure="monteCarloMeasure"
      :inputs="monteCarloInputs"
      :scenario-name="activeScenario.name"
      :freedom-title="monteCarloFreedomTitle"
      :deterministic-points="projection.strategy.points"
      :deterministic-net-worth-points="netWorthPoints"
    />

    <StrategyRetirementMonteCarloDialog
      v-if="retirementMonteCarloMounted && retirementPlan?.status === 'ready'"
      v-model="retirementMonteCarloOpen"
      :inputs="retirementMonteCarloInputs"
      :scenario-name="activeScenario.name"
      :start-year="retirementPlan.year"
      :years="retirementPlan.result.inputs.years"
      :deterministic-values="retirementDeterministicPortfolio"
    />

    <AppBottomSheet v-model="detailSheetOpen" width="56rem" :title="detailSheetTitle">
      <div class="projection-detail-sheet detail-sheet-content">
        <section v-if="detailSheetKind === 'cash'" class="detail-sheet-section">
          <StrategyHorizonSwitch
            class="detail-horizon-options"
            :model-value="activeScenario.horizonYears"
            @update:model-value="updateScenario({ horizonYears: $event })"
          />
          <StrategyProjectionChart
            :as-of-date="projectionAsOfDate"
            :strategy-points="cashProjectionPoints"
            :baseline-points="baselineCashProjectionPoints"
            :baseline-label="t('whatIf.strategy.currentPath')"
            :strategy-label="t('whatIf.strategy.strategyPath')"
            :aria-label="t('whatIf.strategy.cashChartAria')"
          />
          <div class="result-breakdown four-values">
            <span class="projected-value-kpi">
              <small class="app-caption">{{
                t('whatIf.strategy.projectedCashAtHorizon', {
                  years: activeScenario.horizonYears,
                })
              }}</small>
              <strong class="app-row-value">{{ formatCurrency(projection.strategy.cash) }}</strong>
              <small class="app-caption">{{
                t('whatIf.strategy.inTodaysMoney', {
                  value: formatCurrency(finalProjectionPoint.realCash),
                })
              }}</small>
            </span>
            <span>
              <small class="app-caption">{{ t('whatIf.strategy.startingValue') }}</small>
              <strong class="app-row-value">{{ formatCurrency(startingPosition.cash) }}</strong>
            </span>
            <span>
              <small class="app-caption">{{ t('whatIf.strategy.cashContributions') }}</small>
              <strong class="app-row-value">{{
                formatCurrency(projection.strategy.cashContributions)
              }}</strong>
            </span>
            <span>
              <small class="app-caption">{{ t('whatIf.strategy.cashGrowth') }}</small>
              <strong class="app-row-value">{{
                formatCurrency(projection.strategy.cashGrowth)
              }}</strong>
            </span>
          </div>
          <q-select
            :model-value="activeScenario.cashTargetMonths"
            :options="cashTargetOptions"
            emit-value
            map-options
            outlined
            :label="t('whatIf.strategy.emergencyFundTarget')"
            @update:model-value="updateScenario({ cashTargetMonths: $event })"
          />
        </section>

        <section
          v-if="['freedom', 'projection'].includes(detailSheetKind)"
          class="detail-sheet-section"
        >
          <div v-if="detailSheetKind === 'freedom'" class="freedom-view-row">
            <AppPeriodSwitch
              v-model="freedomView"
              variant="compact"
              :options="freedomViewOptions"
              :aria-label="t('whatIf.strategy.freedomView.label')"
            />
          </div>
          <template v-if="detailSheetKind === 'freedom' && freedomView === 'retirement'">
            <q-btn
              v-if="retirementPlan?.status === 'ready'"
              outline
              no-caps
              no-wrap
              color="primary"
              icon="insights"
              :label="t('whatIf.strategy.monteCarlo.action')"
              @click="openRetirementMonteCarlo"
            />
            <StrategyRetirementPanel
              v-if="retirementPlan?.status === 'ready'"
              :plan="retirementPlan"
              :state="retirementState"
              @update="updateRetirement"
              @reset-field="resetRetirementField"
              @reset-all="resetRetirement"
            />
            <template v-else>
              <p class="app-caption retirement-unavailable">
                {{
                  t(`whatIf.strategy.retirement.unavailable.${retirementPlan?.reason || 'invalid'}`)
                }}
              </p>
              <InlineValueEdit
                :value="retirementPlan?.year ?? 0"
                :label="t('whatIf.strategy.retirement.year')"
                :parse="parseRetirementYear"
                :step="1"
                inputmode="numeric"
                @save="updateRetirement({ retirementYear: $event })"
              >
                <strong class="app-row-value">{{ retirementPlan?.year ?? '—' }}</strong>
                <q-icon name="edit" aria-hidden="true" />
              </InlineValueEdit>
              <q-btn
                flat
                dense
                no-caps
                color="primary"
                :label="t('whatIf.strategy.retirement.resetAll')"
                @click="resetRetirement"
              />
            </template>
          </template>
          <template v-else>
            <div class="detail-projection-controls">
              <StrategyHorizonSwitch
                class="detail-horizon-options"
                :model-value="activeScenario.horizonYears"
                @update:model-value="updateScenario({ horizonYears: $event })"
              />
              <q-btn
                outline
                no-caps
                no-wrap
                color="primary"
                icon="insights"
                :label="t('whatIf.strategy.monteCarlo.action')"
                @click="openMonteCarlo('investments')"
              />
              <StrategyProjectionViewSwitch
                v-model="projectionChartMode"
                class="detail-view-switch"
              />
            </div>
            <StrategyProjectionChart
              :as-of-date="projectionAsOfDate"
              :strategy-points="availableWealthProjectionPoints"
              :baseline-points="baselineAvailableWealthProjectionPoints"
              :mode="projectionChartMode"
              :baseline-label="t('whatIf.strategy.currentPath')"
              :strategy-label="t('whatIf.strategy.strategyPath')"
              :aria-label="t('whatIf.strategy.freedomChartAria')"
            />
            <div class="result-breakdown four-values">
              <span class="projected-value-kpi">
                <small class="app-caption">{{
                  t('whatIf.strategy.projectedAvailableWealthAtHorizon', {
                    years: activeScenario.horizonYears,
                  })
                }}</small>
                <strong class="app-row-value">{{
                  formatCurrency(availableWealthSummary.projected)
                }}</strong>
                <small class="app-caption">{{
                  t('whatIf.strategy.inTodaysMoney', {
                    value: formatCurrency(availableWealthSummary.projectedReal),
                  })
                }}</small>
              </span>
              <span
                ><small class="app-caption">{{ t('whatIf.strategy.startingValue') }}</small
                ><strong class="app-row-value">{{
                  formatCurrency(availableWealthSummary.starting)
                }}</strong></span
              >
              <span
                ><small class="app-caption">{{ t('whatIf.strategy.contributions') }}</small
                ><strong class="app-row-value">{{
                  formatCurrency(availableWealthSummary.contributions)
                }}</strong></span
              >
              <span
                ><small class="app-caption">{{ t('whatIf.strategy.growth') }}</small
                ><strong class="app-row-value">{{
                  formatCurrency(availableWealthSummary.growth)
                }}</strong></span
              >
            </div>
          </template>
        </section>

        <section v-if="detailSheetKind === 'netWorth'" class="detail-sheet-section">
          <div class="detail-projection-controls">
            <StrategyHorizonSwitch
              class="detail-horizon-options"
              :model-value="activeScenario.horizonYears"
              @update:model-value="updateScenario({ horizonYears: $event })"
            />
            <q-btn
              outline
              no-caps
              no-wrap
              color="primary"
              icon="insights"
              :label="t('whatIf.strategy.monteCarlo.action')"
              @click="openMonteCarlo('netWorth')"
            />
            <StrategyProjectionViewSwitch v-model="netWorthChartMode" class="detail-view-switch" />
          </div>
          <StrategyProjectionChart
            :as-of-date="projectionAsOfDate"
            :strategy-points="netWorthPoints"
            :baseline-points="baselineNetWorthPoints"
            :mode="netWorthChartMode"
            :breakdown-types="netWorthBreakdownTypes"
            :baseline-label="t('whatIf.strategy.currentPath')"
            :strategy-label="t('whatIf.strategy.strategyPath')"
            :aria-label="t('whatIf.strategy.netWorthChartAria')"
          />
          <div class="detail-values large-detail-values">
            <span class="projected-value-kpi">
              <small class="app-caption">{{
                t('whatIf.strategy.projectedInvestmentAtHorizon', {
                  years: activeScenario.horizonYears,
                })
              }}</small>
              <strong class="app-row-value">{{ formatCurrency(projectedNetWorth) }}</strong>
              <small class="app-caption">{{
                t('whatIf.strategy.inTodaysMoney', {
                  value: formatCurrency(projectedRealNetWorth),
                })
              }}</small>
            </span>
            <span
              ><small class="app-caption">{{ t('whatIf.strategy.currentNetWorth') }}</small
              ><strong class="app-row-value">{{ formatCurrency(currentNetWorth) }}</strong></span
            >
            <span
              ><small class="app-caption">{{ t('whatIf.strategy.projectedGrowthLabel') }}</small
              ><strong class="app-row-value">{{
                formatCurrency(projectedNetWorth - currentNetWorth)
              }}</strong></span
            >
          </div>
        </section>

        <section
          v-if="hasStrategyDebts && ['debt', 'projection'].includes(detailSheetKind)"
          class="detail-sheet-section"
        >
          <p class="app-caption">{{ t('whatIf.strategy.debtOrderNote') }}</p>
          <ol class="debt-order-list">
            <li v-for="(row, index) in debtOrderRows" :key="row.id">
              <strong class="app-row-title">{{ index + 1 }}. {{ row.name }}</strong>
              <small class="app-caption">{{ row.detail }}</small>
            </li>
          </ol>
          <template v-if="debtPayoffChart.normalSchedule.length">
            <MortgageComparisonChart
              :normal-schedule="debtPayoffChart.normalSchedule"
              :accelerated-schedule="debtPayoffChart.acceleratedSchedule"
              :starting-balance="debtPayoffChart.startingBalance"
              :current-date="debtPayoffChart.currentDate"
              :show-current-marker="false"
              :normal-label="t('whatIf.strategy.debtProjection.normalPayment')"
              :accelerated-label="t('whatIf.strategy.debtProjection.withExtraPayment')"
              :aria-label="t('whatIf.strategy.debtProjection.chartAria')"
            />
            <div class="result-breakdown debt-result-breakdown">
              <span class="projected-value-kpi"
                ><small class="app-caption">{{ t('whatIf.strategy.finishEarlier') }}</small
                ><strong class="app-row-value">{{
                  formatDuration(strategyDebtPayoff.monthsEarlier, t)
                }}</strong></span
              >
              <span
                ><small class="app-caption">{{
                  t('whatIf.strategy.debtProjection.normalPayoff')
                }}</small
                ><strong class="app-row-value">{{
                  formatMonthYear(debtPayoffChart.normalPayoffDate)
                }}</strong></span
              >
              <span
                ><small class="app-caption">{{
                  t('whatIf.strategy.debtProjection.strategyPayoff')
                }}</small
                ><strong class="app-row-value">{{
                  formatMonthYear(strategyDebtPayoff.allPaidDate)
                }}</strong></span
              >
              <span
                ><small class="app-caption">{{ t('whatIf.strategy.interestSaved') }}</small
                ><strong class="app-row-value">{{
                  formatCurrency(strategyDebtPayoff.interestSaved)
                }}</strong></span
              >
            </div>
          </template>
          <div v-else class="debt-projection-fallback">
            <q-icon name="info_outline" />
            <div>
              <p>{{ t('whatIf.strategy.debtDisclaimer') }}</p>
            </div>
          </div>
        </section>

        <StrategyMilestoneCard
          v-if="detailSheetOutcome"
          :milestone="detailSheetOutcome"
          :milestone-label="t('whatIf.strategy.milestone')"
          :today-label="t('progress.today')"
          :goal-reached-label="t('whatIf.strategy.goalReached')"
          :progress-label="t('whatIf.strategy.milestoneProgress')"
          :calculation-info-label="t('whatIf.strategy.calculationInfoAction')"
          @calculation-info="calculationInfoDialogOpen = true"
        />
      </div>
    </AppBottomSheet>

    <AppBottomSheet v-model="debtInfoDialogOpen" :title="t('whatIf.strategy.debtInfoTitle')">
      <div class="app-info-copy">
        <p>{{ debtInfoText }}</p>
      </div>
    </AppBottomSheet>

    <AppBottomSheet v-model="freedomInfoDialogOpen" :title="t('whatIf.strategy.freedomInfoTitle')">
      <template #leading>
        <span class="mini-icon freedom"><q-icon name="flight_takeoff" /></span>
      </template>
      <div class="app-info-copy freedom-info-copy">
        <p>{{ t('whatIf.strategy.freedomInfoDescription') }}</p>
        <div>
          <strong>{{ t('whatIf.strategy.freedomInfoIncludedTitle') }}</strong>
          <p>{{ t('whatIf.strategy.freedomInfoIncluded') }}</p>
        </div>
        <div>
          <strong>{{ t('whatIf.strategy.freedomInfoExcludedTitle') }}</strong>
          <p>{{ t('whatIf.strategy.freedomInfoExcluded') }}</p>
        </div>
      </div>
    </AppBottomSheet>

    <AppBottomSheet
      v-model="calculationInfoDialogOpen"
      :title="t('whatIf.strategy.calculationInfoTitle')"
    >
      <div class="app-info-copy">
        <p>
          {{
            t('whatIf.strategy.calculationInfoDescription', {
              inflation: Number(activeScenario.inflationAnnualPercent).toFixed(1),
            })
          }}
        </p>
        <p>{{ t('whatIf.strategy.calculationInfoFormula') }}</p>
      </div>
    </AppBottomSheet>

    <q-dialog v-model="investmentTypeDialogOpen">
      <q-card class="investment-type-dialog">
        <q-btn
          flat
          round
          dense
          icon="close"
          class="dialog-close"
          :aria-label="t('common.cancel')"
          v-close-popup
        />
        <q-card-section class="investment-dialog-heading">
          <h2 class="app-card-title">{{ t('whatIf.strategy.addInvestmentTypeTitle') }}</h2>
          <p class="app-card-subtitle">{{ t('whatIf.strategy.addInvestmentTypeDescription') }}</p>
        </q-card-section>
        <q-card-section class="investment-dialog-options">
          <button
            v-for="option in sheetMixOptions"
            :key="option.value"
            type="button"
            :class="{ selected: pendingInvestmentType === option.value }"
            @click="pendingInvestmentType = option.value"
          >
            <span class="mini-icon invest"><q-icon :name="option.icon" /></span>
            <span>
              <strong>{{ option.label }}</strong>
            </span>
            <q-icon
              :name="
                pendingInvestmentType === option.value ? 'check_circle' : 'radio_button_unchecked'
              "
            />
          </button>
        </q-card-section>
        <q-card-actions class="investment-dialog-actions">
          <q-btn outline no-caps :label="t('common.cancel')" v-close-popup />
          <q-btn
            unelevated
            no-caps
            color="primary"
            :label="t('common.add')"
            :disable="!pendingInvestmentType"
            @click="confirmInvestmentType"
          />
        </q-card-actions>
      </q-card>
    </q-dialog>

    <q-dialog v-model="initialScenarioDialogOpen" persistent>
      <q-card class="scenario-name-dialog">
        <q-btn
          flat
          round
          dense
          icon="close"
          class="dialog-close"
          :aria-label="t('common.close')"
          :disable="whatIfStore.saving"
          @click="closeInitialScenarioDialog"
        />
        <q-card-section>
          <h2 class="app-card-title">{{ t('whatIf.strategy.nameFirstScenario') }}</h2>
          <p class="app-card-subtitle">{{ t('whatIf.strategy.nameFirstScenarioDescription') }}</p>
          <q-input
            v-model="initialScenarioName"
            outlined
            autofocus
            maxlength="80"
            :label="t('whatIf.strategy.scenarioName')"
            @keyup.enter="confirmInitialScenario"
          />
        </q-card-section>
        <q-card-actions align="right">
          <q-btn
            unelevated
            no-caps
            color="primary"
            :label="t('common.continue')"
            :disable="!initialScenarioName.trim() || whatIfStore.saving"
            :loading="whatIfStore.saving"
            @click="confirmInitialScenario"
          />
        </q-card-actions>
      </q-card>
    </q-dialog>
  </q-page>
</template>

<script setup>
import AppBottomSheet from '@/components/ui/AppBottomSheet.vue'
import { useWorkspaceContext } from '@/composables/useWorkspaceContext'
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import { useQuasar } from 'quasar'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import AppPageHeader from '@/components/layout/AppPageHeader.vue'
import { useScenarioDraft } from '@/composables/useScenarioDraft'
import * as settingsEdit from '@/domain/financial/strategy-settings'
import StrategyAllocationBar from '@/components/what-if/StrategyAllocationBar.vue'
import AppCard from '@/components/ui/AppCard.vue'
import AppPeriodSwitch from '@/components/ui/AppPeriodSwitch.vue'
import MortgageComparisonChart from '@/components/liabilities/MortgageComparisonChart.vue'
import StrategyAllocationRow from '@/components/what-if/StrategyAllocationRow.vue'
import StrategyAssetAssumptions from '@/components/what-if/StrategyAssetAssumptions.vue'
import StrategyHorizonSwitch from '@/components/what-if/StrategyHorizonSwitch.vue'
import StrategyMilestoneCard from '@/components/what-if/StrategyMilestoneCard.vue'
import StrategyProjectionChart from '@/components/what-if/StrategyProjectionChart.vue'
import StrategyProjectionViewSwitch from '@/components/what-if/StrategyProjectionViewSwitch.vue'
import StrategyRetirementPanel from '@/components/what-if/StrategyRetirementPanel.vue'
import InlineValueEdit from '@/components/financial/InlineValueEdit.vue'
import { useRetirementPlanState } from '@/composables/useRetirementPlanState'
import { buildRetirementPlan } from '@/domain/financial/retirement-plan'
import StrategyScenarioActions from '@/components/what-if/StrategyScenarioActions.vue'
import { liabilityCategoryName } from '@/config/liability-categories'
import {
  buildStrategyCalculationContext,
  extractPositionLiabilities,
} from '@/domain/financial/calculation-context'
import { buildStrategySimulation } from '@/domain/financial/strategy-projection'
import { calculateStrategyDebtPayoff } from '@/domain/financial/debt-payoff'
import {
  financialYearAvailableIncomeValue,
  financialYearExpenseNecessityValue,
  financialYearFlowValue,
  currentFinancialMonth,
} from '../../functions/shared/positions/annual-projection.js'
import {
  calculateInflationAdjustedCoverage,
  calculateInflationFactorAtMonth,
  availableWealthOfPoint,
  findCoverageTargetMonth,
  findLatestObservedPositionMonth,
  calculatePresentValue,
  simulateAllocationStrategy,
  calculateStrategyNetWorthFixedValues,
  calculateStrategyNetWorthProjection,
} from '../../functions/shared/plan/strategy-simulation.js'
import {
  calculateSavingsCapacityScenario,
  defaultStrategyScenario,
  investmentTypeDefinitions,
  normalizeStrategyForOptions,
  normalizeStrategyScenario,
  resolveCashAnnualReturnPercent,
  usesModelReturn,
} from '../../functions/shared/plan/what-if.js'
import { calculateMilestoneProgress } from '@/domain/milestones/calculations'
import { displayProgressPercent } from '../../functions/shared/progress/metrics.js'
import { useFinancialModel } from '@/composables/useFinancialModel'
import { useAssetsStore } from '@/stores/assets-store'
import { useLiabilitiesStore } from '@/stores/liabilities-store'
import { useWhatIfStore } from '@/stores/what-if-store'
import { ACCENT_COLORS } from '@/config/chart-theme'
import { formatCurrency, formatMonthYear, formatDuration } from '@/utils/formatters'
import { financialMonthForWorkspace, isDemoWorkspaceId } from '@/domain/access/demo-workspace'
import { financialAsOfDate } from '@/domain/financial/as-of-date'

const StrategyRetirementMonteCarloDialog = defineAsyncComponent(
  () => import('@/components/what-if/StrategyRetirementMonteCarloDialog.vue'),
)
const StrategyMonteCarloDialog = defineAsyncComponent(
  () => import('@/components/what-if/StrategyMonteCarloDialog.vue'),
)

const $q = useQuasar()
const { t } = useI18n()
const router = useRouter()
const model = useFinancialModel()
const assetsStore = useAssetsStore()
const liabilitiesStore = useLiabilitiesStore()
const whatIfStore = useWhatIfStore()
const pageError = ref(null)
const freedomInfoDialogOpen = ref(false)
const calculationInfoDialogOpen = ref(false)
const debtInfoDialogOpen = ref(false)
const investmentTypeDialogOpen = ref(false)
const pendingInvestmentType = ref(null)
const initialScenarioDialogOpen = ref(false)
const initialScenarioName = ref('')
const projectionChartMode = ref('total')
const netWorthChartMode = ref('total')
const allocationSheetOpen = ref(false)
const settingsDraft = useScenarioDraft({
  source: () => activeScenario.value,
  normalize: normalizeStrategyScenario,
  save: (next) => persist(replaceScenario(next)),
})
const sheetScenario = settingsDraft.scenario
const settingsSaving = settingsDraft.saving
const settingsTab = ref('allocation')
const STATUS_ICONS = { positive: 'check_circle', progress: 'schedule', negative: 'error_outline' }
const { workspaceId, selectedMemberId } = useWorkspaceContext()
const allocationLabels = computed(() => ({
  cash: t('whatIf.cash.title'),
  invest: t('whatIf.strategy.investments'),
  debt: t('whatIf.debt.title'),
}))
const investmentMixOpen = ref(false)
const detailSheetOpen = ref(false)
const detailSheetKind = ref('projection')
const selectedDesktopOutcomeKind = ref('freedom')
const capacityPeriod = ref('monthly')
const capacityPeriodOptions = computed(() => [
  { value: 'annual', label: t('dashboard.costOfLife.annual') },
  { value: 'monthly', label: t('dashboard.costOfLife.monthly') },
])
const periodMonths = computed(() => (capacityPeriod.value === 'annual' ? 12 : 1))
const periodShortLabel = computed(() =>
  t(capacityPeriod.value === 'annual' ? 'whatIf.perYearShort' : 'whatIf.perMonthShort'),
)
const config = computed(() => whatIfStore.config)
const financialYear = computed(() => model.plan.value)
const loading = computed(
  () =>
    model.isPending.value || assetsStore.loading || whatIfStore.loading || liabilitiesStore.loading,
)
const error = computed(
  () =>
    pageError.value ||
    assetsStore.error ||
    whatIfStore.error ||
    (model.hasError.value ? model.error.value || true : null),
)
const activeScenario = computed(
  () =>
    config.value.scenarios.find(({ id }) => id === config.value.activeScenarioId) ||
    config.value.scenarios[0],
)
const positionMonth = computed(() =>
  findLatestObservedPositionMonth(
    financialYear.value,
    financialMonthForWorkspace(workspaceId.value, currentFinancialMonth()),
  ),
)
const calculationContext = computed(() =>
  buildStrategyCalculationContext({
    financialYear: financialYear.value,
    month: positionMonth.value,
    memberId: selectedMemberId.value,
    cashAssets: assetsStore.itemsForCategory('cash'),
    realEstateAssets: assetsStore.itemsForCategory('real_estate'),
  }),
)
const startingPosition = computed(() => calculationContext.value.startingPosition)
const strategySimulation = computed(() =>
  buildStrategySimulation({
    financialYear: financialYear.value,
    month: positionMonth.value,
    memberId: selectedMemberId.value,
    scenario: activeScenario.value,
    cashAssets: assetsStore.itemsForCategory('cash'),
    realEstateAssets: assetsStore.itemsForCategory('real_estate'),
    asOfDate: financialAsOfDate(workspaceId.value),
    liabilityModels: liabilitiesStore.allItems,
    resolveCategoryName: (categoryId) => liabilityCategoryName(categoryId, t),
  }),
)
const suggestedCashAnnualReturnPercent = computed(
  () => strategySimulation.value.suggestedCashAnnualReturnPercent,
)
const cashModelReturnPercent = computed(() => strategySimulation.value.cashModelReturnPercent)
const sheetCashReturnOverridden = computed(() =>
  Object.hasOwn(sheetScenario.value, 'cashAnnualReturnPercent'),
)
// With a model, Cash follows it until the scenario sets its own return.
const sheetUsesCashModelReturn = computed(
  () => cashModelReturnPercent.value != null && !sheetCashReturnOverridden.value,
)
const sheetCashAnnualReturnPercent = computed(() =>
  resolveCashAnnualReturnPercent(sheetScenario.value, suggestedCashAnnualReturnPercent.value),
)
const effectiveCashAnnualReturnPercent = computed(
  () => strategySimulation.value.input.scenario.cashAnnualReturnPercent,
)
const simulation = computed(() =>
  calculateSavingsCapacityScenario({
    availableIncome: financialYearAvailableIncomeValue(financialYear.value, selectedMemberId.value),
    costOfLife: financialYearFlowValue(financialYear.value, 'expenses', selectedMemberId.value),
    discretionary: financialYearExpenseNecessityValue(
      financialYear.value,
      'lifestyle',
      selectedMemberId.value,
    ),
    reductionPercent: config.value.discretionaryReductionPercent,
  }),
)
const annualIncome = computed(() =>
  financialYearAvailableIncomeValue(financialYear.value, selectedMemberId.value),
)
const annualCostOfLife = computed(() =>
  financialYearFlowValue(financialYear.value, 'expenses', selectedMemberId.value),
)
const annualSavings = computed(() => annualIncome.value - annualCostOfLife.value)
const monthlySavings = computed(() => Math.max(0, simulation.value.currentSavingsCapacity))
const strategyDebts = computed(() => strategySimulation.value.debts)
const hasStrategyDebts = computed(() => strategyDebts.value.length > 0)
const allocation = computed(() => strategySimulation.value.allocation)
// The Settings sheet reads and edits the draft; the rest of the page keeps the persisted scenario.
const sheetAllocation = computed(() =>
  normalizeStrategyForOptions(sheetScenario.value.allocation, {
    cash: true,
    debt: hasStrategyDebts.value,
  }),
)
// Shared by the deterministic projection and Monte Carlo, so both run from the same inputs.
const strategySimulationInput = computed(() => strategySimulation.value.input)
const projection = computed(() => simulateAllocationStrategy(strategySimulationInput.value))
// Valuation date of the projections: month 0 of every chart.
const projectionAsOfDate = computed(() => financialAsOfDate(workspaceId.value))
// The line without the strategy: nothing is saved, so repaid installments are not saved either.
const baselineProjection = computed(() =>
  simulateAllocationStrategy({
    ...strategySimulationInput.value,
    scenario: { ...strategySimulationInput.value.scenario, freedDebtPayments: 'spend' },
    simulatedMonthlySavings: 0,
  }),
)
const strategyDebtPayoff = computed(() =>
  calculateStrategyDebtPayoff({
    debts: strategyDebts.value,
    extraMonthlyPayment: monthlyFor(allocation.value.debt),
    asOfDate: financialAsOfDate(workspaceId.value),
  }),
)
// All the debts as one, for the chart and its figures.
const debtPayoffChart = computed(() => strategyDebtPayoff.value.combined)
// Each debt in the order it is repaid, with its own payoff date.
const debtOrderRows = computed(() =>
  strategyDebtPayoff.value.order.map((id) => {
    const debt = strategyDebts.value.find((candidate) => candidate.id === id)
    return {
      id,
      name: debt.name,
      detail: t('whatIf.strategy.debtProjection.orderRow', {
        rate: formatNumber(debt.detail.mortgage.annualInterestRate),
        balance: formatCurrency(debt.balance),
        date: formatMonthYear(strategyDebtPayoff.value.debts[id]?.accelerated.payoffDate),
      }),
    }
  }),
)
const debtInfoText = computed(() =>
  debtPayoffChart.value.normalSchedule.length
    ? t('whatIf.strategy.modeledDebtDisclaimer')
    : t('whatIf.strategy.debtDisclaimer'),
)
// The investment types Available Wealth counts (Business equity is not one of them).
const FREEDOM_BREAKDOWN_TYPES = ['stockMarket', 'realEstate', 'fixedIncome', 'crypto', 'other']
// Freedom charts Available Wealth: Cash plus the investments Freedom counts, never Business equity.
const availableWealthProjectionPoints = computed(() =>
  projection.value.strategy.points.map((point) => ({
    month: point.month,
    value: availableWealthOfPoint(point),
    breakdown: {
      cash: point.cash,
      ...Object.fromEntries(
        FREEDOM_BREAKDOWN_TYPES.map((type) => [type, point.investmentBalances[type] || 0]),
      ),
    },
  })),
)
const baselineAvailableWealthProjectionPoints = computed(() =>
  baselineProjection.value.strategy.points.map((point) => ({
    month: point.month,
    value: availableWealthOfPoint(point),
  })),
)
const availableWealthSummary = computed(() => {
  const { strategy } = projection.value
  const final = finalProjectionPoint.value
  const starting = availableWealthOfPoint(strategy.monthlyPoints[0])
  const projected = availableWealthOfPoint(final)
  const contributions = strategy.availableWealthContributions
  return {
    starting,
    projected,
    projectedReal: final.realCash + final.realInvestableValue,
    contributions,
    growth: projected - starting - contributions,
  }
})
const cashProjectionPoints = computed(() =>
  projection.value.strategy.points.map(({ month, cash }) => ({ month, value: cash })),
)
const baselineCashProjectionPoints = computed(() =>
  baselineProjection.value.strategy.points.map(({ month, cash }) => ({ month, value: cash })),
)

const scenarioOptions = computed(() =>
  config.value.scenarios.map(({ id, name }) => ({ value: id, label: name })),
)
const freedDebtPaymentOptions = computed(() =>
  ['save', 'spend'].map((value) => ({
    value,
    label: t(`whatIf.strategy.freedDebtPayments.${value}.label`),
    description: t(`whatIf.strategy.freedDebtPayments.${value}.description`),
  })),
)
const cashTargetOptions = computed(() =>
  [3, 6, 12].map((months) => ({
    value: months,
    label: t('whatIf.strategy.monthsValue', { months }),
  })),
)
const mixMeta = {
  stockMarket: {
    labelKey: 'plan.investments.stockMarket',
    icon: 'trending_up',
    tone: 'stock-market',
  },
  realEstate: { labelKey: 'plan.investments.realEstate', icon: 'apartment', tone: 'real-estate' },
  fixedIncome: {
    labelKey: 'plan.investments.fixedIncome',
    icon: 'account_balance',
    tone: 'fixed-income',
  },
  crypto: { labelKey: 'plan.investments.crypto', icon: 'currency_bitcoin', tone: 'crypto' },
  businessEquity: {
    labelKey: 'plan.investments.businessEquity',
    icon: 'business_center',
    tone: 'business',
  },
  other: { labelKey: 'plan.investments.other', icon: 'category', tone: 'other' },
}
const sheetMix = computed(() =>
  Object.entries(sheetScenario.value.investmentMix).map(([id, value]) => ({
    id,
    ...mixMeta[id],
    label: t(mixMeta[id].labelKey),
    description: t(`whatIf.strategy.investmentTypes.${id}`),
    ...value,
  })),
)
// The return the financial model gives each investment type; only real estate has one so far.
const modelReturnByType = computed(() => ({
  realEstate: strategySimulation.value.realEstateModelReturnPercent,
}))
const sheetReturnEntries = computed(() =>
  investmentTypeDefinitions.map(({ id, returnPercent, volatilityPercent }) => {
    const annualReturnPercent = sheetScenario.value.investmentReturns?.[id] ?? returnPercent
    const modelReturnPercent = modelReturnByType.value[id] ?? null
    const useModelReturn = modelReturnPercent != null && usesModelReturn(sheetScenario.value, id)
    return {
      id,
      ...mixMeta[id],
      label: t(mixMeta[id].labelKey),
      description: t(`whatIf.strategy.investmentTypes.${id}`),
      annualReturnPercent,
      annualVolatilityPercent:
        sheetScenario.value.investmentVolatilities?.[id] ?? volatilityPercent,
      modelReturnPercent,
      useModelReturn,
      headlineReturnPercent: useModelReturn ? modelReturnPercent : annualReturnPercent,
    }
  }),
)
const sheetMixOptions = computed(() =>
  investmentTypeDefinitions
    .filter(({ id }) => !sheetScenario.value.investmentMix[id])
    .map(({ id }) => ({
      value: id,
      label: t(mixMeta[id].labelKey),
      icon: mixMeta[id].icon,
    })),
)
// Freedom starts from the current Financial Model: `financialYear` is the in-memory model plan,
// which carries the current classification and mortgage links. Recorded history is never read.
const currentMilestones = computed(() =>
  calculateMilestoneProgress({
    financialYear: financialYear.value,
    month: positionMonth.value,
    memberId: selectedMemberId.value,
  }),
)
const freedomMilestone = computed(() => {
  const relevant = currentMilestones.value.filter(
    ({ family, relevant: applies }) => family === 'freedom' && applies,
  )
  return relevant.find(({ reached }) => !reached) || relevant.at(-1) || null
})
// Cost of Life and target of the Freedom milestone, shared by the deterministic Freedom outcome and
// Monte Carlo. Both read the same gross Available Wealth of every projected month.
const freedomContext = computed(() => {
  if (!freedomMilestone.value) return null
  const annualCost = simulation.value.monthlyCostOfLife * 12
  return {
    currentPeriodCost: annualCost,
    target: freedomMilestone.value.target,
  }
})
// Month in which the projection reaches the Freedom target; the default retirement year follows it.
const freedomReachedMonth = computed(() => {
  if (!freedomMilestone.value || !freedomContext.value) return null
  return findCoverageTargetMonth({
    monthlyPoints: projection.value.strategy.monthlyPoints,
    currentPeriodCost: freedomContext.value.currentPeriodCost,
    annualInflationPercent: activeScenario.value.inflationAnnualPercent,
    target: freedomMilestone.value.target,
    periodCosts: projection.value.monthlyCosts.map((cost) => cost * 12),
  })
})

// Freedom view: how many years the wealth funds, or whether it sustains a retirement.
const freedomView = ref('years')
const freedomViewOptions = computed(() => [
  { value: 'years', label: t('whatIf.strategy.freedomView.years') },
  { value: 'retirement', label: t('whatIf.strategy.freedomView.retirement') },
])
const retirementScopeKey = () =>
  `${workspaceId.value}|${selectedMemberId.value}|${activeScenario.value.id}`
const {
  state: retirementState,
  update: updateRetirement,
  resetField: resetRetirementField,
  resetAll: resetRetirement,
} = useRetirementPlanState(retirementScopeKey)

// The projection up to `months`: the one on screen when it reaches that far, otherwise a longer one
// run only for this hypothesis. The saved scenario never changes.
function retirementProjectionUntil(months) {
  const current = projection.value
  if (current.strategy.monthlyPoints.length > months) {
    return { monthlyPoints: current.strategy.monthlyPoints, debtPlan: current.debtPlan }
  }
  const longer = simulateAllocationStrategy({
    ...strategySimulationInput.value,
    scenario: {
      ...strategySimulationInput.value.scenario,
      horizonYears: Math.ceil((months + 1) / 12),
    },
  })
  return { monthlyPoints: longer.strategy.monthlyPoints, debtPlan: longer.debtPlan }
}
const retirementLiabilities = computed(() => {
  const present = extractPositionLiabilities(
    financialYear.value,
    positionMonth.value,
    selectedMemberId.value,
  )
  const modeled = new Set(strategyDebts.value.map(({ id }) => id))
  return {
    present: present.length > 0,
    allModeled: present.every(({ id }) => modeled.has(id)),
  }
})
const retirementPlan = computed(() =>
  freedomView.value === 'retirement'
    ? buildRetirementPlan({
        state: retirementState.value,
        asOfDate: financialAsOfDate(workspaceId.value),
        reachedMonth: freedomReachedMonth.value,
        horizonYears: activeScenario.value.horizonYears,
        projectionUntil: retirementProjectionUntil,
        scenario: strategySimulationInput.value.scenario,
        liabilities: retirementLiabilities.value,
      })
    : null,
)
function parseRetirementYear(raw) {
  const value = raw === '' || raw === null ? NaN : Number(raw)
  return Number.isInteger(value) ? value : null
}
// Monte Carlo of the whole cycle: the accumulation up to the retirement month and the withdrawals.
// A user-set portfolio is fixed in every simulation; a linked one is what each simulation earns.
const retirementMonteCarloMounted = ref(false)
const retirementMonteCarloOpen = ref(false)
function openRetirementMonteCarlo() {
  retirementMonteCarloMounted.value = true
  retirementMonteCarloOpen.value = true
}
// The dialog belongs to a ready retirement plan: leaving the view or an invalid year closes it.
watch(
  () => freedomView.value === 'retirement' && retirementPlan.value?.status === 'ready',
  (available) => {
    if (!available) retirementMonteCarloOpen.value = false
  },
)
const retirementMonteCarloInputs = computed(() => {
  const plan = retirementPlan.value
  const { scenario, ...input } = strategySimulationInput.value
  const {
    annualCostAtRetirement,
    annualOtherIncomeAtRetirement,
    strategy,
    withdrawalRatePercent,
    inflationAnnualPercent,
    years,
  } = plan.result.inputs
  return {
    workspaceId: workspaceId.value,
    memberId: selectedMemberId.value,
    simulation: {
      kind: 'retirement',
      ...input,
      // Only what the simulation reads: the horizon is the retirement month, not the saved one.
      scenario: {
        id: scenario.id,
        allocation: scenario.allocation,
        investmentMix: scenario.investmentMix,
        investmentReturns: scenario.investmentReturns,
        investmentVolatilities: scenario.investmentVolatilities,
        cashAnnualReturnPercent: scenario.cashAnnualReturnPercent,
        inflationAnnualPercent: scenario.inflationAnnualPercent,
        freedDebtPayments: scenario.freedDebtPayments,
      },
      retirement: {
        month: plan.month,
        inputs: {
          annualCostAtRetirement,
          annualOtherIncomeAtRetirement,
          strategy,
          withdrawalRatePercent,
          inflationAnnualPercent,
          years,
        },
        balances: plan.linked.startingPortfolio ? null : plan.composition.balances,
      },
    },
  }
})
const retirementDeterministicPortfolio = computed(() => {
  const rows = retirementPlan.value?.result.years ?? []
  return [
    ...rows.map(({ openingPortfolio }) => openingPortfolio),
    rows.at(-1)?.closingPortfolio ?? 0,
  ]
})
const monteCarloFreedomTitle = computed(() =>
  freedomMilestone.value
    ? t('whatIf.strategy.freedomMilestoneTitle', { years: freedomMilestone.value.target })
    : '',
)
const monteCarloMeasure = ref('investments')
function openMonteCarlo(measure) {
  monteCarloMeasure.value = measure
  monteCarloMounted.value = true
  monteCarloOpen.value = true
}
watch(workspaceId, () => {
  monteCarloOpen.value = false
})
const currentAssets = computed(() => calculationContext.value.currentAssets)
const currentLiabilities = computed(() => calculationContext.value.currentLiabilities)
const currentRealEstate = computed(() => calculationContext.value.currentRealEstate)
const modeledRealEstateAssets = computed(() => calculationContext.value.modeledRealEstateAssets)
const currentNetWorth = computed(() => calculationContext.value.currentNetWorth)
const netWorthProjection = computed(() =>
  calculateStrategyNetWorthProjection({
    currentNetWorth: currentNetWorth.value,
    currentAssets: currentAssets.value,
    currentLiabilities: currentLiabilities.value,
    currentRealEstate: currentRealEstate.value,
    strategy: projection.value.strategy,
    debtPlan: projection.value.debtPlan,
    realEstateAssets: modeledRealEstateAssets.value,
    asOfDate: financialAsOfDate(workspaceId.value),
  }),
)
const netWorthPoints = computed(() => netWorthProjection.value.points)
const baselineNetWorthProjection = computed(() =>
  calculateStrategyNetWorthProjection({
    currentNetWorth: currentNetWorth.value,
    currentAssets: currentAssets.value,
    currentLiabilities: currentLiabilities.value,
    currentRealEstate: currentRealEstate.value,
    strategy: baselineProjection.value.strategy,
    debtPlan: baselineProjection.value.debtPlan,
    realEstateAssets: modeledRealEstateAssets.value,
    asOfDate: financialAsOfDate(workspaceId.value),
  }),
)
const baselineNetWorthPoints = computed(() => baselineNetWorthProjection.value.points)
const monthlyNetWorthProjection = computed(() =>
  calculateStrategyNetWorthProjection({
    currentNetWorth: currentNetWorth.value,
    currentAssets: currentAssets.value,
    currentLiabilities: currentLiabilities.value,
    currentRealEstate: currentRealEstate.value,
    strategy: {
      ...projection.value.strategy,
      points: projection.value.strategy.monthlyPoints,
    },
    debtPlan: projection.value.debtPlan,
    realEstateAssets: modeledRealEstateAssets.value,
    asOfDate: financialAsOfDate(workspaceId.value),
  }),
)
const monthlyNetWorthPoints = computed(() => monthlyNetWorthProjection.value.points)
const monteCarloOpen = ref(false)
const monteCarloMounted = ref(false)
const netWorthContext = computed(() => ({
  fixedValues: calculateStrategyNetWorthFixedValues({
    netWorthPoints: monthlyNetWorthPoints.value,
    strategyPoints: projection.value.strategy.monthlyPoints,
  }),
}))
const monteCarloInputs = computed(() => {
  const { scenario, ...input } = strategySimulationInput.value
  return {
    workspaceId: workspaceId.value,
    memberId: selectedMemberId.value,
    simulation: {
      ...input,
      // Only what the simulation reads: renaming a scenario must not invalidate a result.
      scenario: {
        id: scenario.id,
        allocation: scenario.allocation,
        investmentMix: scenario.investmentMix,
        investmentReturns: scenario.investmentReturns,
        investmentVolatilities: scenario.investmentVolatilities,
        cashAnnualReturnPercent: scenario.cashAnnualReturnPercent,
        inflationAnnualPercent: scenario.inflationAnnualPercent,
        horizonYears: scenario.horizonYears,
        freedDebtPayments: scenario.freedDebtPayments,
      },
      freedomContext: freedomContext.value,
      netWorthContext: netWorthContext.value,
    },
  }
})
const projectionWarnings = computed(() => [
  ...netWorthProjection.value.warnings,
  ...baselineNetWorthProjection.value.warnings,
  ...monthlyNetWorthProjection.value.warnings,
])
const netWorthBreakdownTypes = computed(() => [
  { id: 'cash', label: t('whatIf.strategy.netWorthBreakdown.cash'), color: ACCENT_COLORS.blue },
  {
    id: 'investments',
    label: t('whatIf.strategy.netWorthBreakdown.investments'),
    color: ACCENT_COLORS.violet,
  },
  {
    id: 'realEstate',
    label: t('whatIf.strategy.netWorthBreakdown.realEstate'),
    color: '#0c6b4d',
  },
  {
    id: 'otherAssets',
    label: t('whatIf.strategy.netWorthBreakdown.otherAssets'),
    color: ACCENT_COLORS.teal,
  },
  {
    id: 'liabilities',
    label: t('whatIf.strategy.netWorthBreakdown.liabilities'),
    color: ACCENT_COLORS.rose,
  },
])
const projectedNetWorth = computed(() => netWorthPoints.value.at(-1)?.value || 0)
const finalProjectionPoint = computed(() => projection.value.strategy.points.at(-1))
const horizonInflationFactor = computed(() =>
  calculateInflationFactorAtMonth(
    activeScenario.value.inflationAnnualPercent,
    activeScenario.value.horizonYears * 12,
  ),
)
const projectedRealNetWorth = computed(() =>
  calculatePresentValue(projectedNetWorth.value, horizonInflationFactor.value),
)
const detailSheetTitle = computed(() => {
  const titleKeys = {
    cash: 'cashDetails',
    freedom: 'freedomDetails',
    debt: 'debtDetails',
    netWorth: 'netWorthDetails',
    projection: 'projectionDetails',
  }
  return t(`whatIf.strategy.${titleKeys[detailSheetKind.value] || 'projectionDetails'}`)
})
const strategyOutcomes = computed(() => {
  const outcomes = []
  const horizonMonths = activeScenario.value.horizonYears * 12

  const safetyId = `safety_${activeScenario.value.cashTargetMonths}_months`
  const safety = currentMilestones.value.find(({ id }) => id === safetyId)
  const cashTargetMonth = projection.value.strategy.cashTargetMonth
  const finalPoint = projection.value.strategy.points.at(-1)
  const inflationAdjustedSafetyMonths = calculateInflationAdjustedCoverage({
    projectedValue: finalPoint.cash,
    // The same projected cost the Cash target of that month uses (repaid installments included).
    currentPeriodCost: projection.value.monthlyCosts.at(-1),
    annualInflationPercent: activeScenario.value.inflationAnnualPercent,
    month: horizonMonths,
  })
  const safetyProgressPercent = milestoneProgressPercent(safety)
  outcomes.push({
    id: safetyId,
    icon: 'health_and_safety',
    tone: 'cash',
    showCalculationInfo: true,
    title: t('milestones.families.safety.title'),
    milestoneTitle: t('whatIf.strategy.safetyMilestoneTitle', {
      months: activeScenario.value.cashTargetMonths,
    }),
    milestoneDescription: t('whatIf.strategy.safetyMilestoneDescription', {
      months: activeScenario.value.cashTargetMonths,
    }),
    currentLabel: t('whatIf.strategy.currentCoverage'),
    achievementLabel: t('whatIf.strategy.milestoneAchievement'),
    progressPercent: safetyProgressPercent,
    todayValue: t('whatIf.strategy.monthsValue', {
      months: formatNumber(safety?.currentValue || 0),
    }),
    todayQualifier: t('whatIf.strategy.percentOfGoal', {
      percentage: safetyProgressPercent,
    }),
    goalReachedValue: goalReachedValue(cashTargetMonth),
    goalReachedQualifier:
      cashTargetMonth === 0
        ? coverageAchievementQualifier(
            safety?.currentValue,
            activeScenario.value.cashTargetMonths,
            'months',
          )
        : goalReachedQualifier(cashTargetMonth),
    goalReachedIcon: cashTargetMonth === 0 ? 'check_circle_outline' : '',
    projectedLabel: projectedCoverageLabel(),
    projectedValue: t('whatIf.strategy.monthsValue', {
      months: formatNumber(inflationAdjustedSafetyMonths),
    }),
    projectedQualifier: t('whatIf.strategy.inflationAdjustedQualifier'),
    resultValue: t('whatIf.strategy.monthsValue', {
      months: formatNumber(inflationAdjustedSafetyMonths),
    }),
    resultQualifier: t('whatIf.strategy.inflationAdjustedQualifier'),
    overviewValue: formatCurrency(projection.value.strategy.cash),
    overviewLabel: t('whatIf.strategy.projectedCashLabel'),
    summary: t('whatIf.strategy.projectedCashSummary', {
      value: formatCurrency(projection.value.strategy.cash),
    }),
    description: t('whatIf.strategy.projectedCashWithInflationKpi', {
      value: formatCurrency(projection.value.strategy.cash),
      target: formatCurrency(projection.value.strategy.cashTarget),
      months: formatNumber(inflationAdjustedSafetyMonths),
    }),
    result:
      cashTargetMonth === 0
        ? t('whatIf.cash.milestoneAchieved')
        : cashTargetMonth != null
          ? reachEstimate(cashTargetMonth)
          : allocation.value.cash <= 0
            ? t('whatIf.strategy.noExtraSavingsAllocated')
            : t('whatIf.strategy.notReachedInHorizon', {
                years: activeScenario.value.horizonYears,
              }),
    status:
      cashTargetMonth != null ? 'positive' : allocation.value.cash > 0 ? 'progress' : 'negative',
  })
  outcomes.at(-1).badgeResult = outcomes.at(-1).result

  const freedom = freedomMilestone.value
  if (freedom) {
    // Cost of Life of each month: it drops once every debt is repaid if the scenario saves them.
    const periodCosts = projection.value.monthlyCosts.map((cost) => cost * 12)
    const reachedMonth = freedomReachedMonth.value
    const inflationAdjustedFundedYears = calculateInflationAdjustedCoverage({
      projectedValue: availableWealthOfPoint(finalPoint),
      currentPeriodCost: periodCosts.at(-1),
      annualInflationPercent: activeScenario.value.inflationAnnualPercent,
      month: horizonMonths,
    })
    const freedomProgressPercent = milestoneProgressPercent(freedom)
    outcomes.push({
      id: freedom.id,
      icon: 'flight_takeoff',
      tone: 'freedom',
      showInfo: true,
      showCalculationInfo: true,
      title: t('milestones.families.freedom.title'),
      milestoneTitle: t('whatIf.strategy.freedomMilestoneTitle', {
        years: freedom.target,
      }),
      milestoneDescription: t('whatIf.strategy.freedomMilestoneDescription', {
        years: freedom.target,
      }),
      currentLabel: t('whatIf.strategy.currentCoverage'),
      achievementLabel: t('whatIf.strategy.milestoneAchievement'),
      progressPercent: freedomProgressPercent,
      todayValue: t('whatIf.strategy.yearsValue', {
        years: formatNumber(freedom.currentValue),
      }),
      todayQualifier: t('whatIf.strategy.percentOfGoal', {
        percentage: freedomProgressPercent,
      }),
      goalReachedValue: goalReachedValue(reachedMonth),
      goalReachedQualifier:
        reachedMonth === 0
          ? coverageAchievementQualifier(freedom.currentValue, freedom.target, 'years')
          : goalReachedQualifier(reachedMonth),
      goalReachedIcon: reachedMonth === 0 ? 'check_circle_outline' : '',
      projectedLabel: projectedCoverageLabel(),
      projectedValue: t('whatIf.strategy.yearsValue', {
        years: formatNumber(inflationAdjustedFundedYears),
      }),
      projectedQualifier: t('whatIf.strategy.inflationAdjustedQualifier'),
      resultValue: t('whatIf.strategy.yearsValue', {
        years: formatNumber(inflationAdjustedFundedYears),
      }),
      resultQualifier: t('whatIf.strategy.inflationAdjustedQualifier'),
      overviewValue: t('whatIf.strategy.yearsValue', {
        years: formatNumber(inflationAdjustedFundedYears),
      }),
      overviewLabel: t('whatIf.strategy.fundedYearsLabel'),
      summary: t('whatIf.strategy.fundedYearsSummary', {
        years: formatNumber(inflationAdjustedFundedYears),
      }),
      description: t('whatIf.strategy.freedomProjectedWithInflationKpi', {
        adjustedYears: formatNumber(inflationAdjustedFundedYears),
      }),
      result:
        reachedMonth != null
          ? reachedMonth === 0
            ? t('whatIf.cash.milestoneAchieved')
            : reachEstimate(reachedMonth)
          : t('whatIf.strategy.notReachedInHorizon', {
              years: activeScenario.value.horizonYears,
            }),
      status:
        reachedMonth != null ? 'positive' : allocation.value.invest > 0 ? 'progress' : 'negative',
    })
    outcomes.at(-1).badgeResult = outcomes.at(-1).result
  }

  const netWorth =
    currentMilestones.value.find(({ family, reached }) => family === 'netWorth' && !reached) ||
    currentMilestones.value.findLast(({ family }) => family === 'netWorth')
  if (netWorth) {
    const reachedAt = monthlyNetWorthPoints.value.find(({ value }) =>
      netWorth.id === 'net_worth_positive' ? value > 0 : value >= netWorth.target,
    )
    const finalNetWorth = netWorthPoints.value.at(-1)?.value || 0
    const netWorthProgressPercent = milestoneProgressPercent(netWorth)
    const netWorthReachedMonth = reachedAt?.month ?? null
    const projectedNetWorthProgress =
      netWorth.target > 0
        ? Math.max(0, Math.round((finalNetWorth / netWorth.target) * 100))
        : Number(finalNetWorth > 0) * 100
    outcomes.push({
      id: netWorth.id,
      icon: 'trending_up',
      tone: 'net-worth',
      title: t('milestones.families.netWorth.title'),
      milestoneTitle:
        netWorth.id === 'net_worth_positive'
          ? t('whatIf.strategy.positiveNetWorthMilestoneTitle')
          : t('whatIf.strategy.netWorthMilestoneTitle', {
              value: formatCurrency(netWorth.target),
            }),
      milestoneDescription:
        netWorth.id === 'net_worth_positive'
          ? t('whatIf.strategy.positiveNetWorthMilestoneDescription')
          : t('whatIf.strategy.netWorthMilestoneDescription', {
              value: formatCurrency(netWorth.target),
            }),
      currentLabel: t('whatIf.strategy.currentNetWorth'),
      achievementLabel: t('whatIf.strategy.milestoneAchievement'),
      progressPercent: netWorthProgressPercent,
      todayValue: formatCurrency(netWorth.currentValue),
      todayQualifier: t('whatIf.strategy.percentOfGoal', {
        percentage: netWorthProgressPercent,
      }),
      goalReachedValue: goalReachedValue(netWorthReachedMonth),
      goalReachedQualifier:
        netWorthReachedMonth === 0
          ? amountAboveTargetQualifier(netWorth.currentValue, netWorth.target)
          : goalReachedQualifier(netWorthReachedMonth),
      goalReachedIcon: netWorthReachedMonth === 0 ? 'check_circle_outline' : '',
      projectedLabel: t('whatIf.strategy.projectedNetWorthAt', {
        years: activeScenario.value.horizonYears,
      }),
      projectedValue: formatCurrency(finalNetWorth),
      projectedQualifier: t('whatIf.strategy.percentOfGoal', {
        percentage: projectedNetWorthProgress,
      }),
      resultValue: formatCurrency(finalNetWorth),
      resultQualifier: t('whatIf.strategy.projectedResultContext', {
        years: activeScenario.value.horizonYears,
        value: formatCurrency(projectedRealNetWorth.value),
      }),
      overviewValue: formatCurrency(finalNetWorth),
      overviewLabel: t('whatIf.strategy.projectedNetWorthLabel'),
      summary: t('whatIf.strategy.projectedNetWorthSummary', {
        value: formatCurrency(finalNetWorth),
      }),
      description: t('whatIf.strategy.projectedNetWorth', {
        value: formatCurrency(finalNetWorth),
      }),
      result: reachedAt
        ? reachedAt.month === 0
          ? t('whatIf.cash.milestoneAchieved')
          : reachEstimate(reachedAt.month)
        : t('whatIf.strategy.notReachedInHorizon', {
            years: activeScenario.value.horizonYears,
          }),
      status:
        reachedAt || finalNetWorth > netWorth.currentValue
          ? reachedAt
            ? 'positive'
            : 'progress'
          : 'negative',
    })
    outcomes.at(-1).badgeResult = outcomes.at(-1).result
  }

  if (hasStrategyDebts.value) {
    const id = 'debt_free'
    const payoff = strategyDebtPayoff.value
    const monthlyDebtContribution = monthlyFor(allocation.value.debt)
    const payoffMonth = payoff.allPaidMonth
    const projectedBalance = payoff.remainingBalanceAt(horizonMonths)
    const debtsLabel =
      strategyDebts.value.length === 1 ? strategyDebts.value[0].name : t('whatIf.strategy.allDebts')
    const repaidInHorizon = payoffMonth != null && payoffMonth <= horizonMonths
    const debtProgressPercent = milestoneProgressPercent(
      currentMilestones.value.find((milestone) => milestone.id === id),
    )
    outcomes.push({
      id,
      icon: 'credit_score',
      tone: 'debt',
      title: t('milestones.families.debt.title'),
      milestoneTitle: t(`milestones.items.${id}`),
      milestoneDescription: t('whatIf.strategy.debtMilestoneDescription', { name: debtsLabel }),
      currentLabel: t('whatIf.strategy.repaidToDate'),
      achievementLabel: t('whatIf.strategy.milestoneAchievement'),
      progressPercent: debtProgressPercent,
      todayValue: `${debtProgressPercent}%`,
      todayQualifier: t('whatIf.strategy.debtRepaid'),
      goalReachedValue: goalReachedValue(payoffMonth),
      goalReachedQualifier: payoff.allPaidDate ? formatMonthYear(payoff.allPaidDate) : '',
      goalReachedIcon: '',
      projectedLabel: t('whatIf.strategy.timeSaved'),
      projectedValue: formatDuration(payoff.monthsEarlier, t),
      projectedQualifier: t('whatIf.strategy.earlierThanPlanned'),
      resultValue: formatCurrency(projectedBalance),
      resultQualifier: t('whatIf.strategy.projectedBalanceQualifier'),
      overviewValue: formatCurrency(projectedBalance),
      overviewLabel: t('whatIf.strategy.projectedBalanceQualifier'),
      summary: t('whatIf.strategy.projectedDebtSummary', {
        value: formatCurrency(projectedBalance),
      }),
      description: t('whatIf.strategy.projectedDebtBalance', {
        name: debtsLabel,
        value: formatCurrency(projectedBalance),
      }),
      result:
        monthlyDebtContribution <= 0
          ? t('whatIf.strategy.noExtraDebtReduction')
          : t('whatIf.strategy.modeledDebtResult', { date: formatMonthYear(payoff.allPaidDate) }),
      status: repaidInHorizon ? 'positive' : 'progress',
    })
    outcomes.at(-1).badgeResult =
      monthlyDebtContribution > 0 && repaidInHorizon
        ? reachEstimate(payoffMonth)
        : outcomes.at(-1).result
  }

  const displayOrder = ['net-worth', 'freedom', 'cash', 'debt']
  return outcomes.sort((a, b) => displayOrder.indexOf(a.tone) - displayOrder.indexOf(b.tone))
})

const selectedDesktopOutcome = computed(() =>
  strategyOutcomes.value.find(
    (outcome) => outcomeKind(outcome) === selectedDesktopOutcomeKind.value,
  ),
)
const detailSheetOutcome = computed(() =>
  strategyOutcomes.value.find((outcome) => outcomeKind(outcome) === detailSheetKind.value),
)

watch(
  strategyOutcomes,
  (outcomes) => {
    if (outcomes.some((outcome) => outcomeKind(outcome) === selectedDesktopOutcomeKind.value))
      return
    const fallback = outcomes.find((outcome) => outcomeKind(outcome) === 'freedom') || outcomes[0]
    if (fallback) selectedDesktopOutcomeKind.value = outcomeKind(fallback)
  },
  { immediate: true },
)

function openOutcomeDetail(outcome) {
  const kind = outcomeKind(outcome)
  if ($q.screen.gt.sm) {
    selectedDesktopOutcomeKind.value = kind
    return
  }

  detailSheetKind.value = kind
  detailSheetOpen.value = true
}

function outcomeKind(outcome) {
  const detailByTone = {
    cash: 'cash',
    debt: 'debt',
    freedom: 'freedom',
    'net-worth': 'netWorth',
  }
  return detailByTone[outcome?.tone] || 'freedom'
}

watch(workspaceId, () => prepare(), { immediate: true })

async function prepare(force = false) {
  pageError.value = null
  try {
    await Promise.all([
      model.ensureLoaded(workspaceId.value, { force }),
      whatIfStore.load(workspaceId.value, force),
    ])
    const needsInitialScenario =
      !isDemoWorkspaceId(workspaceId.value) &&
      activeScenario.value.id === defaultStrategyScenario.id
    initialScenarioDialogOpen.value = needsInitialScenario
    if (needsInitialScenario) {
      initialScenarioName.value = ''
    }
  } catch (loadError) {
    pageError.value = loadError
  }
}

async function persist(nextConfig) {
  try {
    await whatIfStore.saveStrategy(workspaceId.value, nextConfig)
    return true
  } catch {
    $q.notify({ type: 'negative', message: t('whatIf.errors.save'), position: 'top' })
    return false
  }
}

async function confirmInitialScenario() {
  const name = initialScenarioName.value.trim()
  if (!name || whatIfStore.saving) return
  const id = `scenario-${Date.now()}`
  const scenario = normalizeStrategyScenario({ ...activeScenario.value, id, name })
  const saved = await persist({ scenarios: [scenario], activeScenarioId: id })
  if (saved) initialScenarioDialogOpen.value = false
}

function closeInitialScenarioDialog() {
  initialScenarioDialogOpen.value = false
  router.push({ name: 'workspace-dashboard', params: { workspaceId: workspaceId.value } })
}

function replaceScenario(next) {
  return {
    scenarios: config.value.scenarios.map((scenario) =>
      scenario.id === next.id ? next : scenario,
    ),
  }
}

function updateScenario(changes) {
  const next = normalizeStrategyScenario({ ...activeScenario.value, ...changes })
  return persist(replaceScenario(next))
}

function openSettings() {
  settingsDraft.begin()
  settingsTab.value = 'allocation'
  allocationSheetOpen.value = true
}

async function saveSettings() {
  if (await settingsDraft.commit()) allocationSheetOpen.value = false
}

function selectScenario(id) {
  persist({ activeScenarioId: id })
}

function addScenario() {
  if (config.value.scenarios.length >= 10) return
  $q.dialog({
    title: t('whatIf.strategy.newScenario'),
    prompt: { model: '', type: 'text', label: t('whatIf.strategy.scenarioName'), outlined: true },
    cancel: true,
  }).onOk((name) => {
    const id = `scenario-${Date.now()}`
    const scenario = normalizeStrategyScenario({ ...activeScenario.value, id, name })
    persist({ scenarios: [...config.value.scenarios, scenario], activeScenarioId: id })
  })
}

function deleteScenario() {
  if (config.value.scenarios.length === 1) return
  const scenarios = config.value.scenarios.filter(({ id }) => id !== activeScenario.value.id)
  persist({ scenarios, activeScenarioId: scenarios[0].id })
}

function resetScenario() {
  const next = normalizeStrategyScenario({
    ...defaultStrategyScenario,
    id: activeScenario.value.id,
    name: activeScenario.value.name,
  })
  return persist({
    scenarios: config.value.scenarios.map((scenario) =>
      scenario.id === next.id ? next : scenario,
    ),
  })
}

function setAllocation(key, value) {
  settingsDraft.apply({ allocation: settingsEdit.setAllocation(sheetAllocation.value, key, value) })
}

function setMixAllocation(id, value) {
  applyMix(settingsEdit.setInvestmentMixAllocation(sheetScenario.value.investmentMix, id, value))
}

function openInvestmentTypeDialog() {
  pendingInvestmentType.value = sheetMixOptions.value[0]?.value || null
  investmentTypeDialogOpen.value = true
}

function confirmInvestmentType() {
  const mix = settingsEdit.addInvestmentType(
    sheetScenario.value.investmentMix,
    pendingInvestmentType.value,
  )
  if (!mix) return
  applyMix(mix)
  investmentTypeDialogOpen.value = false
}

function removeMix(id) {
  applyMix(settingsEdit.removeInvestmentType(sheetScenario.value.investmentMix, id))
}

function applyMix(mix) {
  if (mix) settingsDraft.apply({ investmentMix: mix })
}

// The settings helpers clamp to each field's range; only non-numeric input is rejected here.
function parseDecimalPercent(raw) {
  return raw === '' || raw === null || !Number.isFinite(Number(raw)) ? null : Number(raw)
}

function setReturn(id, value) {
  const changes = {
    investmentReturns: {
      ...sheetScenario.value.investmentReturns,
      [id]: settingsEdit.clampInvestmentReturn(value),
    },
  }
  // Typing an expected return means using it, as with Cash: otherwise the edit would do nothing.
  if (modelReturnByType.value[id] != null) {
    changes.returnSources = settingsEdit.setReturnSource(
      sheetScenario.value.returnSources,
      id,
      false,
    )
  }
  settingsDraft.apply(changes)
}

/** Chooses between the return of the financial model and the one set in the scenario. */
function setUseModelReturn(type, useModel) {
  if (type === 'cash') {
    if (useModel) settingsDraft.omit('cashAnnualReturnPercent')
    else settingsDraft.apply({ cashAnnualReturnPercent: sheetCashAnnualReturnPercent.value })
    return
  }
  settingsDraft.apply({
    returnSources: settingsEdit.setReturnSource(sheetScenario.value.returnSources, type, useModel),
  })
}

function restoreDefaults(id) {
  settingsDraft.apply(
    settingsEdit.restoreInvestmentDefaults(sheetScenario.value, id, {
      hasModelReturn: modelReturnByType.value[id] != null,
    }),
  )
}

function setVolatility(id, value) {
  settingsDraft.apply({
    investmentVolatilities: {
      ...sheetScenario.value.investmentVolatilities,
      [id]: settingsEdit.clampInvestmentVolatility(value),
    },
  })
}

function setCashReturn(value) {
  settingsDraft.apply({ cashAnnualReturnPercent: settingsEdit.clampCashReturn(value) })
}

function setFreedDebtPayments(value) {
  settingsDraft.apply({ freedDebtPayments: value })
}

function setInflation(value) {
  settingsDraft.apply({ inflationAnnualPercent: settingsEdit.clampInflation(value) })
}

function monthlyFor(percent) {
  return (monthlySavings.value * percent) / 100
}

function milestoneProgressPercent(milestone) {
  return displayProgressPercent(milestone?.progress, milestone?.reached)
}

function goalReachedValue(months) {
  if (months === 0) return t('whatIf.strategy.achieved')
  if (months == null) return t('whatIf.strategy.notReached')
  if (months < 12)
    return t('whatIf.strategy.inMonthsShort', { months: Math.max(1, Math.ceil(months)) })
  return t('whatIf.strategy.inYearsShort', {
    years: Math.max(1, Math.ceil(months / 12)),
  })
}

function goalReachedQualifier(months) {
  if (months === 0) return t('whatIf.strategy.targetMet')
  if (months == null)
    return t('whatIf.strategy.withinProjection', { years: activeScenario.value.horizonYears })
  const estimated = new Date(`${financialAsOfDate(workspaceId.value)}T00:00:00Z`)
  estimated.setUTCMonth(estimated.getUTCMonth() + Math.max(0, Math.ceil(months)))
  return t('whatIf.strategy.estimatedYear', { year: estimated.getUTCFullYear() })
}

function projectedCoverageLabel() {
  return t('whatIf.strategy.projectedCoverageAt', {
    years: activeScenario.value.horizonYears,
  })
}

function coverageAchievementQualifier(currentValue, target, unit) {
  const amountAboveTarget = Math.max(0, Number(currentValue || 0) - Number(target || 0))
  if (amountAboveTarget <= 0) return t('whatIf.strategy.targetMet')
  const isSingular = Math.abs(amountAboveTarget - 1) < 0.05
  return t(`whatIf.strategy.${isSingular ? unit.slice(0, -1) : unit}AboveTarget`, {
    amount: formatNumber(amountAboveTarget),
  })
}

function amountAboveTargetQualifier(currentValue, target) {
  const amountAboveTarget = Math.max(0, Number(currentValue || 0) - Number(target || 0))
  if (amountAboveTarget <= 0) return t('whatIf.strategy.targetMet')
  return t('whatIf.strategy.amountAboveTarget', {
    value: formatCurrency(amountAboveTarget),
  })
}

function reachEstimate(months) {
  if (months < 12)
    return t('whatIf.strategy.estimatedReachMonths', { months: Math.max(1, Math.ceil(months)) })
  return t('whatIf.strategy.estimatedReachYears', {
    years: Math.max(1, Math.ceil(months / 12)),
  })
}

function formatNumber(value) {
  return new Intl.NumberFormat('en', { maximumFractionDigits: 1 }).format(value)
}
</script>

<style scoped lang="scss">
@use '@/css/mixins' as *;
@use '@/css/foundation/breakpoints' as bp;

.strategy-page {
  @include financial-page;
}
.strategy-shell {
  @include financial-shell;
  max-width: 80rem;
}
.page-state {
  display: grid;
  place-items: center;
  gap: 0.75rem;
  min-height: 28rem;
  color: var(--color-copy);
}
.debt-order-list {
  display: grid;
  gap: var(--space-2);
  margin: 0;
  padding: 0;
  list-style: none;

  li {
    display: grid;
  }
}

.freed-debt-description {
  display: block;
  white-space: normal;
}

.strategy-overview {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 1rem;
  margin-top: 0.75rem;
}
.overview-settings-content {
  display: grid;
  grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr);
  gap: var(--space-6);
  margin-top: var(--space-4);
}
.allocation-overview-heading {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--space-1) var(--space-3);
  margin-bottom: var(--space-3);
}
.allocation-overview-heading h3,
.allocation-overview-heading p {
  margin: 0;
}
.allocation-overview-heading p {
  display: flex;
  align-items: baseline;
  gap: var(--space-1);
}
.overview-section-heading {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 1rem;
}
.overview-section-heading h2 {
  margin: 0;
}
.overview-settings-actions {
  display: flex;
  justify-content: flex-end;
  margin-top: var(--space-3);
}
.text-link {
  display: inline-flex;
  align-items: center;
  flex: 0 0 auto;
  gap: 0.3rem;
  padding: 0.25rem 0;
  border: 0;
  background: transparent;
  color: var(--color-primary);
  font: inherit;
  font-size: 0.78rem;
  font-weight: 700;
  cursor: pointer;
}
.overview-heading-link {
  min-height: 1.4rem;
  padding: 0;
  line-height: 1.3;
}
.allocation-overview-metrics {
  --financial-list-icon-size: var(--icon-size-card);

  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  margin-top: var(--space-4);
}
.allocation-overview-metrics article {
  display: grid;
  justify-items: center;
  gap: var(--space-1);
  padding: 0 var(--space-3);
  border-right: 1px solid var(--color-line);
  text-align: center;
}
.allocation-overview-metrics article:last-child {
  border: 0;
}
.allocation-overview-metrics .cash {
  --financial-list-item-accent: var(--color-chart-cash);
}
.allocation-overview-metrics .invest {
  --financial-list-item-accent: var(--color-chart-investments);
}
.allocation-overview-metrics .debt {
  --financial-list-item-accent: var(--color-chart-lifestyle);
}
.settings-summary {
  display: flex;
  flex-direction: column;
  padding-left: var(--space-6);
  border-left: 1px solid var(--color-line);
}
.settings-summary__content {
  margin-block: auto;
}
.settings-summary h3 {
  margin: 0 0 var(--space-2);
}
.settings-summary dl {
  display: grid;
  gap: var(--space-2);
  margin: 0;
}
.settings-summary dl > div {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-4);
}
.settings-summary dt,
.settings-summary dd {
  margin: 0;
}
.overview-outcome-list {
  display: grid;
  grid-auto-columns: minmax(0, 1fr);
  grid-auto-flow: column;
  gap: var(--space-2);
  // Items pad their own sides so the selected background has room around the content; the negative
  // margin keeps unselected content aligned with the card heading.
  margin: var(--space-2) calc(var(--space-2) * -1) 0;
}
.overview-outcome {
  --financial-list-icon-size: 1.75rem;
  --financial-list-item-accent: var(--milestone-accent);

  display: grid;
  align-content: start;
  gap: var(--space-1);
  min-width: 0;
  padding: var(--space-2);
  border: 0;
  border-radius: var(--radius-md);
  background: transparent;
  color: var(--color-ink);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.overview-outcome:focus-visible {
  @include focus-ring;
}
.overview-outcome[aria-pressed='true'] {
  background: var(--milestone-accent-soft);
}
.outcome-heading {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-width: 0;
  margin-bottom: var(--space-1);
}
.outcome-heading > strong {
  flex: 1;
  min-width: 0;
}
.overview-outcome > .app-row-value {
  overflow-wrap: anywhere;
}
.overview-outcome .outcome-status {
  display: flex;
  align-items: baseline;
  gap: var(--space-1);
}
.outcome-status > .q-icon {
  align-self: center;
}
.outcome-arrow {
  color: var(--color-copy);
}
.desktop-projections {
  display: grid;
  gap: 1rem;
  margin-top: 1rem;
}
.desktop-projection-heading {
  @include financial-chart-heading;
  gap: 1.5rem;
}
.desktop-projection-controls {
  display: flex;
  align-items: center;
  gap: 0.75rem;
}
.desktop-projection-title {
  display: grid;
  justify-items: start;
  gap: var(--space-3);
}
.desktop-projection-controls--wrap {
  flex-wrap: wrap;
  justify-content: flex-end;
}
.freedom-view-row {
  display: flex;
  justify-content: flex-end;
}
.monte-carlo-action {
  padding: 0 var(--space-3);
}
.desktop-strategy-chart,
.desktop-mortgage-chart {
  margin-top: 0.25rem;
}
.desktop-result-breakdown {
  margin-top: 0.35rem;
}
.desktop-debt-select {
  width: min(17rem, 32vw);
}
.sheet-subheading h3,
.sheet-subheading p {
  margin: 0;
}
.sheet-subheading p {
  margin-top: 0.3rem;
}
.settings-tab-content {
  padding-top: var(--space-3);
}
.settings-tabs {
  flex: 0 0 auto;
  padding: 0 var(--space-4);
  border-bottom: 1px solid var(--color-line);
  color: var(--color-copy);
}
.settings-tab-content :deep(.q-panel),
.settings-tab-content :deep(.q-tab-panel) {
  background: transparent;
}
.settings-tab-content :deep(.q-tab-panel) {
  padding: 0;
}
.sheet-settings-section {
  min-width: 0;
}
.model-parameters-section .sheet-subheading {
  margin-top: 1rem;
  padding-top: 0.9rem;
}
.model-parameters-section .first-parameter-heading {
  margin-top: 0;
  padding-top: 0;
  border-top: 0;
}

.sheet-allocation-list {
  display: grid;
}
.sheet-allocation-total {
  margin-top: 0.8rem;
}
.nested-mix-heading {
  display: grid;
  gap: var(--space-1);
}
.nested-mix-list {
  margin-top: var(--space-3);
}
.sheet-subheading {
  margin-top: 1.25rem;
  padding-top: 1rem;
  border-top: 1px solid var(--color-line);
}
.detail-sheet-content {
  display: grid;
  gap: 1rem;
}
.detail-projection-controls {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-2);
}
.detail-projection-controls .detail-horizon-options {
  min-width: 0;
}
.detail-projection-controls .detail-view-switch {
  grid-column: 1 / -1;
  justify-self: stretch;
}
.detail-projection-controls .detail-view-switch :deep(button) {
  flex: 1;
}
.detail-sheet-section {
  display: grid;
  gap: var(--space-3);
}
.detail-sheet-section + .detail-sheet-section {
  padding-top: var(--space-4);
  border-top: 1px solid var(--color-line);
}
.projection-heading h2 {
  margin: 0;
  font-size: 1.05rem;
  line-height: 1.25;
}
.projection-heading p {
  margin: 0.25rem 0 0;
  color: var(--color-copy);
  font-size: 0.72rem;
  line-height: 1.35;
}
.allocation-list,
.mix-list {
  display: grid;
  gap: 0.45rem;
  min-width: 0;
  margin-top: 0.75rem;
}
:deep(.mini-icon) {
  display: inline-flex !important;
  align-items: center;
  justify-content: center;
  flex: 0 0 2.1rem;
  width: 2.1rem;
  height: 2.1rem;
  border-radius: 50%;
  overflow: hidden;
}
:deep(.mini-icon > .q-icon) {
  position: static !important;
  margin: 0 !important;
  transform: none !important;
  line-height: 1;
}
:deep(.mini-icon.cash) {
  background: var(--color-green-soft);
  color: var(--color-success-dark);
}
:deep(.mini-icon.invest) {
  background: var(--color-blue-soft);
  color: var(--color-primary);
}
:deep(.mini-icon.debt) {
  background: var(--color-warning-soft);
  color: var(--color-warning);
}
:deep(.mini-icon.freedom) {
  background: var(--color-purple-soft);
  color: var(--color-purple);
}
:deep(.mini-icon.net-worth) {
  background: var(--color-blue-soft);
  color: var(--color-primary);
}
.allocation-total {
  display: grid;
  grid-template-columns: 1fr auto auto;
  align-items: center;
  gap: var(--space-4);
  margin-top: var(--space-3);
  padding: var(--space-3) 0;
  border-top: 1px solid var(--color-line);
}
.allocation-total strong:last-child {
  text-align: right;
}
.investment-mix-card {
  display: grid;
  grid-template-columns: 2.5rem minmax(5.5rem, 1fr) 4.4rem 5.1rem minmax(3.75rem, auto) auto;
  align-items: center;
  gap: var(--space-3);
  min-width: 0;
  padding: var(--space-3) 0;
}
.sheet-mix-list {
  gap: 0;
}
.sheet-mix-list > .q-expansion-item + .q-expansion-item {
  border-top: 1px solid var(--color-line);
}
.sheet-mix-list :deep(.investment-return-header) {
  padding: 0;
}
.investment-return-header .investment-mix-card {
  flex: 1;
}
.cash-return-card {
  grid-template-columns: 2.5rem minmax(5.5rem, 1fr) 5.1rem;
}
.investment-return-card {
  grid-template-columns: 2.5rem minmax(0, 1fr) auto;
}
.mix-card-icon {
  display: grid;
  place-items: center;
  width: 2.5rem;
  height: 2.5rem;
  border-radius: var(--radius-button);
  font-size: 1.3rem;
}
.mix-card-icon.cash-return {
  background: var(--color-green-soft);
  color: var(--color-success-dark);
}
.mix-card-icon.stock-market {
  background: var(--color-blue-soft);
  color: var(--color-primary);
}
.mix-card-icon.real-estate {
  background: var(--color-warning-soft);
  color: var(--color-warning);
}
.mix-card-icon.fixed-income {
  background: var(--color-green-soft);
  color: var(--color-success-dark);
}
.mix-card-icon.crypto {
  background: var(--color-purple-soft);
  color: var(--color-purple);
}
.mix-card-icon.business {
  background: #e6f7f6;
  color: #087f7a;
}
.mix-card-icon.other {
  background: var(--color-surface-soft);
  color: var(--color-copy);
}
.mix-card-identity,
.mix-card-metric {
  display: grid;
  min-width: 0;
}
.mix-card-identity small,
.mix-card-metric small {
  overflow: hidden;
  text-overflow: ellipsis;
}
.mix-card-metric {
  min-height: 2.4rem;
  align-content: center;
  padding: var(--space-1) var(--space-2);
  border: 0;
  border-radius: var(--radius-button);
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
}
.editable-metric {
  cursor: pointer;
}
.editable-metric:hover,
.editable-metric:focus-visible {
  background: var(--color-surface-soft);
}
.editable-metric:hover strong,
.editable-metric:focus-visible strong {
  color: var(--color-primary);
}
.editable-metric:focus-visible {
  outline: 2px solid var(--color-primary-focus);
  outline-offset: 1px;
}
.add-investment-card {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.35rem;
  width: 100%;
  margin-top: 0.7rem;
  padding: 0.8rem;
  border: 1px dashed #9ac5ff;
  border-radius: 0.75rem;
  background: #f8fbff;
  color: var(--color-primary);
  font-size: 0.8rem;
  font-weight: 700;
  cursor: pointer;
}
.add-investment-card:focus-visible {
  @include focus-ring;
}
.investment-type-dialog {
  width: min(30rem, calc(100vw - 2rem));
  overflow: hidden;
  border-radius: var(--radius-md);
}
.investment-dialog-heading {
  padding: 1.35rem 1.35rem 0.7rem;
}
.investment-dialog-heading h2,
.investment-dialog-heading p {
  margin: 0;
}
.investment-dialog-heading p {
  margin-top: 0.35rem;
}
.investment-dialog-options {
  display: grid;
  gap: 0.55rem;
  padding: 0.7rem 1.35rem 1.1rem;
}
.investment-dialog-options > button {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 0.75rem;
  padding: 0.7rem;
  border: 1px solid var(--color-line);
  background: white;
  color: var(--color-ink);
  text-align: left;
  cursor: pointer;
}
.investment-dialog-options > button.selected {
  border-color: var(--color-primary);
  background: var(--color-blue-soft);
}
.investment-dialog-options > button > span:nth-child(2) {
  display: grid;
}
.investment-dialog-options small {
  color: var(--color-copy);
  font-size: 0.7rem;
}
.investment-dialog-options > button > .q-icon:last-child {
  color: var(--color-primary);
}
.investment-dialog-actions {
  justify-content: flex-end;
  gap: 0.5rem;
  padding: 0.85rem 1.35rem 1.2rem;
  border-top: 1px solid var(--color-line);
}
.positive {
  color: var(--color-success-dark);
}
.negative {
  color: var(--color-danger);
}
.progress {
  color: var(--color-primary);
}
.projection-panel {
  grid-area: projection;
  position: relative;
}
.debt-projection-fallback {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  margin-top: 1rem;
  padding: 1rem;
  border-radius: 0.75rem;
  background: var(--color-surface-soft);
}
.debt-projection-fallback > .q-icon {
  color: var(--color-primary);
  font-size: 1.4rem;
}
.debt-projection-fallback div {
  display: grid;
  gap: 0.2rem;
}
.debt-projection-fallback p {
  margin: 0;
  color: var(--color-copy);
  font-size: 0.72rem;
}
.projection-heading {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 1rem;
}
.projection-controls {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 0.5rem;
}
.scenario-name-dialog {
  width: min(28rem, calc(100vw - 2rem));
  padding: 0.5rem;
  border-radius: 1rem;
}
.scenario-name-dialog h2 {
  margin: 0;
}
.scenario-name-dialog p {
  margin: 0.4rem 0 1.25rem;
}
.freedom-info-copy {
  display: grid;
  gap: 1rem;
}
.freedom-info-copy div {
  display: grid;
  gap: 0.2rem;
}
@media (max-width: bp.$desktop-min - 1px) {
  .desktop-projections {
    display: none;
  }
}

@media (max-width: bp.$content-compact-max) {
  .strategy-header {
    align-items: flex-end;
    flex-direction: row;
    gap: var(--space-2);
  }
  .strategy-header :deep(.app-page-header__actions) {
    width: auto;
  }
}

// Narrow phones: the scenario selector takes its own line under the title.
@media (max-width: bp.$xs-max) {
  .strategy-header {
    flex-direction: column;
    align-items: stretch;
  }
  .strategy-header :deep(.app-page-header__controls),
  .strategy-header :deep(.app-page-header__actions) {
    width: 100%;
    margin-left: 0;
  }
}

@media (max-width: bp.$md-max) {
  .overview-settings-content {
    grid-template-columns: minmax(0, 1fr);
    gap: var(--space-4);
  }
  .settings-summary {
    padding: var(--space-4) 0 0;
    border-left: 0;
    border-top: 1px solid var(--color-line);
  }
  .overview-outcome-list {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    grid-auto-flow: row;
  }
}

@media (max-width: bp.$content-compact-max) {
  .strategy-overview {
    gap: 0.8rem;
  }
  .allocation-overview-metrics article {
    padding: 0 var(--space-1);
  }
  .detail-sheet-section {
    padding: 0.75rem 0.75rem 0;
  }
  // The sheet gap already separates the card from the KPIs above it.
  .detail-sheet-content .strategy-milestone-card {
    margin-top: 0;
  }
  .large-detail-values {
    grid-template-columns: 1fr;
  }
  .investment-mix-card {
    grid-template-columns: auto minmax(0, 1fr) auto;
    grid-template-areas:
      'icon identity action'
      'icon allocation return'
      'icon amount amount';
    gap: 0.45rem 0.7rem;
  }
  .investment-return-card {
    grid-template-areas: 'icon identity return';
  }
  .cash-return-card {
    grid-template-columns: auto minmax(0, 1fr) auto;
    grid-template-areas: 'icon identity return';
  }
  .mix-card-icon {
    grid-area: icon;
    align-self: start;
    width: 2.6rem;
    height: 2.6rem;
  }
  .mix-card-identity {
    grid-area: identity;
  }
  .return-metric {
    grid-area: return;
  }
  .mix-card-metric {
    min-height: auto;
    padding-left: 0;
    border-left: 0;
  }
  .allocation-total {
    grid-template-columns: 1fr auto;
  }
  .allocation-total strong:last-child {
    grid-column: 1 / -1;
    text-align: left;
  }
  .projection-heading {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    grid-template-areas: 'copy horizon';
    align-items: center;
    gap: 0.75rem;
  }
  .projection-heading > div:first-child {
    grid-area: copy;
  }
  .projection-controls {
    display: contents;
  }
  .result-breakdown {
    gap: 0;
    padding-top: var(--space-3);
  }
  .result-breakdown span {
    min-width: 0;
    min-height: 3.25rem;
    padding: var(--space-1) 0;
  }
}
</style>
