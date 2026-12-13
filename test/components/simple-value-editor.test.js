import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { compileScript, parse } from '@vue/compiler-sfc'
import * as vue from 'vue'
import * as money from '../../functions/shared/core/money.js'

const dependencies = {
  vue,
  'vue-i18n': { useI18n: () => ({ t: (key) => key }) },
  '@/utils/formatters': { currencySymbol: '€' },
  '../../../functions/shared/core/money.js': money,
}

/**
 * Compiles the `<script setup>` of the real component and runs its setup with injected modules, so
 * the test exercises the shipped save handler without a DOM or a Vue build plugin.
 */
function setupEditor(value) {
  const path = new URL('../../src/components/financial/SimpleValueEditor.vue', import.meta.url)
  const { descriptor } = parse(readFileSync(path, 'utf8'))
  const { content } = compileScript(descriptor, { id: 'simple-value-editor' })
  const body = content
    .replace(/import\s*\{([^}]*)\}\s*from\s*'([^']+)'/g, (_, names, from) => {
      if (!(from in dependencies)) throw new Error(`Unmocked import ${from}`)
      return `const {${names}} = __deps[${JSON.stringify(from)}]`
    })
    .replace(/export default/, 'return')
  const component = new Function('__deps', body)(dependencies)
  const emitted = []
  const bindings = component.setup(
    { value, formattedValue: '', saving: false, disabled: false, invalidMessage: '' },
    { emit: (...args) => emitted.push(args), expose: () => {} },
  )
  return { save: bindings.save, emitted }
}

describe('SimpleValueEditor', () => {
  it('does not emit a save when the value has not changed', () => {
    const { save, emitted } = setupEditor(0)
    save(0)
    save('0')
    expect(emitted).toEqual([])
  })

  it('emits the normalized value when it changes', () => {
    const { save, emitted } = setupEditor(1000)
    save('1250.5')
    expect(emitted).toEqual([['save', 1250.5]])
  })

  it('ignores an invalid value', () => {
    const { save, emitted } = setupEditor(10)
    save('-5')
    expect(emitted).toEqual([])
  })
})
