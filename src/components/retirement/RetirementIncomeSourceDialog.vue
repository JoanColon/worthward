<template>
  <q-dialog :model-value="modelValue" @update:model-value="emit('update:modelValue', $event)">
    <AppFormDialog
      ref="dialog"
      width="34rem"
      :title="
        source ? t('retirement.sources.dialog.editTitle') : t('retirement.sources.dialog.addTitle')
      "
      :cancel-label="t('common.cancel')"
      @cancel="emit('update:modelValue', false)"
      @submit="save"
    >
      <div class="income-source-form">
        <q-input
          v-if="!fromModel"
          v-model="form.name"
          outlined
          dense
          maxlength="80"
          :label="t('retirement.sources.dialog.name')"
        />
        <q-select
          v-if="!fromModel"
          v-model="form.type"
          outlined
          dense
          emit-value
          map-options
          :options="typeOptions"
          :label="t('retirement.sources.dialog.type')"
        />
        <p v-else class="app-body">{{ form.name }}</p>
        <q-input
          v-model.number="form.amount"
          outlined
          dense
          type="number"
          min="0"
          step="1"
          :prefix="currencySymbol"
          :label="t('retirement.sources.dialog.amount')"
          :rules="[(value) => (value !== '' && value >= 0) || t('assets.form.valueInvalid')]"
        />
        <q-input
          v-model.number="form.growthPercent"
          outlined
          dense
          type="number"
          min="-50"
          max="50"
          step="0.1"
          suffix="%"
          :label="t('retirement.sources.dialog.growth')"
          :rules="[
            (value) =>
              (value !== '' && value >= -50 && value <= 50) || t('assets.form.valueInvalid'),
          ]"
        />
        <div class="income-source-form__years">
          <q-input
            v-model="form.startYear"
            outlined
            dense
            type="number"
            step="1"
            :label="t('retirement.sources.dialog.startYear')"
            :hint="t('retirement.sources.dialog.startHelp')"
          />
          <q-input
            v-model="form.endYear"
            outlined
            dense
            type="number"
            step="1"
            :label="t('retirement.sources.dialog.endYear')"
            :hint="t('retirement.sources.dialog.endHelp')"
          />
        </div>
      </div>
      <template #actions>
        <q-btn
          v-if="fromModel && source?.origin === 'model'"
          flat
          no-caps
          color="primary"
          icon="link"
          :label="t('retirement.sources.dialog.restore')"
          @click="restore"
        />
        <q-space />
        <q-btn flat no-caps :label="t('common.cancel')" @click="emit('update:modelValue', false)" />
        <q-btn
          unelevated
          no-caps
          color="primary"
          type="submit"
          :label="t('retirement.sources.dialog.save')"
        />
      </template>
    </AppFormDialog>
  </q-dialog>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import AppFormDialog from '@/components/ui/AppFormDialog.vue'
import { currencySymbol } from '@/utils/formatters'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  // A row of `plan.sources` to edit, or null to add a custom source.
  source: { type: Object, default: null },
})
const emit = defineEmits(['update:modelValue', 'save', 'restore'])
const { t } = useI18n()
const dialog = ref(null)

const fromModel = computed(() => props.source?.origin === 'model')
const typeOptions = ['pension', 'rental', 'dividends', 'other'].map((value) => ({
  value,
  label: t(`retirement.sources.types.${value}`),
}))
const blank = () => ({
  name: '',
  type: 'pension',
  amount: 0,
  growthPercent: 0,
  startYear: '',
  endYear: '',
})
const form = reactive(blank())

watch(
  () => [props.modelValue, props.source],
  ([open]) => {
    if (!open) return
    const source = props.source
    Object.assign(
      form,
      source
        ? {
            name: source.name,
            type: source.type,
            amount: source.amount,
            growthPercent: source.growthPercent,
            startYear: source.startYear ?? '',
            endYear: source.endYear ?? '',
          }
        : blank(),
    )
    dialog.value?.resetValidation()
  },
  { immediate: true },
)

const year = (value) => (value === '' || value == null ? null : Number(value))

async function save() {
  if (!(await dialog.value?.validate())) return
  const common = {
    amount: Number(form.amount),
    growthPercent: Number(form.growthPercent),
    startYear: year(form.startYear),
    endYear: year(form.endYear),
  }
  emit(
    'save',
    fromModel.value
      ? { id: props.source.id, origin: 'model', ...common }
      : {
          id: props.source?.id || `custom-${Date.now()}`,
          origin: 'custom',
          type: form.type,
          name: form.name.trim() || t(`retirement.sources.types.${form.type}`),
          ...common,
        },
  )
  emit('update:modelValue', false)
}

function restore() {
  emit('restore', props.source.id)
  emit('update:modelValue', false)
}
</script>

<style scoped lang="scss">
.income-source-form {
  display: grid;
  gap: var(--space-4);
}
.income-source-form__years {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-3);
}
</style>
