import { defineBoot } from '#q-app'
import { recordAppSession } from '@/services/in-app-review'

export default defineBoot(() => {
  recordAppSession()
})
