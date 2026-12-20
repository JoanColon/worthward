# Worthward landing — static SSG

Vue 3 + Quasar components + Vite + vite-ssg. JavaScript only.

## Commands

```bash
npm install
npm run dev
npm run build
npm run preview
```

`npm run build` prerenders every route listed in `src/router/index.js` into `dist/`, including `/`, `/how-to/`, `/learn/`, `/learn/inflation/`, the mortgage and investing articles, `/pricing/` and `/how-to/getting-started/`.

Add new guide pages to the route table; keep content static and accessible at build time. `ContentPage.vue` currently provides starter text, not finished tutorials. Update titles/descriptions per page.

Configure `VITE_APP_URL` (see `.env.example`) for links to the separate application. **Do not put secrets in VITE_ variables.**

Production CTA links use `https://app.worthwardapp.com`, connected to the `app` Hosting target.
Firebase Authentication and Google OAuth must continue to accept this origin.

## Worthward Learn

`/learn/` is the index and each article lives at `/learn/<slug>/` (no category in the URL). Models
come from `../functions/shared/`; never reimplement a financial formula here.

To publish an article:

1. Add it to `src/learn/articles.js` (`description` is the meta description; `intro` is the opening
   hook, one string per paragraph; `about`, `simulator` and `sources` feed the visible simulator
   summary, the Sources section and the JSON-LD; add `published`/`updated` only with real dates). Its category appears in the index automatically.
2. Create `src/pages/learn/<Name>Article.vue` using `components/learn/ArticleLayout.vue`, which owns
   header, footer, breadcrumb, table of contents, canonical, Open Graph and structured data.
3. Register the route in `src/router/index.js`. `sitemap.xml` and `llms.txt` are generated into `dist/`
   from the registry at build time; do not add them by hand.
4. Keep input limits and formatting in a pure module under `src/learn/`, tested from `../test/learn/`.
5. Build the simulator from `components/learn/sim/` and `learn/useSimulatorFields.js`; chart and
   format helpers live in `learn/simulator.js`. Articles of one category link to each other.

Editorial voice: clear, not simplistic; rigorous, not academic; practical, not prescriptive. Open
with a concrete situation, aim for 450–700 words, and give each simulator two or three "Try this"
ideas (`tries`) that use its existing controls. Quote results from the engine where possible.

Root `npm run lint:check` and `npm run build` do not cover this folder: run `npm run build` here.

## Firebase Hosting

Use a second Hosting site/target in the existing Firebase project. Hosting `public` must be `landing/dist` when this directory is checked out as `landing/` in the main repo. Preserve existing functions and Firestore configuration. Deploy only the landing target with `firebase deploy --only hosting:landing`.

The site is fully static: no Firebase SDK or server is needed. The prerendered pages contain real HTML for SEO. Route fallback to `/index.html` can be configured for unknown client-side paths, but the known static routes are emitted as HTML files.

SEO, AI-search visibility and the manual steps for the owner: `docs/operations/LEARN_SEO.md`.
