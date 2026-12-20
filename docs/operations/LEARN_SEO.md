# Learn: SEO, AEO y GEO

Estado y procedimiento de visibilidad de la web pública (`landing/`), en especial Worthward Learn.
Las decisiones de producto están en `DECISIONS.md` (D-015, D-016).

## Qué hereda automáticamente un artículo nuevo

Todo sale de `landing/src/learn/articles.js` y `ArticleLayout.vue`:

- title, meta description, canonical, Open Graph, Twitter y `robots` (`max-image-preview`, snippets).
- JSON-LD central (`landing/src/seo/structuredData.js`): `Organization`, `WebSite`, `Article`
  (`isAccessibleForFree`, `inLanguage`, `about`, `citation`, `author` y `publisher` = Worthward),
  `WebApplication` (el simulador, dentro del artículo) y `BreadcrumbList`; `CollectionPage` + `ItemList`
  en `/learn/`.
- Breadcrumb, índice lateral, sección «Sources» (de `sources`), «Continue learning» y resumen visible
  del simulador (nombre, finalidad, variables y resultados).
- `sitemap.xml` y `llms.txt`, generados en `dist/` al compilar (`landing/src/seo/siteFiles.js`). No hay
  copia manual.

`published` y `updated` (YYYY-MM-DD) son opcionales y hoy no existen: ningún artículo está desplegado, así
que no hay una fecha real. Añádelos al publicar o al revisar de verdad un artículo; entonces aparecen
en JSON-LD, `article:*_time`, `lastmod` y en la byline. Nunca se rellenan por defecto.

## Rastreadores (`landing/public/robots.txt`)

La web pública está abierta a todos (`User-agent: *`). Se nombran explícitamente solo los de búsqueda o
de recuperación a petición del usuario: Googlebot, Bingbot, OAI-SearchBot, ChatGPT-User,
Claude-SearchBot, Claude-User, PerplexityBot y Perplexity-User. Los de entrenamiento (GPTBot,
ClaudeBot, Google-Extended) no se mencionan y siguen la regla general: la política de entrenamiento no
ha cambiado y es decisión del propietario.

Según la documentación de cada proveedor, bloquear un rastreador de entrenamiento no excluye de la
búsqueda del mismo proveedor, y los user agents de búsqueda y de usuario se gestionan por separado.
OpenAI indica que las reglas de robots.txt pueden no aplicarse a ChatGPT-User (peticiones iniciadas por
el usuario). Firebase Hosting no añade cabeceras `X-Robots-Tag` ni bloqueos para la landing.

## Acciones manuales del propietario

1. Compilar y desplegar: `cd landing && npm run build` y `firebase deploy --only hosting:landing`.
2. Google Search Console: propiedad de dominio (registro TXT), enviar `https://worthwardapp.com/sitemap.xml`
   y pedir indexación de `/learn/` y de cada artículo (Inspección de URLs).
3. Bing Webmaster Tools: importar el sitio desde Search Console o verificarlo, y enviar el mismo sitemap.
4. Comprobar en Firebase que `www.worthwardapp.com` redirige al dominio sin `www` (o está sin usar), para
   no tener dos hosts con el mismo contenido.
5. Opcional, IndexNow (Bing y otros, no Google): exige un fichero de clave público y una llamada al
   publicar. El despliegue es manual y la web aún tiene pocas URLs, por lo que no se ha automatizado.
6. Decidir si se añade información de contacto editorial propia: ahora `/learn/` remite a `/terms/`,
   donde está el operador y el correo ya publicados.
7. Fuentes: los artículos de inversión e hipoteca citan Investor.gov, CFPB y FCAC; si se desea una base más
   internacional (BCE, OCDE, bancos centrales), hay que elegir y comprobar enlaces concretos.

## Monitorización

- **Google Search Console:** informe «Páginas» (indexadas y motivos de exclusión), «Rendimiento»
  (impresiones, clics, consultas) por URL. Las funciones de IA de Google (AI Overviews, AI Mode) se
  incluyen en el tráfico de búsqueda total; no hay informe separado ni marcado especial, y es necesario
  estar indexado y poder mostrar fragmento.
- **Bing Webmaster Tools:** el informe «AI Performance» (vista previa pública desde febrero de 2026) muestra
  citas en Copilot y resúmenes de Bing, páginas citadas y consultas de fundamentación. No ofrece clics y no
  cubre otros asistentes. Verifica su disponibilidad actual en la cuenta.
- **ChatGPT, Perplexity, Claude:** no hay un informe equivalente. Se puede revisar manualmente con
  preguntas naturales (tabla de intenciones del prompt de SEO) y buscar tráfico de referencia desde esos
  dominios en el hosting o la analítica que se decida usar.
- No se ha añadido analítica ni cookies de seguimiento. Cualquier servicio nuevo requiere autorización.
- Registrar cada mes por artículo: indexada sí/no, impresiones, clics, consultas principales y citas
  observadas. No se infieren métricas que la plataforma no proporciona.

## `llms.txt`

Se publica en `/llms.txt` como mejora experimental de descubrimiento: no es un estándar reconocido por todos
los buscadores ni una garantía de visibilidad. Lista la descripción de Learn, los artículos con enlaces
canónicos y el enlace al enfoque editorial.

## Fuentes de la documentación consultada

- Google Search Central, «AI features and your website»: sin requisitos ni marcado especial para AI
  Overviews o AI Mode.
- OpenAI, «Overview of OpenAI Crawlers»: OAI-SearchBot (búsqueda), GPTBot (entrenamiento), ChatGPT-User.
- Anthropic, «What is Claude bot» (centro de ayuda): ClaudeBot, Claude-User y Claude-SearchBot, cada uno con
  su propia regla.
- Bing, «Introducing AI Performance in Bing Webmaster Tools» (febrero de 2026).
