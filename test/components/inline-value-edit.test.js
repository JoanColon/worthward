import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { compileScript, parse } from '@vue/compiler-sfc'
import * as vue from 'vue'
import * as money from '../../functions/shared/core/money.js'

const dependencies = {
  vue,
  'vue-i18n': { useI18n: () => ({ t: (key) => key }) },
  '../../../functions/shared/core/money.js': money,
}

/**
 * Compiles the `<script setup>` of the real component and runs its setup with injected modules, so
 * the test exercises the shipped commit/cancel logic without a DOM or a Vue build plugin.
 */
function setupEditor(props) {
  const path = new URL('../../src/components/financial/InlineValueEdit.vue', import.meta.url)
  const { descriptor } = parse(readFileSync(path, 'utf8'))
  const { content } = compileScript(descriptor, { id: 'inline-value-edit' })
  const body = content
    .replace(/import\s*\{([^}]*)\}\s*from\s*'([^']+)'/g, (_, names, from) => {
      if (!(from in dependencies)) throw new Error(`Unmocked import ${from}`)
      return `const {${names}} = __deps[${JSON.stringify(from)}]`
    })
    .replace(/export default/, 'return')
  const component = new Function('__deps', body)(dependencies)
  const emitted = []
  const bindings = component.setup(
    { disabled: false, parse: money.normalizeNonNegativeMoneyOrNull, ...props },
    { emit: (...args) => emitted.push(args), expose: () => {} },
  )
  return { bindings, emitted }
}

function commitWith(value, raw) {
  const { bindings, emitted } = setupEditor({ value })
  bindings.start()
  bindings.draft.value = raw
  bindings.commit()
  return { bindings, emitted }
}

describe('InlineValueEdit', () => {
  it('has no focus-driven handler: the draft survives blur and other editors', () => {
    const first = setupEditor({ value: 10 })
    const second = setupEditor({ value: 20 })
    first.bindings.start()
    first.bindings.draft.value = '15'
    second.bindings.start()
    second.bindings.draft.value = '25'
    expect(first.bindings.onFocusOut).toBeUndefined()
    expect(first.bindings.editing.value).toBe(true)
    expect(first.bindings.draft.value).toBe('15')
    expect(first.emitted).toEqual([])
    first.bindings.commit()
    expect(first.emitted).toEqual([['save', 15]])
    expect(second.bindings.draft.value).toBe('25')
    expect(second.bindings.editing.value).toBe(true)
  })

  it('re-opening a cancelled editor restores the stored value', () => {
    const { bindings } = setupEditor({ value: 10 })
    bindings.start()
    bindings.draft.value = '99'
    bindings.cancel()
    bindings.start()
    expect(bindings.draft.value).toBe('10')
  })

  it('opens with the stored value as draft', () => {
    const { bindings } = setupEditor({ value: 12.5 })
    bindings.start()
    expect(bindings.editing.value).toBe(true)
    expect(bindings.draft.value).toBe('12.5')
  })

  it('does not emit a save when the value has not changed', () => {
    expect(commitWith(0, '0').emitted).toEqual([])
    expect(commitWith(0, '0.00').emitted).toEqual([])
  })

  it('emits the normalized value when it changes and closes the editor', () => {
    const { bindings, emitted } = commitWith(1000, '1250.555')
    expect(emitted).toEqual([['save', 1250.56]])
    expect(bindings.editing.value).toBe(false)
  })

  it('keeps the editor open and emits nothing for an invalid value', () => {
    const { bindings, emitted } = commitWith(10, '-5')
    expect(emitted).toEqual([])
    expect(bindings.editing.value).toBe(true)
    expect(bindings.invalid.value).toBe(true)
  })

  it('discards the draft on cancel', () => {
    const { bindings, emitted } = setupEditor({ value: 10 })
    bindings.start()
    bindings.draft.value = '99'
    bindings.cancel()
    expect(emitted).toEqual([])
    expect(bindings.editing.value).toBe(false)
  })

  it('does not open while disabled', () => {
    const { bindings } = setupEditor({ value: 10, disabled: true })
    bindings.start()
    expect(bindings.editing.value).toBe(false)
  })

  it('supports a custom parser such as a bounded percentage', () => {
    const parse = (raw) => {
      const n = Number(raw)
      return raw !== '' && Number.isFinite(n) && n >= 0 && n <= 100 ? n : null
    }
    const { bindings, emitted } = setupEditor({ value: 5, parse })
    bindings.start()
    bindings.draft.value = '140'
    bindings.commit()
    expect(emitted).toEqual([])
    bindings.draft.value = '40'
    bindings.commit()
    expect(emitted).toEqual([['save', 40]])
  })
})
