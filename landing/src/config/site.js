/** Static site identity: no build-time env access, so Node scripts (sitemap, llms.txt) can import it. */
export const SITE = Object.freeze({
  name: 'Worthward',
  wordmark: 'worthward',
  websiteUrl: 'https://worthwardapp.com',
  tagline: 'Worthward is a personal financial planning platform.',
  learnName: 'Worthward Learn',
  learnDescription:
    'Worthward Learn is an interactive financial education platform: free, ad-free and without sign-up, combining clear guides with simulators.',
})
