import { computed } from 'vue'
import { useQuasar } from 'quasar'

/** Same limit as `$content-compact-max` in `src/css/foundation/_breakpoints.scss`. */
const CONTENT_COMPACT_MAX = 760

/** Whether the page uses its compact layout, for content that changes place and not only style. */
export function useCompactLayout() {
  const $q = useQuasar()
  return computed(() => $q.screen.width <= CONTENT_COMPACT_MAX)
}
