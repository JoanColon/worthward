import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { compileScript, parse } from '@vue/compiler-sfc'
import * as vue from 'vue'

const t = (key) => key
const dependencies = {
  vue,
  'vue-i18n': { useI18n: () => ({ t }) },
  '@/components/financial/FinancialRowActions.vue': { default: {} },
}

/** Runs the real `<script setup>` of a component without a DOM, with its imports injected. */
function setup(relativePath, props) {
  const path = new URL(`../../src/${relativePath}`, import.meta.url)
  const { descriptor } = parse(readFileSync(path, 'utf8'))
  const { content } = compileScript(descriptor, { id: relativePath })
  const body = content
    .replace(/import\s+(\w+)\s+from\s*'([^']+)'/g, (_, name, from) => {
      if (!(from in dependencies)) throw new Error(`Unmocked import ${from}`)
      return `const ${name} = __deps[${JSON.stringify(from)}].default`
    })
    .replace(/import\s*\{([^}]*)\}\s*from\s*'([^']+)'/g, (_, names, from) => {
      if (!(from in dependencies)) throw new Error(`Unmocked import ${from}`)
      return `const {${names}} = __deps[${JSON.stringify(from)}]`
    })
    .replace(/export default/, 'return')
  const component = new Function('__deps', body)(dependencies)
  const emitted = []
  const bindings = component.setup(props, {
    emit: (...args) => emitted.push(args),
    expose: () => {},
  })
  return { bindings, emitted }
}

const category = { nameKey: 'category.name', icon: 'home' }
const rowActions = (props) =>
  setup('components/financial/FinancialCategoryRow.vue', {
    category,
    accent: '#000',
    status: '',
    simple: false,
    breakdownReady: false,
    breakdownBlockedText: '',
    archivable: false,
    readOnly: false,
    ...props,
  })
const ids = (bindings) => bindings.actions.value.map(({ id }) => id)

describe('FinancialRowActions', () => {
  const groupsOf = (actions) =>
    setup('components/financial/FinancialRowActions.vue', { name: 'x', actions }).bindings.groups
      .value

  it('orders actions as view, structure and removal whatever the order given', () => {
    const groups = groupsOf([
      { id: 'delete', group: 'removal' },
      { id: 'add', group: 'structure' },
      { id: 'edit', group: 'view' },
    ])
    expect(groups.map(({ id }) => id)).toEqual(['view', 'structure', 'removal'])
  })

  it('puts the actions of a grouping row ahead of those of its item', () => {
    const groups = groupsOf([
      { id: 'edit', group: 'view' },
      { id: 'add', group: 'subcategory' },
      { id: 'delete', group: 'removal' },
    ])
    expect(groups.map(({ id }) => id)).toEqual(['subcategory', 'view', 'removal'])
  })

  it('renders no group, and therefore no menu, without actions', () => {
    expect(groupsOf([])).toEqual([])
    expect(groupsOf([{ id: 'x', group: 'removal' }]).map(({ id }) => id)).toEqual(['removal'])
  })
})

describe('FinancialCategoryRow actions', () => {
  it('offers edit, break down and delete category on a simple category', () => {
    const { bindings } = rowActions({ simple: true, breakdownReady: true })
    expect(ids(bindings)).toEqual(['open', 'breakdown', 'delete'])
    expect(bindings.actions.value.find(({ id }) => id === 'open').label).toBe('common.editEstimate')
    expect(bindings.actions.value.find(({ id }) => id === 'delete')).toMatchObject({
      label: 'common.deleteCategory',
      tone: 'negative',
    })
  })

  it('keeps break down visible but disabled with its reason while it is blocked', () => {
    const { bindings } = rowActions({ simple: true, breakdownBlockedText: 'blocked' })
    expect(bindings.actions.value.find(({ id }) => id === 'breakdown')).toMatchObject({
      disabled: true,
      caption: 'blocked',
    })
  })

  it('offers only view details and delete category on a detailed category', () => {
    const { bindings } = rowActions({})
    expect(ids(bindings)).toEqual(['open', 'delete'])
    expect(bindings.actions.value[0].label).toBe('common.viewDetails')
  })

  it('adds archive only where the section allows it', () => {
    expect(ids(rowActions({ simple: true, archivable: true }).bindings)).toEqual([
      'open',
      'breakdown',
      'archive',
      'delete',
    ])
    expect(ids(rowActions({ simple: true }).bindings)).not.toContain('archive')
    expect(ids(rowActions({ archivable: true }).bindings)).not.toContain('archive')
  })

  it('offers no management action when the workspace is read-only', () => {
    expect(ids(rowActions({ simple: true, archivable: true, readOnly: true }).bindings)).toEqual([
      'open',
    ])
  })

  it('emits the chosen action by name', () => {
    const { bindings, emitted } = rowActions({ simple: true })
    bindings.onSelect('delete')
    expect(emitted).toEqual([['delete']])
  })
})

describe('shared management pattern', () => {
  const read = (file) => readFileSync(new URL(`../../src/${file}`, import.meta.url), 'utf8')
  const forms = [
    'components/assets/AssetForm.vue',
    'components/liabilities/LiabilityForm.vue',
    'components/income/IncomeForm.vue',
    'components/expenses/ExpenseForm.vue',
  ]

  it('keeps Delete, Archive and Restore out of the edit forms', () => {
    for (const form of forms) {
      const source = read(form)
      expect(source, form).not.toMatch(/#menu|\$emit\('(delete|archive|restore)'\)/)
      expect(source, form).not.toMatch(/'(delete|archive|restore)'\]/)
    }
    expect(read('components/financial/FinancialFormFooter.vue')).not.toContain('slot name="menu"')
  })

  it('uses one confirmation layout for every delete dialog', () => {
    for (const page of [
      'pages/AssetCategoryPage.vue',
      'pages/LiabilityCategoryPage.vue',
      'pages/IncomeCategoryPage.vue',
      'pages/ExpenseCategoryPage.vue',
      'pages/ExpensesPage.vue',
    ]) {
      expect(read(page), page).not.toMatch(/confirm-first|confirm-flat|actions-align/)
    }
  })

  it('confirms Archive before any model change on both Expenses pages', () => {
    expect(read('pages/ExpensesPage.vue')).toContain('v-model="archiveDialog"')
    expect(read('pages/ExpensesPage.vue')).not.toContain('saveSimpleLifecycle')
    expect(read('pages/ExpenseCategoryPage.vue')).toContain('v-model="lifecycleDialog"')
  })

  it('lets only unsaved items leave an Expenses breakdown draft', () => {
    const dialog = read('components/expenses/ExpenseCategoryDialog.vue')
    expect(dialog).toContain('v-if="item._new"')
    expect(dialog).toContain('removeDraftItems([item._clientId])')
    expect(dialog).toMatch(/\(item\) => !\(item\._new && removed\.has\(item\._clientId\)\)/)
  })
})
