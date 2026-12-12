import { SiteHeader, SiteFooter } from "./site-chrome";
import { siteUrl } from "../lib/site";
import styles from "./study-register.module.css";

export { styles };
export const fmt = value => Number(value).toLocaleString("en-US");

export function pageMeta(title, description, path) {
  return { title, description, alternates: { canonical: path }, openGraph: { title, description, url: path, type: "article" } };
}

export function RegisterPage({ path, title, lead, children, schema = "CollectionPage", extra, action }) {
  const graph = { "@context": "https://schema.org", "@type": schema, name: title, description: lead, url: new URL(path, siteUrl).href, ...extra };
  return <div className={styles.page}><SiteHeader /><main id="main-content" className={styles.main}>
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(graph).replace(/</g, "\\u003c") }} />
    <header className={styles.intro} id="top"><h1>{title}</h1>{lead && <p>{lead}</p>}{action}</header>
    {children}
  </main><SiteFooter /></div>;
}

export function Section({ title, id, children, headingId }) {
  return <section id={id} className={styles.section}><h2 id={headingId}>{title}</h2><div className={styles.content}>{children}</div></section>;
}

export function Entries({ items }) {
  return <ul className={styles.entries}>{items.map(({ title, note, links, id }) => <li key={title} id={id}>
    <div><h3>{title}</h3>{note && <p>{note}</p>}</div>
    <div className={styles.links}>{links.map(([label, href, download]) => <a key={href} href={href} download={download || undefined}>{label}<span aria-hidden="true">{download ? "↓" : "↗"}</span></a>)}</div>
  </li>)}</ul>;
}
