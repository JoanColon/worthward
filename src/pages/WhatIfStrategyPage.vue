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
          :subtitle="t('whatIf.strategy.tagline')"
          :back-label="t('navigation.plan')"
          :back-to="{ name: 'plan', params: { workspaceId } }"
        >
          <template #actions>
            <q-btn
              v-if="!compact"
              outline
              no-caps
              color="primary"
              icon="tune"
              :label="t('whatIf.strategy.financialAssumptions')"
              @click="openSettings('financial')"
            />
            <ScenarioActions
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

        <SimulationIssues :issues="issues" @action="openSettings('financial')" />

        <div class="strategy-overview">
          <StrategySavingsCard
            :savings="currentSavings"
            :allocation="allocation"
            :labels="allocationLabels"
            :has-debts="hasStrategyDebts"
            @edit="openSettings('allocation')"
            @assumptions="openSettings('financial')"
          />

          <AppCard v-if="!hasProjection" padded :title="t('whatIf.strategy.projectedOutcomes')">
            <p class="app-body">{{ t('whatIf.strategy.nothingToProject') }}</p>
          </AppCard>
          <AppCard v-else>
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
                </span>
                <span class="app-row-value">{{ outcome.overviewValue }}</span>
                <small class="app-caption">{{ outcome.overviewLabel }}</small>
              </button>
            </div>
          </AppCard>
        </div>

        <div v-if="hasProjection" class="desktop-projections">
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
                :aria-label="t('whatIf.strategy.cashChartAria')"
                class="desktop-strategy-chart"
              />
              <div class="result-breakdown desktop-result-breakdown four-values">
                <span class="projected-value-kpi">
                  <small class="app-caption">{{
                    t('whatIf.strategy.projectedCashAtHorizon', { when: horizonLabel })
                  }}</small>
                  <strong class="app-row-value">{{ formatCurrency(growth.cash.projected) }}</strong>
                  <small class="app-caption">{{
                    t('whatIf.strategy.inTodaysMoney', {
                      value: formatCurrency(growth.cash.projectedReal),
                    })
                  }}</small>
                </span>
                <span>
                  <small class="app-caption">{{ t('whatIf.strategy.startingValue') }}</small>
                  <strong class="app-row-value">{{ formatCurrency(growth.cash.starting) }}</strong>
                </span>
                <span>
                  <small class="app-caption">{{ t('whatIf.strategy.cashContributions') }}</small>
                  <strong class="app-row-value">{{
                    formatCurrency(growth.cash.contributions)
                  }}</strong>
                </span>
                <span>
                  <small class="app-caption">{{ t('whatIf.strategy.cashGrowth') }}</small>
                  <strong class="app-row-value">{{ formatCurrency(growth.cash.growth) }}</strong>
                </span>
              </div>
            </template>

            <template v-else-if="selectedDesktopOutcomeKind === 'freedom'">
              <div class="desktop-projection-heading">
                <div class="desktop-projection-title">
                  <h2 class="app-card-title">{{ t('whatIf.strategy.freedomDetails') }}</h2>
                </div>
                <div class="desktop-projection-controls desktop-projection-controls--wrap">
                  <StrategyHorizonSwitch
                    :model-value="activeScenario.horizonYears"
                    @update:model-value="updateScenario({ horizonYears: $event })"
                  />
                  <StrategyProjectionViewSwitch v-model="projectionChartMode" />
                  <q-btn
                    outline
                    dense
                    no-caps
                    no-wrap
                    color="primary"
                    icon="insights"
                    class="monte-carlo-action"
                    :label="t('whatIf.strategy.monteCarlo.action')"
                    @click="openMonteCarlo('investments')"
                  />
                </div>
              </div>

              <StrategyProjectionChart
                :as-of-date="projectionAsOfDate"
                :strategy-points="availableWealthProjectionPoints"
                :baseline-points="baselineAvailableWealthProjectionPoints"
                :mode="projectionChartMode"
                :aria-label="t('whatIf.strategy.freedomChartAria')"
                class="desktop-strategy-chart"
              />
              <div class="result-breakdown desktop-result-breakdown four-values">
                <span class="projected-value-kpi">
                  <small class="app-caption">{{
                    t('whatIf.strategy.projectedAvailableWealthAtHorizon', { when: horizonLabel })
                  }}</small>
                  <strong class="app-row-value">{{
                    formatCurrency(growth.availableWealth.projected)
                  }}</strong>
                  <small class="app-caption">{{
                    t('whatIf.strategy.inTodaysMoney', {
                      value: formatCurrency(growth.availableWealth.projectedReal),
                    })
                  }}</small>
                </span>
                <span>
                  <small class="app-caption">{{ t('whatIf.strategy.startingValue') }}</small>
                  <strong class="app-row-value">{{
                    formatCurrency(growth.availableWealth.starting)
                  }}</strong>
                </span>
                <span>
                  <small class="app-caption">{{ t('whatIf.strategy.contributions') }}</small>
                  <strong class="app-row-value">{{
                    formatCurrency(growth.availableWealth.contributions)
                  }}</strong>
                </span>
                <span>
                  <small class="app-caption">{{ t('whatIf.strategy.growth') }}</small>
                  <strong class="app-row-value">{{
                    formatCurrency(growth.availableWealth.growth)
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
                :aria-label="t('whatIf.strategy.netWorthChartAria')"
                class="desktop-strategy-chart"
              />
              <div class="result-breakdown desktop-result-breakdown">
                <span class="projected-value-kpi">
                  <small class="app-caption">{{
                    t('whatIf.strategy.projectedInvestmentAtHorizon', { when: horizonLabel })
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
                  :normal-label="t('whatIf.strategy.debtProjection.normalPayment')"
                  :accelerated-label="t('whatIf.strategy.debtProjection.withExtraPayment')"
                  :aria-label="t('whatIf.strategy.debtProjection.chartAria')"
                  class="desktop-mortgage-chart"
                />
                <div class="result-breakdown debt-result-breakdown desktop-result-breakdown">
                  <span class="projected-value-kpi">
                    <small class="app-caption">{{ t('whatIf.strategy.finishEarlier') }}</small>
                    <strong class="app-row-value">{{ debtMonthsEarlier }}</strong>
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
                    <strong class="app-row-value">{{ debtPayoffDate }}</strong>
                  </span>
                  <span>
                    <small class="app-caption">{{ t('whatIf.strategy.interestSaved') }}</small>
                    <strong class="app-row-value">{{ debtInterestSaved }}</strong>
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

        <AppCard v-if="hasProjection" padded class="strategy-details-card">
          <StrategyDetails
            :projection="projection"
            :as-of-date="projectionAsOfDate"
            :outcome="$q.screen.gt.sm ? selectedDesktopOutcomeKind : ''"
            :has-debts="hasStrategyDebts"
          />
        </AppCard>
      </template>
    </main>

    <AppBottomSheet
      v-model="allocationSheetOpen"
      width="48rem"
      :title="t('whatIf.strategy.editSettings')"
      :subtitle="t('whatIf.strategy.editSettingsDescription')"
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
            :alert="settingsValid ? false : 'negative'"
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
              <div class="current-savings">
                <div class="sheet-subheading first-parameter-heading">
                  <h3 class="app-card-title">{{ t('whatIf.strategy.currentSavings.title') }}</h3>
                  <p class="app-card-subtitle">
                    {{ t('whatIf.strategy.currentSavings.description') }}
                  </p>
                </div>
                <strong class="app-card-title">{{ formatCurrency(monthlySavings) }}</strong>
              </div>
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
                  :expanded="investmentMixOpen || !sheetMixValid"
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
                  <p v-if="!sheetMixValid" class="app-body text-negative" role="alert">
                    {{
                      t('whatIf.strategy.invalidInvestmentMixTotal', { total: `${sheetMixTotal}%` })
                    }}
                  </p>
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
                <strong :class="{ 'text-negative': !sheetAllocationValid }"
                  >{{ sheetAllocationTotal }}%</strong
                >
                <strong
                  >{{ formatCurrency(monthlyFor(sheetAllocationTotal))
                  }}{{ t('whatIf.perMonth') }}</strong
                >
              </div>
              <p v-if="!sheetAllocationValid" class="app-body text-negative" role="alert">
                {{
                  t('whatIf.strategy.invalidAllocationTotal', { total: `${sheetAllocationTotal}%` })
                }}
              </p>
            </section>
          </q-tab-panel>

          <q-tab-panel name="financial">
            <section class="sheet-settings-section model-parameters-section">
              <AppPeriodSwitch
                v-model="assumptionsView"
                class="assumptions-view-switch"
                variant="compact"
                :options="assumptionsViewOptions"
                :aria-label="t('whatIf.strategy.assumptionsView.selector')"
              />
              <template v-if="assumptionsView === 'basic'">
                <div class="sheet-subheading first-parameter-heading">
                  <h3 class="app-card-title">
                    {{ t('whatIf.strategy.economicAssumptions.title') }}
                  </h3>
                </div>
                <div class="mix-list">
                  <article class="investment-mix-card">
                    <span class="mix-card-icon cash-return"><q-icon name="trending_up" /></span>
                    <div class="mix-card-identity">
                      <strong class="app-row-title">{{ t('whatIf.strategy.inflation') }}</strong>
                      <small class="app-caption">{{
                        t('whatIf.strategy.inflationDescription')
                      }}</small>
                    </div>
                    <InlineValueEdit
                      class="mix-card-metric editable-metric editable-metric--icon return-metric"
                      :value="sheetScenario.inflationAnnualPercent"
                      :label="t('whatIf.strategy.inflationAnnualPercent')"
                      :parse="percentInRange(INFLATION_RANGE)"
                      :invalid-message="percentRangeMessage(INFLATION_RANGE)"
                      :min="INFLATION_RANGE[0]"
                      :max="INFLATION_RANGE[1]"
                      :step="0.1"
                      suffix="%"
                      @save="settingsDraft.apply({ inflationAnnualPercent: $event })"
                    >
                      <span class="metric-stack"
                        ><strong class="app-row-value">{{
                          formatRate(sheetScenario.inflationAnnualPercent)
                        }}</strong>
                        <small class="app-caption">{{ t('whatIf.strategy.perYear') }}</small> </span
                      ><q-icon name="edit" aria-hidden="true"
                    /></InlineValueEdit>
                  </article>
                  <article class="investment-mix-card">
                    <span class="mix-card-icon cash-return"><q-icon name="payments" /></span>
                    <div class="mix-card-identity">
                      <strong class="app-row-title">{{
                        t('whatIf.strategy.incomeGrowth.label')
                      }}</strong>
                      <small class="app-caption">{{
                        t('whatIf.strategy.incomeGrowth.description')
                      }}</small>
                      <button
                        v-if="sheetIncomeGrowth.source === 'user'"
                        type="button"
                        class="text-link app-caption"
                        @click="settingsDraft.apply({ ordinaryIncomeGrowthPercent: null })"
                      >
                        {{ t('whatIf.strategy.incomeGrowth.followInflation') }}
                      </button>
                      <small v-else class="app-caption">{{
                        t('whatIf.strategy.incomeGrowth.followsInflation')
                      }}</small>
                    </div>
                    <InlineValueEdit
                      class="mix-card-metric editable-metric editable-metric--icon return-metric"
                      :value="sheetIncomeGrowth.value"
                      :label="t('whatIf.strategy.incomeGrowth.label')"
                      :parse="percentInRange(ORDINARY_INCOME_GROWTH_RANGE)"
                      :invalid-message="percentRangeMessage(ORDINARY_INCOME_GROWTH_RANGE)"
                      :min="ORDINARY_INCOME_GROWTH_RANGE[0]"
                      :max="ORDINARY_INCOME_GROWTH_RANGE[1]"
                      :step="0.1"
                      suffix="%"
                      @save="settingsDraft.apply({ ordinaryIncomeGrowthPercent: $event })"
                    >
                      <span class="metric-stack"
                        ><strong class="app-row-value">{{
                          formatRate(sheetIncomeGrowth.value)
                        }}</strong>
                        <small class="app-caption">{{ t('whatIf.strategy.perYear') }}</small> </span
                      ><q-icon
                        :name="sheetIncomeGrowth.source === 'user' ? 'edit' : 'link'"
                        aria-hidden="true"
                    /></InlineValueEdit>
                  </article>
                </div>

                <div class="sheet-subheading">
                  <h3 class="app-card-title">{{ t('whatIf.strategy.basicReturns.title') }}</h3>
                  <p class="app-card-subtitle">
                    {{ t('whatIf.strategy.basicReturns.description') }}
                    <q-icon
                      name="info_outline"
                      tabindex="0"
                      :aria-label="t('whatIf.strategy.basicReturns.help')"
                    >
                      <q-tooltip anchor="top middle" self="bottom middle" max-width="18rem">{{
                        t('whatIf.strategy.basicReturns.help')
                      }}</q-tooltip>
                    </q-icon>
                  </p>
                </div>
                <div class="mix-list sheet-mix-list basic-return-list">
                  <article
                    v-for="entry in basicReturnEntries"
                    :key="entry.id"
                    class="investment-mix-card"
                  >
                    <span :class="['mix-card-icon', entry.tone]"
                      ><q-icon :name="entry.icon"
                    /></span>
                    <div class="mix-card-identity">
                      <strong class="app-row-title">
                        {{ entry.label }}
                        <q-icon
                          v-if="entry.note"
                          name="info_outline"
                          class="mix-card-info"
                          tabindex="0"
                          :aria-label="entry.note"
                        >
                          <q-tooltip anchor="top middle" self="bottom middle" max-width="18rem">{{
                            entry.note
                          }}</q-tooltip>
                        </q-icon>
                      </strong>
                      <small class="app-caption">{{ entry.caption }}</small>
                    </div>
                    <div class="return-metric basic-return-value">
                      <q-btn
                        v-if="entry.total.source === 'user'"
                        flat
                        round
                        dense
                        size="sm"
                        icon="restart_alt"
                        :aria-label="`${entry.label} · ${t('whatIf.strategy.assetReturns.restoreValue')}`"
                        @click="setAssumption(entry.id, { [entry.total.field]: null })"
                      >
                        <q-tooltip>{{ t('whatIf.strategy.assetReturns.restoreValue') }}</q-tooltip>
                      </q-btn>
                      <InlineValueEdit
                        class="mix-card-metric editable-metric editable-metric--icon"
                        :value="Math.round(entry.total.value * 100) / 100"
                        :label="`${entry.label} · ${t('whatIf.strategy.assetReturns.netTotal')}`"
                        :parse="percentInRange(entry.total.range)"
                        :invalid-message="percentRangeMessage(entry.total.range)"
                        :min="entry.total.range[0]"
                        :max="entry.total.range[1]"
                        :step="0.1"
                        suffix="%"
                        @save="setAssumption(entry.id, entry.total.changes($event))"
                      >
                        <strong class="app-row-value">{{ formatRate(entry.total.value) }}</strong>
                        <q-icon name="edit" aria-hidden="true" />
                      </InlineValueEdit>
                    </div>
                  </article>
                </div>

                <template v-if="reinvestmentEntries.length">
                  <div class="sheet-subheading">
                    <h3 class="app-card-title">{{ t('whatIf.strategy.reinvestment.title') }}</h3>
                    <p class="app-card-subtitle">
                      {{ t('whatIf.strategy.reinvestment.description') }}
                    </p>
                  </div>
                  <div
                    v-for="entry in reinvestmentEntries"
                    :key="entry.id"
                    class="reinvestment-row"
                  >
                    <span class="mix-card-identity">
                      <strong class="app-row-title">{{ entry.incomeLabel }}</strong>
                      <small class="app-caption">{{
                        t(`whatIf.strategy.assetReturns.source.${entry.reinvestment.source}`)
                      }}</small>
                    </span>
                    <span class="basic-return-value">
                      <q-btn
                        v-if="entry.reinvestment.source === 'user'"
                        flat
                        round
                        dense
                        size="sm"
                        icon="restart_alt"
                        :aria-label="`${entry.incomeLabel} · ${t('whatIf.strategy.assetReturns.restoreValue')}`"
                        @click="setAssumption(entry.id, { reinvestmentPercent: null })"
                      >
                        <q-tooltip>{{ t('whatIf.strategy.assetReturns.restoreValue') }}</q-tooltip>
                      </q-btn>
                      <InlineValueEdit
                        class="mix-card-metric editable-metric editable-metric--icon"
                        :value="Math.round(entry.reinvestment.value * 100) / 100"
                        :label="`${entry.incomeLabel} · ${t('whatIf.strategy.assetReturns.reinvestment')}`"
                        :parse="percentInRange(REINVESTMENT_RANGE)"
                        :invalid-message="percentRangeMessage(REINVESTMENT_RANGE)"
                        :min="REINVESTMENT_RANGE[0]"
                        :max="REINVESTMENT_RANGE[1]"
                        :step="1"
                        suffix="%"
                        @save="setAssumption(entry.id, { reinvestmentPercent: $event })"
                      >
                        <strong class="app-row-value">{{
                          formatPercentage(entry.reinvestment.value, 2)
                        }}</strong>
                        <q-icon name="edit" aria-hidden="true" />
                      </InlineValueEdit>
                    </span>
                  </div>
                </template>
              </template>

              <template v-else>
                <div class="sheet-subheading first-parameter-heading">
                  <h3 class="app-card-title">{{ t('whatIf.strategy.assetReturns.title') }}</h3>
                  <p class="app-card-subtitle">
                    {{ t('whatIf.strategy.assetReturns.description') }}
                  </p>
                </div>
                <div class="mix-list sheet-mix-list">
                  <AssetReturnItem
                    v-for="entry in sheetReturnEntries"
                    :key="entry.id"
                    group="strategy-investment-assumptions"
                    :type="entry.id"
                    :label="entry.label"
                    :caption="entry.description"
                    :value="formatRate(entry.assumptions.netTotalPercent)"
                  >
                    <StrategyAssetAssumptions
                      :type="entry.id"
                      :label="entry.label"
                      :assumptions="entry.assumptions"
                      :volatility="entry.volatility"
                      :modeled-properties="
                        entry.id === 'realEstate' ? sheetStrategy.modeledProperties : 0
                      "
                      :follows-property-models="sheetScenario.realEstateValuation !== 'scenario'"
                      @update="setAssumption(entry.id, $event)"
                      @update:volatility="setVolatility(entry.id, $event)"
                      @update:follows-property-models="setPropertyValuation"
                      @restore="restoreDefaults(entry.id)"
                    />
                  </AssetReturnItem>
                </div>
              </template>
            </section>
          </q-tab-panel>

          <q-tab-panel name="debt">
            <section class="sheet-settings-section debt-settings-section">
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
              <q-banner v-else rounded dense class="settings-note app-body">
                <template #avatar><q-icon name="info" size="sm" /></template>
                {{ t('whatIf.strategy.freedDebtPayments.releaseNote') }}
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
          :disable="!settingsValid"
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
      :deterministic-points="projection.points"
      :as-of-date="projectionAsOfDate"
      :monthly-contribution="Math.max(0, currentFlow.toInvestments)"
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
            :aria-label="t('whatIf.strategy.cashChartAria')"
          />
          <div class="result-breakdown four-values">
            <span class="projected-value-kpi">
              <small class="app-caption">{{
                t('whatIf.strategy.projectedCashAtHorizon', { when: horizonLabel })
              }}</small>
              <strong class="app-row-value">{{ formatCurrency(growth.cash.projected) }}</strong>
              <small class="app-caption">{{
                t('whatIf.strategy.inTodaysMoney', {
                  value: formatCurrency(growth.cash.projectedReal),
                })
              }}</small>
            </span>
            <span>
              <small class="app-caption">{{ t('whatIf.strategy.startingValue') }}</small>
              <strong class="app-row-value">{{ formatCurrency(growth.cash.starting) }}</strong>
            </span>
            <span>
              <small class="app-caption">{{ t('whatIf.strategy.cashContributions') }}</small>
              <strong class="app-row-value">{{ formatCurrency(growth.cash.contributions) }}</strong>
            </span>
            <span>
              <small class="app-caption">{{ t('whatIf.strategy.cashGrowth') }}</small>
              <strong class="app-row-value">{{ formatCurrency(growth.cash.growth) }}</strong>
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
            :aria-label="t('whatIf.strategy.freedomChartAria')"
          />
          <div class="result-breakdown four-values">
            <span class="projected-value-kpi">
              <small class="app-caption">{{
                t('whatIf.strategy.projectedAvailableWealthAtHorizon', { when: horizonLabel })
              }}</small>
              <strong class="app-row-value">{{
                formatCurrency(growth.availableWealth.projected)
              }}</strong>
              <small class="app-caption">{{
                t('whatIf.strategy.inTodaysMoney', {
                  value: formatCurrency(growth.availableWealth.projectedReal),
                })
              }}</small>
            </span>
            <span
              ><small class="app-caption">{{ t('whatIf.strategy.startingValue') }}</small
              ><strong class="app-row-value">{{
                formatCurrency(growth.availableWealth.starting)
              }}</strong></span
            >
            <span
              ><small class="app-caption">{{ t('whatIf.strategy.contributions') }}</small
              ><strong class="app-row-value">{{
                formatCurrency(growth.availableWealth.contributions)
              }}</strong></span
            >
            <span
              ><small class="app-caption">{{ t('whatIf.strategy.growth') }}</small
              ><strong class="app-row-value">{{
                formatCurrency(growth.availableWealth.growth)
              }}</strong></span
            >
          </div>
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
            :aria-label="t('whatIf.strategy.netWorthChartAria')"
          />
          <div class="detail-values large-detail-values">
            <span class="projected-value-kpi">
              <small class="app-caption">{{
                t('whatIf.strategy.projectedInvestmentAtHorizon', { when: horizonLabel })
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
              :normal-label="t('whatIf.strategy.debtProjection.normalPayment')"
              :accelerated-label="t('whatIf.strategy.debtProjection.withExtraPayment')"
              :aria-label="t('whatIf.strategy.debtProjection.chartAria')"
            />
            <div class="result-breakdown debt-result-breakdown">
              <span class="projected-value-kpi"
                ><small class="app-caption">{{ t('whatIf.strategy.finishEarlier') }}</small
                ><strong class="app-row-value">{{ debtMonthsEarlier }}</strong></span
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
                ><strong class="app-row-value">{{ debtPayoffDate }}</strong></span
              >
              <span
                ><small class="app-caption">{{ t('whatIf.strategy.interestSaved') }}</small
                ><strong class="app-row-value">{{ debtInterestSaved }}</strong></span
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
import { useCompactLayout } from '@/composables/useCompactLayout'
import { useScenarioDraft } from '@/composables/useScenarioDraft'
import * as settingsEdit from '@/domain/financial/strategy-settings'
import AppCard from '@/components/ui/AppCard.vue'
import AppPeriodSwitch from '@/components/ui/AppPeriodSwitch.vue'
import MortgageComparisonChart from '@/components/liabilities/MortgageComparisonChart.vue'
import StrategyAllocationRow from '@/components/what-if/StrategyAllocationRow.vue'
import StrategyAssetAssumptions from '@/components/what-if/StrategyAssetAssumptions.vue'
import StrategyHorizonSwitch from '@/components/what-if/StrategyHorizonSwitch.vue'
import StrategyMilestoneCard from '@/components/what-if/StrategyMilestoneCard.vue'
import StrategyProjectionChart from '@/components/what-if/StrategyProjectionChart.vue'
import StrategyProjectionViewSwitch from '@/components/what-if/StrategyProjectionViewSwitch.vue'
import AssetReturnItem from '@/components/financial/AssetReturnItem.vue'
import ScenarioActions from '@/components/financial/ScenarioActions.vue'
import InlineValueEdit from '@/components/financial/InlineValueEdit.vue'
import SimulationIssues from '@/components/financial/SimulationIssues.vue'
import { useDynamicStrategy } from '@/composables/useDynamicStrategy'
import StrategyDetails from '@/components/what-if/StrategyDetails.vue'
import StrategySavingsCard from '@/components/what-if/StrategySavingsCard.vue'
import {
  alignedPoints,
  currentStrategyFlow,
  findNetWorthMonth,
  presentValue,
  strategyGrowth,
  strategyNetWorthBreakdown,
} from '@/domain/financial/strategy-view'
import {
  defaultInvestmentVolatilities,
  defaultStrategyScenario,
  investmentTypeDefinitions,
  normalizeStrategyForOptions,
  normalizeStrategyScenario,
  ORDINARY_INCOME_GROWTH_RANGE,
  STRATEGY_ASSUMPTION_RANGES,
  strategyClassPaysIncome,
} from '../../functions/shared/plan/what-if.js'
import { displayProgressPercent } from '../../functions/shared/progress/metrics.js'
import { useFinancialModel } from '@/composables/useFinancialModel'
import { useAssetsStore } from '@/stores/assets-store'
import { useLiabilitiesStore } from '@/stores/liabilities-store'
import { useWhatIfStore } from '@/stores/what-if-store'
import { ACCENT_COLORS } from '@/config/chart-theme'
import { INVESTMENT_TYPE_META } from '@/config/investment-types'
import {
  formatCurrency,
  formatDuration,
  formatMonthYear,
  formatPercentage,
} from '@/utils/formatters'
import { isDemoWorkspaceId } from '@/domain/access/demo-workspace'
import { financialAsOfDate } from '@/domain/financial/as-of-date'
import { strategyIssues } from '@/domain/financial/simulation-issues'
import { projectionMonthDate } from '@/utils/chart-time-axis'

const StrategyMonteCarloDialog = defineAsyncComponent(
  () => import('@/components/what-if/StrategyMonteCarloDialog.vue'),
)

const $q = useQuasar()
const compact = useCompactLayout()
const { t } = useI18n()
const router = useRouter()
const model = useFinancialModel()
const assetsStore = useAssetsStore()
const liabilitiesStore = useLiabilitiesStore()
const whatIfStore = useWhatIfStore()
const pageError = ref(null)
const calculationInfoDialogOpen = ref(false)
const investmentTypeDialogOpen = ref(false)
const pendingInvestmentType = ref(null)
const initialScenarioDialogOpen = ref(false)
const initialScenarioName = ref('')
const projectionChartMode = ref('total')
const netWorthChartMode = ref('total')
const allocationSheetOpen = ref(false)
const { INFLATION_RANGE, percentInRange } = settingsEdit
const REINVESTMENT_RANGE = STRATEGY_ASSUMPTION_RANGES.reinvestmentPercent
const settingsDraft = useScenarioDraft({
  source: () => activeScenario.value,
  normalize: normalizeStrategyScenario,
  save: (next) => persist(replaceScenario(next)),
})
const sheetScenario = settingsDraft.scenario
const settingsSaving = settingsDraft.saving
const settingsTab = ref('allocation')
// Two views of the same draft: Basic edits totals, Advanced their components.
const assumptionsView = ref('basic')
const assumptionsViewOptions = computed(() =>
  ['basic', 'advanced'].map((value) => ({
    value,
    label: t(`whatIf.strategy.assumptionsView.${value}`),
  })),
)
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
const config = computed(() => whatIfStore.config)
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
const {
  strategy,
  strategyFor,
  projection,
  baseline,
  debtPayoff: strategyDebtPayoff,
  currentMilestones,
  freedomMilestone,
  freedomReachedMonth,
} = useDynamicStrategy({ scenario: () => activeScenario.value })
const strategyDebts = computed(() => strategy.value.debts)
const isViable = computed(() => projection.value.viability.firstDeficitMonth == null)
// A deficit in the first month leaves nothing to project, only today's position.
const hasProjection = computed(() => projection.value.points.length > 1)
// The Savings Capacity of the first month is what the allocation splits today; it changes every month.
const currentFlow = computed(() => currentStrategyFlow(projection.value))
const currentSavings = computed(() => currentFlow.value.savingsCapacity)
const monthlySavings = computed(() => Math.max(0, currentSavings.value))
const hasStrategyDebts = computed(() => strategyDebts.value.length > 0)
const allocation = computed(() => projection.value.allocation)
// The Settings sheet reads and edits the draft; the rest of the page keeps the persisted scenario.
// Shares are edited one by one, so they may not add up to 100% yet. The scenario draft, which only holds
// valid splits, receives them when they do. `null` until the first edit.
const allocationEdit = ref(null)
const investmentMixEdit = ref(null)
const sheetAllocation = computed(
  () =>
    allocationEdit.value ??
    normalizeStrategyForOptions(sheetScenario.value.allocation, {
      cash: true,
      debt: hasStrategyDebts.value,
    }),
)
const sheetInvestmentMix = computed(
  () => investmentMixEdit.value ?? sheetScenario.value.investmentMix,
)
const sheetAllocationTotal = computed(() => settingsEdit.allocationTotal(sheetAllocation.value))
const sheetMixTotal = computed(() => settingsEdit.investmentMixTotal(sheetInvestmentMix.value))
const sheetAllocationValid = computed(() => sheetAllocationTotal.value === 100)
const sheetMixValid = computed(() => sheetMixTotal.value === 100)
const settingsValid = computed(() => sheetAllocationValid.value && sheetMixValid.value)
// Valuation date of the projections: month 0 of every chart.
const projectionAsOfDate = computed(() => financialAsOfDate(workspaceId.value))
const finalPoint = computed(() => projection.value.points.at(-1))
/** Moment of the last projected point: the horizon, or the last month before the deficit. */
const horizonLabel = computed(() =>
  isViable.value
    ? t('whatIf.strategy.whenYears', { years: activeScenario.value.horizonYears })
    : t('whatIf.strategy.whenDate', {
        date: formatMonthYear(
          projectionMonthDate(projectionAsOfDate.value, finalPoint.value.month),
        ),
      }),
)
const growth = computed(() => strategyGrowth(projection.value, activeScenario.value.investmentMix))
// Without a payoff date the plan stops being viable before the last debt is repaid.
const debtPayoffDate = computed(() =>
  strategyDebtPayoff.value.allPaidDate
    ? formatMonthYear(strategyDebtPayoff.value.allPaidDate)
    : '—',
)
const debtMonthsEarlier = computed(() =>
  strategyDebtPayoff.value.monthsEarlier == null
    ? '—'
    : formatDuration(strategyDebtPayoff.value.monthsEarlier, t),
)
const debtInterestSaved = computed(() =>
  strategyDebtPayoff.value.interestSaved == null
    ? '—'
    : formatCurrency(strategyDebtPayoff.value.interestSaved),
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
        date: strategyDebtPayoff.value.debts[id]?.payoffDate
          ? formatMonthYear(strategyDebtPayoff.value.debts[id].payoffDate)
          : '—',
      }),
    }
  }),
)
// The investment types Available Wealth counts (Business equity is not one of them).
const FREEDOM_BREAKDOWN_TYPES = ['stockMarket', 'realEstate', 'fixedIncome', 'crypto', 'other']
// Freedom charts Available Wealth: Cash plus the investments Freedom counts, never Business equity.
const availableWealthProjectionPoints = computed(() =>
  projection.value.points.map(({ month, cash, availableWealth, balances }) => ({
    month,
    value: availableWealth,
    breakdown: {
      cash,
      ...Object.fromEntries(FREEDOM_BREAKDOWN_TYPES.map((type) => [type, balances[type]])),
    },
  })),
)
const cashProjectionPoints = computed(() =>
  projection.value.points.map(({ month, cash }) => ({ month, value: cash })),
)
const netWorthPoints = computed(() =>
  projection.value.points.map((point) => ({
    month: point.month,
    value: point.netWorth,
    breakdown: strategyNetWorthBreakdown(point, strategy.value.otherNetWorth),
  })),
)
const baselinePoints = (value) => alignedPoints(projection.value.points, baseline.value, value)
const baselineAvailableWealthProjectionPoints = computed(() =>
  baselinePoints(({ availableWealth }) => availableWealth),
)
const baselineCashProjectionPoints = computed(() => baselinePoints(({ cash }) => cash))
const baselineNetWorthPoints = computed(() => baselinePoints(({ netWorth }) => netWorth))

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
const sheetMix = computed(() =>
  Object.entries(sheetInvestmentMix.value).map(([id, value]) => ({
    id,
    ...INVESTMENT_TYPE_META[id],
    label: t(INVESTMENT_TYPE_META[id].labelKey),
    description: t(`whatIf.strategy.investmentTypes.${id}`),
    ...value,
  })),
)
// The assumptions of the scenario being edited, with where each value comes from.
const sheetStrategy = computed(() => strategyFor(sheetScenario.value))
const sheetIncomeGrowth = computed(() => sheetStrategy.value.assumptions.ordinaryIncomeGrowth)
// A type with no asset of yours and no share of the new money has nothing to assume a return for.
const sheetReturnEntries = computed(() => {
  const { assumptions, opening } = sheetStrategy.value
  return [
    {
      id: 'cash',
      ...INVESTMENT_TYPE_META.cash,
      label: t(INVESTMENT_TYPE_META.cash.labelKey),
      description: t('whatIf.strategy.cashDescription'),
      assumptions: assumptions.cash,
      volatility: null,
    },
    ...investmentTypeDefinitions
      .filter(({ id }) => opening.balances[id] > 0 || sheetScenario.value.investmentMix[id])
      .map(({ id }) => ({
        id,
        ...INVESTMENT_TYPE_META[id],
        label: t(INVESTMENT_TYPE_META[id].labelKey),
        description: t(`whatIf.strategy.investmentTypes.${id}`),
        assumptions: assumptions.classes[id],
        volatility: sheetScenario.value.investmentVolatilities[id],
      })),
  ]
})
const basicReturnEntries = computed(() =>
  sheetReturnEntries.value.map((entry) => {
    const total = settingsEdit.netTotalField(entry.id, entry.assumptions)
    return {
      ...entry,
      total,
      caption: t(`whatIf.strategy.assetReturns.source.${total.source}`),
      note: basicReturnNote(entry.id),
    }
  }),
)
function basicReturnNote(id) {
  if (strategyClassPaysIncome(id)) return ''
  const followsModels =
    id === 'realEstate' &&
    sheetStrategy.value.modeledProperties > 0 &&
    sheetScenario.value.realEstateValuation !== 'scenario'
  return [
    t(`whatIf.strategy.basicReturns.incomeExcluded.${id}`),
    ...(followsModels ? [t('whatIf.strategy.basicReturns.propertyModels')] : []),
  ].join(' ')
}
const reinvestmentEntries = computed(() =>
  sheetReturnEntries.value
    .filter(({ assumptions }) => assumptions.grossYield.value > 0)
    .map(({ id, assumptions }) => ({
      id,
      incomeLabel: t(`whatIf.strategy.reinvestment.income.${id}`),
      reinvestment: assumptions.reinvestment,
    })),
)
const sheetMixOptions = computed(() =>
  investmentTypeDefinitions
    .filter(({ id }) => !sheetInvestmentMix.value[id])
    .map(({ id }) => ({
      value: id,
      label: t(INVESTMENT_TYPE_META[id].labelKey),
      icon: INVESTMENT_TYPE_META[id].icon,
    })),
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
const monteCarloOpen = ref(false)
const monteCarloMounted = ref(false)
const monteCarloInputs = computed(() => {
  const { opening, assumptions } = strategy.value
  const { allocation, investmentMix, investmentVolatilities, horizonYears, freedDebtPayments } =
    activeScenario.value
  return {
    workspaceId: workspaceId.value,
    memberId: selectedMemberId.value,
    simulation: {
      opening,
      assumptions,
      // Only what the simulation reads: renaming a scenario must not invalidate a result.
      scenario: {
        allocation,
        investmentMix,
        investmentVolatilities,
        horizonYears,
        freedDebtPayments,
      },
      freedomTarget: freedomMilestone.value?.target ?? null,
    },
  }
})
const issues = computed(() => {
  const { firstDeficitMonth } = projection.value.viability
  return strategyIssues({
    strategy: strategy.value,
    projection: projection.value,
    deficitDate: firstDeficitMonth
      ? projectionMonthDate(projectionAsOfDate.value, firstDeficitMonth)
      : null,
  })
})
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
const currentNetWorth = computed(() => projection.value.points[0].netWorth)
const projectedNetWorth = computed(() => finalPoint.value.netWorth)
const projectedRealNetWorth = computed(() =>
  presentValue(projectedNetWorth.value, finalPoint.value),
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
  const notReached = isViable.value
    ? t('whatIf.strategy.notReachedInHorizon', { years: activeScenario.value.horizonYears })
    : t('whatIf.strategy.notReachedWhileViable')

  const safetyId = `safety_${activeScenario.value.cashTargetMonths}_months`
  const safety = currentMilestones.value.find(({ id }) => id === safetyId)
  const { cashTargetMonth } = projection.value
  const { cash: finalCash, cashTarget, safetyMonths, freedomYears } = finalPoint.value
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
    todayValue: coverageValue('months', safety?.currentValue),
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
    projectedValue: coverageValue('months', safetyMonths),
    projectedQualifier: t('whatIf.strategy.inflationAdjustedQualifier'),
    resultValue: coverageValue('months', safetyMonths),
    resultQualifier: t('whatIf.strategy.inflationAdjustedQualifier'),
    overviewValue: formatCurrency(finalCash),
    overviewLabel: t('whatIf.strategy.projectedCashLabel'),
    summary: t('whatIf.strategy.projectedCashSummary', {
      value: formatCurrency(finalCash),
    }),
    description: t('whatIf.strategy.projectedCashWithInflationKpi', {
      value: formatCurrency(finalCash),
      target: formatCurrency(cashTarget),
      months: formatNumber(safetyMonths),
    }),
    result:
      cashTargetMonth === 0
        ? t('whatIf.cash.milestoneAchieved')
        : cashTargetMonth != null
          ? reachEstimate(cashTargetMonth)
          : allocation.value.cash <= 0
            ? t('whatIf.strategy.noExtraSavingsAllocated')
            : notReached,
    status:
      cashTargetMonth != null ? 'positive' : allocation.value.cash > 0 ? 'progress' : 'negative',
  })
  outcomes.at(-1).badgeResult = outcomes.at(-1).result

  const freedom = freedomMilestone.value
  if (freedom) {
    const reachedMonth = freedomReachedMonth.value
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
      projectedValue: coverageValue('years', freedomYears),
      projectedQualifier: t('whatIf.strategy.inflationAdjustedQualifier'),
      resultValue: coverageValue('years', freedomYears),
      resultQualifier: t('whatIf.strategy.inflationAdjustedQualifier'),
      overviewValue: coverageValue('years', freedomYears),
      overviewLabel: t('whatIf.strategy.fundedYearsLabel'),
      summary: t('whatIf.strategy.fundedYearsSummary', {
        years: formatNumber(freedomYears),
      }),
      description: t('whatIf.strategy.freedomProjectedWithInflationKpi', {
        adjustedYears: formatNumber(freedomYears),
      }),
      result:
        reachedMonth != null
          ? reachedMonth === 0
            ? t('whatIf.cash.milestoneAchieved')
            : reachEstimate(reachedMonth)
          : notReached,
      status:
        reachedMonth != null ? 'positive' : allocation.value.invest > 0 ? 'progress' : 'negative',
    })
    outcomes.at(-1).badgeResult = outcomes.at(-1).result
  }

  const netWorth =
    currentMilestones.value.find(({ family, reached }) => family === 'netWorth' && !reached) ||
    currentMilestones.value.findLast(({ family }) => family === 'netWorth')
  if (netWorth) {
    const netWorthReachedMonth = findNetWorthMonth(projection.value.monthlyPoints, netWorth)
    const finalNetWorth = projectedNetWorth.value
    const netWorthProgressPercent = milestoneProgressPercent(netWorth)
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
      projectedLabel: t('whatIf.strategy.projectedNetWorthAt', { when: horizonLabel.value }),
      projectedValue: formatCurrency(finalNetWorth),
      projectedQualifier: t('whatIf.strategy.percentOfGoal', {
        percentage: projectedNetWorthProgress,
      }),
      resultValue: formatCurrency(finalNetWorth),
      resultQualifier: t('whatIf.strategy.projectedResultContext', {
        when: horizonLabel.value,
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
      result:
        netWorthReachedMonth == null
          ? notReached
          : netWorthReachedMonth === 0
            ? t('whatIf.cash.milestoneAchieved')
            : reachEstimate(netWorthReachedMonth),
      status:
        netWorthReachedMonth != null
          ? 'positive'
          : finalNetWorth > netWorth.currentValue
            ? 'progress'
            : 'negative',
    })
    outcomes.at(-1).badgeResult = outcomes.at(-1).result
  }

  if (hasStrategyDebts.value) {
    const id = 'debt_free'
    const payoff = strategyDebtPayoff.value
    const monthlyDebtContribution = monthlyFor(allocation.value.debt)
    const payoffMonth = payoff.allPaidMonth
    const projectedBalance = finalPoint.value.debt
    const debtsLabel =
      strategyDebts.value.length === 1 ? strategyDebts.value[0].name : t('whatIf.strategy.allDebts')
    const repaidInHorizon = payoffMonth != null && payoffMonth <= finalPoint.value.month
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
      goalReachedQualifier: payoffMonth == null ? '' : debtPayoffDate.value,
      goalReachedIcon: '',
      projectedLabel: t('whatIf.strategy.timeSaved'),
      projectedValue: debtMonthsEarlier.value,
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
        payoffMonth == null
          ? t('whatIf.strategy.notReachedWhileViable')
          : monthlyDebtContribution <= 0
            ? t('whatIf.strategy.noExtraDebtReduction')
            : t('whatIf.strategy.modeledDebtResult', { date: debtPayoffDate.value }),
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
  () => (loading.value ? [] : strategyOutcomes.value),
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

function openSettings(tab = 'allocation') {
  settingsDraft.begin()
  allocationEdit.value = null
  investmentMixEdit.value = null
  settingsTab.value = tab
  assumptionsView.value = 'basic'
  allocationSheetOpen.value = true
}

async function saveSettings() {
  if (!settingsValid.value) return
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
  allocationEdit.value = settingsEdit.setAllocation(sheetAllocation.value, key, value)
  if (sheetAllocationValid.value) settingsDraft.apply({ allocation: allocationEdit.value })
}

function setMixAllocation(id, value) {
  applyMix(settingsEdit.setInvestmentMixAllocation(sheetInvestmentMix.value, id, value))
}

function openInvestmentTypeDialog() {
  pendingInvestmentType.value = sheetMixOptions.value[0]?.value || null
  investmentTypeDialogOpen.value = true
}

function confirmInvestmentType() {
  if (!pendingInvestmentType.value) return
  applyMix(settingsEdit.addInvestmentType(sheetInvestmentMix.value, pendingInvestmentType.value))
  investmentTypeDialogOpen.value = false
}

function removeMix(id) {
  applyMix(settingsEdit.removeInvestmentType(sheetInvestmentMix.value, id))
}

function applyMix(mix) {
  investmentMixEdit.value = mix
  if (sheetMixValid.value) settingsDraft.apply({ investmentMix: mix })
}

/** `{ field: value }` sets an assumption of the user; `null` goes back to the model or the estimate. */
function setAssumption(type, changes) {
  settingsDraft.apply({
    assumptions: settingsEdit.setAssumptions(sheetScenario.value.assumptions, type, changes),
  })
}

function setVolatility(id, value) {
  settingsDraft.apply({
    investmentVolatilities: { ...sheetScenario.value.investmentVolatilities, [id]: value },
  })
}

function setPropertyValuation(followsModels) {
  settingsDraft.apply({ realEstateValuation: followsModels ? undefined : 'scenario' })
}

/** Leaves a type without assumptions of the user and with its default volatility. */
function restoreDefaults(id) {
  const assumptions = { ...sheetScenario.value.assumptions }
  delete assumptions[id]
  settingsDraft.apply({ assumptions })
  if (id !== 'cash') setVolatility(id, defaultInvestmentVolatilities[id])
}

function percentRangeMessage([min, max]) {
  return t('whatIf.strategy.percentRange', { min, max })
}

function setFreedDebtPayments(value) {
  settingsDraft.apply({ freedDebtPayments: value })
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
  if (months < 12) return t('whatIf.strategy.inMonthsShort', { months }, months)
  const years = Math.ceil(months / 12)
  return t('whatIf.strategy.inYearsShort', { years }, years)
}

function goalReachedQualifier(months) {
  if (months === 0) return t('whatIf.strategy.targetMet')
  if (months == null)
    return isViable.value
      ? t('whatIf.strategy.withinProjection', { years: activeScenario.value.horizonYears })
      : t('whatIf.strategy.notReachedWhileViable')
  const estimated = new Date(`${financialAsOfDate(workspaceId.value)}T00:00:00Z`)
  estimated.setUTCMonth(estimated.getUTCMonth() + Math.max(0, Math.ceil(months)))
  return t('whatIf.strategy.estimatedYear', { year: estimated.getUTCFullYear() })
}

function projectedCoverageLabel() {
  return t('whatIf.strategy.projectedCoverageAt', { when: horizonLabel.value })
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
  if (months < 12) return t('whatIf.strategy.estimatedReachMonths', { months }, months)
  const years = Math.ceil(months / 12)
  return t('whatIf.strategy.estimatedReachYears', { years }, years)
}

const formatRate = (value) => formatPercentage(value, 1)

/** A coverage in months or years; without a Cost of Life there is nothing to cover. */
function coverageValue(unit, value) {
  return value == null ? '—' : t(`whatIf.strategy.${unit}Value`, { [unit]: formatNumber(value) })
}

function formatNumber(value) {
  if (value == null) return '—'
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
.overview-section-heading {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 1rem;
}
.overview-section-heading h2 {
  margin: 0;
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
.overview-outcome-list {
  display: grid;
  grid-auto-columns: minmax(0, 1fr);
  grid-auto-flow: column;
  gap: 0;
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
  padding: var(--space-2) var(--space-4);
  position: relative;
  border: 0;
  border-radius: var(--radius-md);
  background: transparent;
  color: var(--color-ink);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.overview-outcome:first-child {
  padding-left: var(--space-2);
}
// A border would follow the rounded corners of the item: the divider is its own straight line.
.overview-outcome:not(:first-child)::before {
  position: absolute;
  inset: var(--space-2) auto var(--space-2) 0;
  width: 1px;
  background: var(--color-line);
  content: '';
}
// The background of the selected item already separates it from its neighbours.
.overview-outcome[aria-pressed='true']::before,
.overview-outcome[aria-pressed='true'] + .overview-outcome::before {
  content: none;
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
.desktop-strategy-chart,
.desktop-mortgage-chart {
  margin-top: 0.25rem;
}
.desktop-result-breakdown {
  margin-top: 0.35rem;
}
.sheet-subheading h3,
.sheet-subheading p {
  margin: 0;
}
.sheet-subheading p {
  margin-top: 0.3rem;
}
.sheet-settings-section {
  min-width: 0;
}
.model-parameters-section .sheet-subheading {
  margin-top: 1rem;
  padding-top: 0.9rem;
}
.sheet-settings-section .first-parameter-heading {
  margin-top: 0;
  padding-top: 0;
  border-top: 0;
}
.current-savings {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-4);
  padding-bottom: var(--space-3);
  border-bottom: 1px solid var(--color-line);
}
.assumptions-view-switch {
  width: fit-content;
  margin-bottom: var(--space-4);
}
.debt-settings-section {
  display: grid;
  gap: var(--space-4);
}
// Quasar shifts the group to the left, where the tab panel cuts its border.
.debt-settings-section .financial-form-options {
  margin-left: 0;
}
.settings-note {
  background: var(--color-surface-soft);
  color: var(--color-copy);
}
.basic-return-list > article + article {
  border-top: 1px solid var(--color-line);
}
.basic-return-value {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
}
.editable-metric.editable-metric--icon {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: var(--space-2);
}
.metric-stack {
  display: grid;
  justify-items: end;
}
.mix-card-info {
  color: var(--color-copy);
  cursor: help;
}
.reinvestment-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  padding: var(--space-3) 0;
}
.reinvestment-row + .reinvestment-row {
  border-top: 1px solid var(--color-line);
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
  border: 1px dashed var(--color-primary-border);
  border-radius: 0.75rem;
  background: var(--color-surface-soft);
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
  color: var(--color-danger-dark);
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
@media (max-width: bp.$desktop-min - 1px) {
  .desktop-projections {
    display: none;
  }
}

.strategy-header {
  @include scenario-page-header;
}
.strategy-details-card {
  margin-top: 1rem;
}

@media (max-width: bp.$md-max) {
  .overview-outcome-list {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    grid-auto-flow: row;
    row-gap: var(--space-4);
  }
  .overview-outcome:nth-child(odd) {
    padding-left: var(--space-2);
  }
  .overview-outcome:nth-child(odd)::before {
    content: none;
  }
}

@media (max-width: bp.$content-compact-max) {
  .strategy-overview {
    gap: 0.8rem;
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
