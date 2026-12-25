const routes = [
  {
    path: '/',
    name: 'login',
    component: () => import('@/pages/LoginPage.vue'),
  },
  {
    path: '/invite/:token',
    name: 'workspace-invite',
    component: () => import('@/pages/WorkspaceInvitePage.vue'),
  },
  {
    path: '/home',
    component: () => import('@/layouts/AppLayout.vue'),
    meta: { requiresAuth: true },
    children: [
      {
        path: '',
        name: 'home',
        component: () => import('@/pages/HomePage.vue'),
      },
      {
        path: 'pro',
        name: 'pro',
        redirect: { name: 'account', hash: '#pro' },
      },
      {
        path: 'account',
        name: 'account',
        component: () => import('@/pages/AccountPage.vue'),
      },
      {
        path: 'workspaces/new',
        name: 'create-workspace',
        component: () => import('@/pages/CreateWorkspacePage.vue'),
      },
      {
        path: 'workspaces/:workspaceId',
        name: 'workspace-dashboard',
        component: () => import('@/pages/WorkspaceDashboardPage.vue'),
      },
      {
        path: 'workspaces/:workspaceId/setup',
        name: 'setup',
        component: () => import('@/pages/SetupPage.vue'),
      },
      {
        path: 'workspaces/:workspaceId/assets',
        name: 'assets',
        component: () => import('@/pages/AssetsPage.vue'),
      },
      {
        path: 'workspaces/:workspaceId/assets/investment/:assetId/portfolio',
        name: 'investment-portfolio',
        meta: { requiresPro: true },
        component: () => import('@/pages/InvestmentPortfolioPage.vue'),
      },
      {
        path: 'workspaces/:workspaceId/assets/real-estate/:assetId/model',
        name: 'real-estate-model',
        meta: { requiresPro: true },
        component: () => import('@/pages/RealEstateModelPage.vue'),
      },
      {
        path: 'workspaces/:workspaceId/assets/cash/:assetId/model',
        name: 'cash-model',
        meta: { requiresPro: true },
        component: () => import('@/pages/CashModelPage.vue'),
      },
      {
        path: 'workspaces/:workspaceId/assets/:category',
        name: 'asset-category',
        component: () => import('@/pages/AssetCategoryPage.vue'),
      },
      {
        path: 'workspaces/:workspaceId/liabilities',
        name: 'liabilities',
        component: () => import('@/pages/LiabilitiesPage.vue'),
      },
      {
        path: 'workspaces/:workspaceId/liabilities/loans/:liabilityId/model',
        name: 'mortgage-detail',
        meta: { requiresPro: true },
        component: () => import('@/pages/MortgageDetailPage.vue'),
      },
      {
        path: 'workspaces/:workspaceId/liabilities/:category',
        name: 'liability-category',
        component: () => import('@/pages/LiabilityCategoryPage.vue'),
      },
      {
        path: 'workspaces/:workspaceId/progress',
        name: 'progress',
        component: () => import('@/pages/ProgressPage.vue'),
      },
      {
        path: 'workspaces/:workspaceId/achievements',
        name: 'achievements',
        redirect: (to) => ({
          name: 'progress',
          params: { workspaceId: to.params.workspaceId },
          query: { ...to.query, tab: 'achievements' },
        }),
      },
      {
        path: 'workspaces/:workspaceId/plan',
        name: 'plan',
        component: () => import('@/pages/PlanPage.vue'),
      },
      {
        path: 'workspaces/:workspaceId/what-if',
        name: 'what-if',
        component: () => import('@/pages/WhatIfPage.vue'),
      },
      {
        path: 'workspaces/:workspaceId/what-if/strategy',
        name: 'what-if-strategy',
        meta: { requiresPro: true },
        component: () => import('@/pages/WhatIfStrategyPage.vue'),
      },
      {
        path: 'workspaces/:workspaceId/what-if/retirement',
        name: 'what-if-retirement',
        meta: { requiresPro: true },
        component: () => import('@/pages/RetirementPage.vue'),
      },
      {
        path: 'workspaces/:workspaceId/income',
        name: 'income',
        component: () => import('@/pages/IncomePage.vue'),
      },
      {
        path: 'workspaces/:workspaceId/income/:category',
        name: 'income-category',
        component: () => import('@/pages/IncomeCategoryPage.vue'),
      },
      {
        path: 'workspaces/:workspaceId/expenses',
        name: 'expenses',
        component: () => import('@/pages/ExpensesPage.vue'),
      },
      {
        path: 'workspaces/:workspaceId/expenses/tracker',
        name: 'expense-tracker',
        component: () => import('@/pages/ExpenseTrackerPage.vue'),
      },
      {
        path: 'workspaces/:workspaceId/expenses/:category',
        name: 'expense-category',
        component: () => import('@/pages/ExpenseCategoryPage.vue'),
      },
    ],
  },
  ...(import.meta.env.DEV
    ? [
        {
          path: '/design-system',
          name: 'design-system',
          component: () => import('@/pages/DesignSystemPage.vue'),
        },
      ]
    : []),
  {
    path: '/:pathMatch(.*)*',

    name: 'not-found',
    component: () => import('@/pages/NotFoundPage.vue'),
  },
]

export default routes
