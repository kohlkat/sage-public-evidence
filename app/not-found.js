import { RegisterPage, styles } from "./study-register";
export default function NotFound() {
  return <RegisterPage path="/404/" title="Page not found" lead="This address does not match a public SAGE page." schema="WebPage" action={<a className={styles.action} href="/">Back to the machining film ↗</a>} />;
}
