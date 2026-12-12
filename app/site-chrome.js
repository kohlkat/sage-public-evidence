"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import styles from "./site-chrome.module.css";

const navigation = [
  ["Evidence", "/evidence/"],
  ["Results", "/simulation/"],
  ["Research", "/research/"],
  ["Downloads", "/evidence/#downloads"],
  ["Pilot", "/pilot/"],
];

export function SageMark() {
  return <svg aria-hidden="true" className={styles.mark} viewBox="0 0 42 42" fill="none">
    <path d="M8 12.5 21 5l13 7.5v17L21 37 8 29.5v-17Z" />
    <path d="m13 15.5 8-4.5 8 4.5-8 4.6-8-4.6Zm0 6 8 4.5 8-4.5M21 20.1V32" />
  </svg>;
}

export function ArrowIcon() {
  return <svg aria-hidden="true" viewBox="0 0 18 18" fill="none">
    <path d="M3 9h11M10 5l4 4-4 4" />
  </svg>;
}

function Brand() {
  return <a className={styles.brand} href="/" aria-label="SAGE Suite home">
    <SageMark /><span>SAGE <small>Suite</small></span>
  </a>;
}

function subscribeToFragment(update) {
  window.addEventListener("hashchange", update);
  return () => window.removeEventListener("hashchange", update);
}

export function SiteHeader() {
  const path = usePathname();
  const fragment = useSyncExternalStore(subscribeToFragment, () => window.location.hash, () => "");
  const menu = useRef(null);
  const links = navigation.map(([label, href]) => {
    const current = path?.replace(/\/?$/, "/") === "/evidence/" && fragment === "#downloads"
      ? label === "Downloads" : href === path?.replace(/\/?$/, "/");
    return <a key={href} href={href} aria-current={current ? "page" : undefined} onClick={() => { if (menu.current) menu.current.open = false; }}>{label}</a>;
  });
  useEffect(() => {
    function dismiss(event) {
      if (menu.current?.open && !menu.current.contains(event.target)) menu.current.open = false;
    }
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, []);
  return <header className={styles.header} data-secondary={path !== "/" ? true : undefined}>
    <a className={styles.skip} href="#main-content" onClick={event => {
      const main = document.querySelector("main");
      if (main) {
        event.preventDefault();
        main.tabIndex = -1;
        main.focus({ preventScroll: true });
        main.scrollIntoView({ block: "start", behavior: "instant" });
      }
    }}>Skip to content</a>
    <Brand />
    <nav className={styles.nav} aria-label="Main navigation">{links}</nav>
    <details className={styles.menu} ref={menu} onKeyDown={event => {
      if (event.key === "Escape" && menu.current?.open) {
        menu.current.open = false;
        menu.current.querySelector("summary")?.focus();
      }
    }}>
      <summary>Menu</summary>
      <nav aria-label="Mobile navigation">{links}</nav>
    </details>
  </header>;
}

export function SiteFooter() {
  return <footer className={styles.footer}>
    <div className={styles.identity}><Brand />
      <p>Software-Aware G-code Extension.<br />Physical machine authority is closed today.</p>
    </div>
    <div className={styles.footerLinks}>
      <a href="/distributed/">Distributed studies</a>
      <a href="/#adaptation" data-home-study>Cutter &amp; feed study</a>
      <a href="/privacy/">Privacy &amp; access</a>
    </div>
    <details className={styles.credits}>
      <summary>Asset credits &amp; licenses</summary>
      <div>
        <a href="https://github.com/ros-industrial/abb/tree/eefdf01c956a6f2129aacb88d598201feff3cf19/abb_irb7600_support">ABB IRB 7600 meshes · ROS-Industrial</a>
        <a href="/licenses/instrument-serif-ofl.txt" rel="license">Instrument Serif · SIL Open Font License</a>
        <a href="/licenses/abb-ros-industrial-apache-2.0.txt" rel="license">Apache-2.0 license</a>
        <a href="https://www.mcmaster.com/products/conveyor-bearings/">Component catalog reference · McMaster-Carr</a>
        <a href="https://polyhaven.com/license">Warehouse assets · Poly Haven CC0</a>
        <a href="https://commons.wikimedia.org/wiki/File:360-degree_Panorama_of_Machine_Shop_at_NOIRLab_(360Pano_Machine_room_2-CC).jpg">Shop panorama · NOIRLab/NSF/AURA/T. Slovinský</a>
        <a href="https://creativecommons.org/licenses/by/4.0/" rel="license">CC BY 4.0</a>
      </div>
    </details>
  </footer>;
}
