import { useId, useState, useRef } from "react";
export function AdminNav() {
  const [open, Open] = useState(false),
    id = useId(),
    toggle = useRef<HTMLButtonElement>(null);
  return (
    <nav
      className="admin-nav"
      aria-label="Administration"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          Open(false);
          toggle.current?.focus();
        }
      }}
    >
      <button
        ref={toggle}
        className="admin-menu-button"
        aria-label="Menu administration"
        aria-controls={id}
        aria-expanded={open}
        onClick={() => Open(!open)}
      >
        ☰ Menu
      </button>
      <div id={id} className={"admin-nav-links" + (open ? " is-open" : "")}>
        <a
          aria-current={location.pathname === "/admin" ? "page" : undefined}
          href="/admin"
        >
          Mes ateliers
        </a>
        <a
          aria-current={
            location.pathname === "/admin/archives" ? "page" : undefined
          }
          href="/admin/archives"
        >
          Archives
        </a>
        <a href="/admin/settings" aria-current={location.pathname === "/admin/settings" ? "page" : undefined}>
          Paramétrage
        </a>
      </div>
    </nav>
  );
}
