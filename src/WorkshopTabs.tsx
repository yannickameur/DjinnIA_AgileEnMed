import { useEffect, useState, type ReactNode } from "react";

const tabs = [
  ["atelier", "Atelier"],
  ["preparer", "Préparer le jeu"],
  ["equipes", "Équipes"],
  ["grand-final", "Grand final"],
  ["consommation", "Consommation IA"],
] as const;
export type WorkshopTab = typeof tabs[number][0];

function readTab(): WorkshopTab {
  const requested = new URLSearchParams(location.search).get("onglet");
  return tabs.find(([id]) => id === requested)?.[0]
    ?? (location.hash === "#galerie" ? "equipes" : location.hash === "#grand-final" ? "grand-final" : "atelier");
}

export function useWorkshopTab(workshop?: string) {
  const [active, Active] = useState(readTab);
  useEffect(() => {
    if (!workshop) return;
    const sync = () => {
      const tab = readTab();
      if (location.hash === "#galerie" || location.hash === "#grand-final")
        history.replaceState(null, "", location.pathname + "?onglet=" + tab);
      Active(tab);
    };
    sync();
    addEventListener("popstate", sync);
    return () => removeEventListener("popstate", sync);
  }, [workshop]);
  return {
    active,
    select(tab: WorkshopTab) {
      if (tab === active) return;
      history.pushState(null, "", location.pathname + "?onglet=" + tab);
      Active(tab);
    },
  };
}

export function WorkshopTabs({ active, select, preparing, assembling }: {
  active: WorkshopTab;
  select: (tab: WorkshopTab) => void;
  preparing: boolean;
  assembling: boolean;
}) {
  return <div role="tablist" aria-label="Administration de l’atelier" className="workshop-tabs">
    {tabs.map(([id, label], index) => (
      <button key={id} type="button" role="tab" id={"onglet-" + id} aria-selected={active === id}
        aria-label={label}
        aria-describedby={((id === "preparer" && preparing) || (id === "grand-final" && assembling)) ? "etat-" + id : undefined}
        aria-controls={"panneau-" + id} tabIndex={active === id ? 0 : -1}
        onClick={() => select(id)}
        onKeyDown={event => {
          const keys: Record<string, number> = {
            ArrowLeft: (index + tabs.length - 1) % tabs.length,
            ArrowRight: (index + 1) % tabs.length,
            Home: 0,
            End: tabs.length - 1,
          };
          if (!Object.hasOwn(keys, event.key)) return;
          event.preventDefault();
          const next = tabs[keys[event.key]][0];
          select(next);
          document.getElementById("onglet-" + next)?.focus();
        }}>
        {label}
        {((id === "preparer" && preparing) || (id === "grand-final" && assembling)) && <small id={"etat-" + id}>En cours</small>}
      </button>
    ))}
  </div>;
}

export function WorkshopPanel({ active, tab, children }: {
  active: WorkshopTab;
  tab: WorkshopTab;
  children: ReactNode;
}) {
  return <div className="workshop-tabpanel" role="tabpanel" id={"panneau-" + tab}
    aria-labelledby={"onglet-" + tab} hidden={active !== tab} tabIndex={0}>{children}</div>;
}
