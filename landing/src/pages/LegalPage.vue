<template>
  <div class="landing">
    <header class="site-header">
      <div class="wrap header-inner">
        <router-link class="brand" to="/">
          <WorthwardMark />
          <span>{{ BRAND.wordmark }}<span class="green-dot">.</span></span>
        </router-link>
        <nav class="desktop-nav">
          <router-link to="/">Home</router-link>
          <router-link to="/privacy/">Privacy</router-link>
          <router-link to="/terms/">Terms</router-link>
          <a href="/privacy/#delete-account">Delete account</a>
        </nav>
        <a class="pill pill-primary" :href="appUrl">Open Worthward</a>
      </div>
    </header>

    <main class="wrap legal-page">
      <div class="eyebrow dark">WORTHWARD LEGAL</div>
      <h1>{{ page.title }}</h1>
      <p class="legal-updated">Last updated: 18 December 2026</p>
      <div v-if="page.summary" class="legal-summary">
        <strong>In short.</strong> {{ page.summary }}
      </div>
      <section v-for="section in page.sections" :key="section.title">
        <h2 :id="section.id">{{ section.title }}</h2>
        <div v-if="section.important" class="legal-important">{{ section.important }}</div>
        <p v-for="paragraph in section.paragraphs" :key="paragraph">{{ paragraph }}</p>
        <ul v-if="section.bullets">
          <li v-for="item in section.bullets" :key="item">{{ item }}</li>
        </ul>
        <p v-if="section.deletionEmail">
          If you cannot access the app, request deletion by emailing
          <a :href="`mailto:${section.deletionEmail}?subject=Delete%20my%20Worthward%20account`">
            {{ section.deletionEmail }}</a
          >
          from the email address associated with your account. Use the subject “Delete my Worthward
          account”.
        </p>
      </section>
      <a v-if="page.action" class="pill pill-primary legal-action" :href="page.action.href">
        {{ page.action.label }}
      </a>
    </main>

    <footer class="footer">
      <div class="wrap footer-inner">
        <router-link class="brand" to="/"
          ><WorthwardMark /><span>{{ BRAND.wordmark }}.</span></router-link
        >
        <router-link to="/privacy/">Privacy</router-link>
        <router-link to="/terms/">Terms</router-link>
        <a href="/privacy/#delete-account">Delete account</a>
      </div>
    </footer>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { useHead } from '@unhead/vue'
import WorthwardMark from '../components/WorthwardMark.vue'
import { BRAND } from '../config/brand.js'

const props = defineProps({ pageType: { type: String, required: true } })
const appUrl = BRAND.currentAppUrl
const socialImageUrl = `${BRAND.websiteUrl}/images/app/worthward-feature-final-v2.png`
const pages = {
  privacy: {
    title: 'Privacy policy',
    metaTitle: 'Privacy Policy | Worthward',
    metaDescription:
      'Learn how Worthward processes account, financial and workspace data and how to exercise your privacy choices.',
    canonicalPath: '/privacy/',
    sections: [
      {
        title: 'Who operates Worthward',
        paragraphs: [
          'Worthward is operated by Offbeat Studio, the developer name shown for Worthward on Google Play. In this policy, “Worthward”, “we”, “us” and “our” refer to Offbeat Studio when operating the Worthward app, web app and supporting services.',
        ],
      },
      {
        title: 'Data Worthward processes',
        paragraphs: [
          'Worthward stores the account information needed to sign you in, the financial information you choose to enter, workspace membership, planning preferences, and subscription status.',
          'If you connect a public Google Sheets portfolio, Worthward reads the sheet URL and the investment data required for that feature. Do not connect a sheet that contains information you do not want processed.',
        ],
      },
      {
        title: 'Why it is used',
        paragraphs: [
          'This data is used to provide financial workspaces, calculations, projections, collaboration, account security, and Pro access. Worthward does not sell your personal or financial data.',
        ],
      },
      {
        title: 'Services and retention',
        paragraphs: [
          'Worthward uses Firebase services for authentication, application storage, hosting, and server functions. Google Play processes Android subscription purchases under Google’s own terms.',
          'Data is retained while your account is active and is removed when account deletion completes, except where a limited record must be retained for security, fraud prevention, or a legal obligation.',
        ],
      },
      {
        title: 'Your choices',
        paragraphs: [
          'You can review and change your financial data in the app. To exercise another privacy right, use the contact details below. We may take proportionate steps to verify that the request comes from the account holder.',
        ],
      },
      {
        id: 'delete-account',
        title: 'Delete your account and data',
        paragraphs: [
          'You can permanently delete your Worthward account from the app by opening Account and privacy → Delete my account and confirming the deletion.',
          'Deletion removes your Worthward account and associated personal and financial data, including private account records, personal workspaces, membership in other workspaces, and Worthward subscription records. The action cannot be undone.',
          'Limited information may remain temporarily in secure backups or where retention is required by law.',
          'Deleting Worthward does not cancel an active Google Play subscription; cancel it separately through Google Play.',
        ],
        deletionEmail: 'offbeatstudioapps@gmail.com',
      },
      {
        title: 'Contact',
        paragraphs: [
          'Questions and privacy requests can be sent to Offbeat Studio at offbeatstudioapps@gmail.com.',
        ],
      },
    ],
  },
  terms: {
    title: 'Terms of use',
    metaTitle: 'Terms of Use | Worthward',
    metaDescription:
      'Read the terms that govern the Worthward app, website, financial planning features, trials and Pro subscriptions.',
    canonicalPath: '/terms/',
    summary:
      'Worthward helps you organise financial information and explore possible scenarios. It does not provide financial, investment, tax, legal or accounting advice. Its calculations are estimates based on your data and simplified assumptions, not promises or guarantees. You remain responsible for checking important figures and for every financial decision you make.',
    sections: [
      {
        title: '1. Who we are and when these Terms apply',
        paragraphs: [
          'Worthward is operated by Offbeat Studio, the developer name shown for Worthward on Google Play (“Worthward”, “we”, “us” or “our”). You can contact us at offbeatstudioapps@gmail.com.',
          'These Terms govern your use of the Worthward Android app, web app, website and related services (together, the “Service”). By creating an account or otherwise expressly accepting these Terms, you enter into a contract with us. If you do not agree, do not create an account or use the Service.',
          'Our Privacy Policy explains how we process personal data. It is separate from these Terms.',
        ],
      },
      {
        title: '2. Eligibility and your account',
        paragraphs: [
          'You must be at least 16 years old and legally able to enter into a contract to create a Worthward account. The Service is intended for personal and household financial planning, not for professional use on behalf of clients.',
          'You must provide accurate account information, keep your login credentials secure and promptly tell us if you suspect unauthorised access. You are responsible for activity performed through your account unless it results from a security failure for which we are legally responsible.',
        ],
      },
      {
        title: '3. What Worthward provides',
        paragraphs: [
          'Worthward lets you enter, organise and review information such as assets, liabilities, income, expenses, investments, financial history, goals and planning assumptions. Depending on your plan and the features currently available, the Service may also provide shared workspaces, financial projections, scenario tools, Monte Carlo simulations, milestones, contextual educational content, Google Sheets portfolio synchronisation and automated model updates.',
          'Some features may be labelled Free or Pro. Feature descriptions, limits and prices shown in the app or at purchase form part of the Service offered to you.',
        ],
      },
      {
        title: '4. Important financial disclaimer',
        important:
          'Worthward is an information and planning tool only. Nothing in the Service is financial, investment, tax, legal, accounting, credit or other professional advice. Worthward does not recommend any financial product, security, transaction or strategy, and does not act as your adviser, broker, fiduciary, accountant or tax professional.',
        paragraphs: [
          'You are solely responsible for deciding whether and how to act on information shown by Worthward. Before making an important financial decision, check relevant figures against original statements and consider obtaining advice from an appropriately qualified independent professional.',
        ],
        bullets: [
          'Projections, scenarios, milestones, charts and Monte Carlo results are illustrative estimates based on the information and assumptions used. They are not forecasts, promises or guarantees of future performance.',
          'Monte Carlo probabilities describe outcomes within the selected mathematical model. They do not measure whether a plan is suitable for you or guarantee that you will achieve a goal.',
          'Investment returns, inflation, interest rates, exchange rates, property values, income, expenses and personal circumstances can change materially. Past performance and modelled performance do not predict future results.',
          'Models necessarily simplify reality. Unless a screen expressly says otherwise, outputs may not include taxes, fees, penalties, spreads, transaction costs, product restrictions or every legal and personal circumstance relevant to you.',
          'Worthward does not monitor markets or your financial accounts and does not guarantee that any imported, cached or displayed value is current.',
        ],
      },
      {
        title: '5. Your information and responsibility for inputs',
        paragraphs: [
          'Calculations depend on the completeness, accuracy, dates, ownership percentages, categories and assumptions you provide or link. Incorrect, incomplete, duplicated, outdated or differently denominated information will produce unreliable results. Changing a workspace currency changes the unit and display format; it does not convert existing amounts unless the Service expressly says otherwise.',
          'You are responsible for reviewing your inputs and outputs, keeping your information up to date and maintaining any records you need outside Worthward. The Service is not a substitute for bank, lender, broker, tax or accounting records.',
          'You retain ownership of the information you enter. You give us a limited right to host, process, reproduce and transmit that information only as needed to operate, secure, support and improve the Service and as otherwise described in the Privacy Policy.',
        ],
      },
      {
        title: '6. Shared workspaces',
        paragraphs: [
          'A shared workspace contains information visible to its authorised members according to their access rights. Only add another person or their financial information if you have permission to do so. Do not place unnecessary sensitive personal information in notes.',
          'The workspace owner controls membership and is responsible for inviting the correct people. Members can affect shared records, calculations and results. If the owner deletes a shared workspace or the owner account, the workspace and its data may be permanently deleted for every member. A member who leaves or is removed may lose access while shared records are retained and reassigned as needed to preserve the workspace’s financial consistency.',
        ],
      },
      {
        title: '7. Linked sheets and third-party services',
        paragraphs: [
          'If you link a Google Sheet, you authorise Worthward to retrieve the supported information available through the link you provide. You are responsible for the sheet’s content and sharing settings. Anyone who obtains a publicly accessible link may be able to access that sheet, so do not include unnecessary personal information in it.',
          'The Service relies on third-party services including Google Firebase, Google Cloud, Google Identity, Google Play and, when you choose to use it, Google Sheets. Their availability and operation are partly outside our control and their own terms and privacy policies may apply. We are not responsible for third-party services, except to the extent that applicable law makes us responsible for how we select, integrate or use them.',
        ],
      },
      {
        title: '8. Free access, trials and Worthward Pro',
        paragraphs: [
          'Free features and limits are described in the Service and may differ from Pro features. You may continue to edit or delete existing information where the Service permits, even if a Free limit prevents you from adding more items.',
          'Where offered, an eligible account may activate one promotional Pro trial for the period shown before activation. A trial activated without a purchase ends without a charge and does not automatically become a paid subscription.',
          'Worthward Pro subscriptions are purchased and billed through Google Play. The price, billing period, renewal terms and any taxes are shown in Google Play before you confirm the purchase. You can manage or cancel a subscription through Google Play. Uninstalling Worthward or deleting your Worthward account does not itself cancel a Google Play subscription.',
          'Refunds are handled in accordance with Google Play’s rules and your mandatory consumer rights. Nothing in these Terms limits any cancellation, withdrawal, conformity, refund or other right that applicable law gives you.',
          'When a trial or paid entitlement ends, Worthward does not delete your Pro data solely for that reason. Pro pages, advanced calculations, automatic synchronisations and model-driven updates may be suspended; the latest effective values may remain frozen. Basic manual features remain available subject to the current Free limits.',
        ],
      },
      {
        title: '9. Acceptable use',
        paragraphs: ['You must not:'],
        bullets: [
          'use the Service unlawfully, fraudulently or to infringe another person’s rights;',
          'access another account or workspace without permission, or misrepresent your identity or authority;',
          'upload malware or content designed to disrupt, damage or gain unauthorised access to the Service;',
          'circumvent access, subscription, security or usage controls;',
          'reverse engineer, scrape or automatically extract the Service except where applicable law expressly permits it; or',
          'use Worthward to provide regulated advice or professional financial services to other people.',
        ],
      },
      {
        title: '10. Our intellectual property and your licence',
        paragraphs: [
          'Worthward and its software, design, text, graphics, calculations, branding and other original content are owned by us or our licensors and are protected by applicable intellectual-property laws. Subject to these Terms, we grant you a limited, personal, non-exclusive, non-transferable and revocable licence to use the Service for its intended purpose.',
          'This licence does not transfer ownership and does not permit commercial resale, sublicensing or creation of a competing service from protected parts of Worthward. Rights granted by mandatory law and applicable open-source licences remain unaffected.',
        ],
      },
      {
        title: '11. Availability, maintenance and changes to the Service',
        paragraphs: [
          'We aim to keep Worthward available and reliable, but no online service is uninterrupted or error-free. Maintenance, security incidents, network failures, third-party outages or events outside reasonable control may temporarily affect access or synchronisation.',
          'We may correct errors, improve security and change or discontinue features. If a change materially reduces a paid Service during your current billing period, we will provide any notice, remedy or refund required by applicable law.',
        ],
      },
      {
        title: '12. Suspension, termination and account deletion',
        paragraphs: [
          'You may stop using Worthward at any time and can delete your account from the app. Account deletion is permanent and has the consequences described in the Privacy Policy. Export or copy anything you want to keep before deletion.',
          'We may restrict or suspend access where reasonably necessary to investigate suspected fraud, protect accounts or the Service, comply with law, respond to a security risk or address a material breach of these Terms. Where reasonably possible, we will notify you and give you an opportunity to correct the issue.',
        ],
      },
      {
        title: '13. Service standard and disclaimers',
        paragraphs: [
          'We will provide the Service with the standard of care and conformity required by applicable law. Subject to those mandatory obligations, Worthward is provided on an “as is” and “as available” basis. We do not promise that the Service will meet every personal objective, that every calculation or imported value will be complete, current or error-free, or that every feature will always be available.',
          'No statement in these Terms excludes a legal guarantee or remedy that cannot lawfully be excluded.',
        ],
      },
      {
        title: '14. Limitation of liability',
        paragraphs: [
          'Nothing in these Terms excludes or limits liability where doing so would be unlawful, including liability for fraud or wilful misconduct, death or personal injury caused by negligence, or any mandatory consumer right relating to a non-conforming digital service.',
          'If you use Worthward for business or professional purposes contrary to section 2, we will not be liable for business losses such as lost profits, revenue, business opportunity or anticipated savings, except where applicable law provides otherwise.',
        ],
        bullets: [
          'inaccurate, incomplete, duplicated or outdated information or assumptions supplied by you;',
          'a financial decision made without independently checking material figures or obtaining professional advice where appropriate;',
          'access granted by you to a workspace or linked sheet, or your failure to keep credentials and devices reasonably secure;',
          'a third-party service failure outside our reasonable control; or',
          'use of Worthward contrary to these Terms or for a purpose it was not designed to perform.',
        ],
      },
      {
        title: '15. Privacy',
        paragraphs: [
          'Our Privacy Policy describes the personal information we process, why we process it, who receives it, how long it is retained and how you can exercise your rights. Acceptance of these Terms does not constitute consent to optional personal-data processing where the law requires a separate choice.',
        ],
      },
      {
        title: '16. Changes to these Terms',
        paragraphs: [
          'We may update these Terms to reflect legal, security, technical or Service changes. We will publish the revised Terms and update the effective date. If a change materially affects your rights or the Service you have agreed to receive, we will give reasonable advance notice where practicable and request renewed acceptance where required. Changes do not apply retroactively unless the law permits or requires it.',
        ],
      },
      {
        title: '17. Governing law and disputes',
        paragraphs: [
          'These Terms are governed by Spanish law. If you are a consumer, this choice does not deprive you of mandatory protections available under the law of the country where you habitually live. Courts and dispute-resolution bodies will have jurisdiction as determined by applicable consumer law.',
          'Please contact us first at offbeatstudioapps@gmail.com so that we can try to resolve a concern. This does not limit your right to contact a consumer authority or bring a legal claim.',
        ],
      },
      {
        title: '18. General provisions',
        paragraphs: [
          'If a court or competent authority finds part of these Terms unlawful or unenforceable, that part will be treated as removed only to the extent necessary and the remaining Terms will continue to apply. A delay in enforcing a right is not a waiver of that right.',
          'You may not transfer your account or rights under these Terms to another person. We may transfer the agreement as part of a legitimate reorganisation, merger or transfer of the Service only where this does not reduce your rights; we will provide any notice or choice required by law.',
        ],
      },
      {
        title: '19. Contact',
        paragraphs: [
          'Questions about these Terms can be sent to Offbeat Studio at offbeatstudioapps@gmail.com.',
        ],
      },
    ],
  },
}
const page = computed(() => pages[props.pageType] || pages.privacy)

useHead({
  title: computed(() => page.value.metaTitle),
  link: [
    {
      rel: 'canonical',
      href: computed(() => `${BRAND.websiteUrl}${page.value.canonicalPath}`),
    },
  ],
  meta: [
    { name: 'description', content: computed(() => page.value.metaDescription) },
    { property: 'og:type', content: 'website' },
    { property: 'og:site_name', content: BRAND.name },
    { property: 'og:title', content: computed(() => page.value.metaTitle) },
    { property: 'og:description', content: computed(() => page.value.metaDescription) },
    {
      property: 'og:url',
      content: computed(() => `${BRAND.websiteUrl}${page.value.canonicalPath}`),
    },
    { property: 'og:image', content: socialImageUrl },
    { property: 'og:image:width', content: '1024' },
    { property: 'og:image:height', content: '500' },
    {
      property: 'og:image:alt',
      content: 'Worthward financial planning dashboards on desktop and mobile',
    },
    { name: 'twitter:card', content: 'summary_large_image' },
    { name: 'twitter:title', content: computed(() => page.value.metaTitle) },
    { name: 'twitter:description', content: computed(() => page.value.metaDescription) },
    { name: 'twitter:image', content: socialImageUrl },
    {
      name: 'twitter:image:alt',
      content: 'Worthward financial planning dashboards on desktop and mobile',
    },
  ],
})
</script>

<style scoped>
.legal-page {
  max-width: 860px;
  padding-top: 80px;
  padding-bottom: 100px;
}
.legal-page h1 {
  font-size: clamp(2.4rem, 5vw, 4rem);
  line-height: 1.1;
  margin: 20px 0 8px;
  color: #063d30;
}
.legal-updated {
  color: #687a71;
  margin-bottom: 48px;
}
.legal-summary,
.legal-important {
  margin: 28px 0;
  padding: 20px 22px;
  border: 1px solid var(--line);
  border-radius: 14px;
  color: var(--copy);
  line-height: 1.7;
  background: var(--soft);
}
.legal-important {
  background: #f8f0e1;
}
.legal-page section {
  margin-top: 34px;
}
.legal-page h2 {
  color: #063d30;
  font-size: 1.45rem;
}
.legal-page p {
  color: #52645c;
  line-height: 1.75;
}
.legal-page li {
  color: #52645c;
  line-height: 1.7;
  margin-bottom: 8px;
}
.legal-action {
  margin-top: 36px;
}
</style>
