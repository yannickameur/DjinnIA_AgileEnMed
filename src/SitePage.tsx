import type { ReactNode } from "react";

declare const __BUILD_COMMIT__: string;
declare const __BUILD_RELEASE__: string;

export function SitePage({ action, children }: { action?: ReactNode; children: ReactNode }) {
  return (
    <>
      <header className="site-header">
        <a className="brand" href="/" aria-label="DjinnIA, accueil">
          ✦ Djinn<span>IA</span>
        </a>
        <span className="site-event">AGILE EN MED · CASABLANCA · 12.12.2026</span>
        {action && <nav aria-label="Navigation principale">{action}</nav>}
      </header>
      <main>
        {children}
        <footer>
          DjinnIA {__BUILD_RELEASE__} · {__BUILD_COMMIT__
            ? "commit " + __BUILD_COMMIT__.slice(0, 7)
            : "commit inconnu"}
        </footer>
      </main>
    </>
  );
}
