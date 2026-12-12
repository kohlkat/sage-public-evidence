import AnalyticsControls from "./analytics-controls";
import { RegisterPage, Section, pageMeta, styles } from "../study-register";
const title = "Privacy and access";
const lead = "Manage analytics for this browser and see how the site handles your pilot worksheet and contact details.";
export const metadata = pageMeta(title, lead, "/privacy/");
export default function PrivacyPage() {
  return <RegisterPage title={title} lead={lead} path="/privacy/" schema="WebPage">
    <Section title="Optional analytics"><p>When configured, Google Analytics loads after you choose Allow analytics. It may process page views, referrers, browser and device details, and approximate location. Advertising and ad-personalization signals are disabled.</p><AnalyticsControls /></Section>
    <Section title="Worksheets and email"><p>The pilot worksheet keeps entries in this browser tab. Download saves a local JSON file. Clear the form or leave the page to discard your entries.</p><p>The contact link opens your email app. The sender’s and recipient’s providers handle the message you choose to send. The project uses it to reply to you.</p></Section>
    <Section title="Hosting"><p>Vercel serves the site and may process request and security data. SAGE does not sell personal information.</p><div className={styles.links}><a href="https://vercel.com/legal/privacy-policy">Vercel privacy policy ↗</a></div></Section>
    <Section title="Automated access" id="automated-access"><p>Search engines, archives, and AI systems may index public pages. Preserve each record’s evidence class and units when citing it. Simulation results describe modeled behavior.</p><div className={styles.links}><a href="/robots.txt">Crawler settings ↗</a><a href="/llms.txt">Machine-readable index ↗</a></div></Section>
  </RegisterPage>;
}
