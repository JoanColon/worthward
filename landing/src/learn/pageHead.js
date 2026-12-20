import { useHead } from '@unhead/vue'
import { BRAND } from '../config/brand.js'
import { SOCIAL_IMAGE } from '../seo/structuredData.js'

const IMAGE_ALT = 'Worthward financial planning dashboards on desktop and mobile'

/** Shared metadata for Learn pages: canonical, Open Graph, Twitter and JSON-LD. */
export function usePageHead({
  title,
  description,
  url,
  type = 'website',
  graph,
  published,
  updated,
}) {
  useHead({
    title,
    link: [{ rel: 'canonical', href: url }],
    meta: [
      { name: 'description', content: description },
      { name: 'robots', content: 'index, follow, max-image-preview:large, max-snippet:-1' },
      { property: 'og:type', content: type },
      { property: 'og:locale', content: 'en' },
      { property: 'og:site_name', content: BRAND.learnName },
      { property: 'og:title', content: title },
      { property: 'og:description', content: description },
      { property: 'og:url', content: url },
      { property: 'og:image', content: SOCIAL_IMAGE },
      { property: 'og:image:alt', content: IMAGE_ALT },
      ...(published ? [{ property: 'article:published_time', content: published }] : []),
      ...(updated || published
        ? [{ property: 'article:modified_time', content: updated || published }]
        : []),
      { name: 'twitter:card', content: 'summary_large_image' },
      { name: 'twitter:title', content: title },
      { name: 'twitter:description', content: description },
      { name: 'twitter:image', content: SOCIAL_IMAGE },
      { name: 'twitter:image:alt', content: IMAGE_ALT },
    ],
    script: graph
      ? [
          {
            type: 'application/ld+json',
            innerHTML: JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }),
          },
        ]
      : [],
  })
}
