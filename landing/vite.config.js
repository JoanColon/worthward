import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { quasar } from '@quasar/vite-plugin'
import { writeFileSync } from 'node:fs'
import { buildLlmsTxt, buildSitemap } from './src/seo/siteFiles.js'

export default defineConfig(({ isSsrBuild }) => ({
  plugins: [
    vue(),
    quasar({
      sassVariables: false,
      runMode: isSsrBuild ? 'ssr-server' : 'web-client',
    }),
  ],
  build: { outDir: 'dist' },
  // The dev server may read the shared financial engine, and nothing else outside the landing.
  server: { fs: { allow: ['.', '../functions/shared'] } },
  ssr: { noExternal: ['quasar'] },
  ssgOptions: {
    script: 'async',
    formatting: 'minify',
    // sitemap.xml and llms.txt come from the article registry; there is no hand-written copy.
    onFinished() {
      writeFileSync('dist/sitemap.xml', buildSitemap())
      writeFileSync('dist/llms.txt', buildLlmsTxt())
    },
  },
}))
