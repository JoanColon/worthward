import { watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

/**
 * Opens an item's form when the page is reached through a link to it (`?edit=<id>`), once the
 * item is loaded. The parameter is cleared so reloading or going back does not reopen the form.
 */
export function useEditFromQuery({ items, open }) {
  const route = useRoute()
  const router = useRouter()
  watch(
    () => [route.query.edit, items.value],
    ([id, list]) => {
      if (!id) return
      const item = list.find((candidate) => candidate.id === id)
      if (!item) return
      open(item)
      const { edit, ...query } = route.query
      void edit
      router.replace({ query })
    },
    { immediate: true },
  )
}
