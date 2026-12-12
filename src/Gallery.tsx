import { useEffect, type ReactNode } from "react";
import { GamePlayer } from "./GamePlayer";
import { WorkshopQR } from "./Management";
import { ActionGroup, GameCard } from "./ui";
import { gamePath, teamPath } from "./workshopLinks";

export type TeamSummary = {
  id: string;
  name: string;
  current: string;
  code?: string | null;
  gameCode?: string | null;
  archived?: number;
  wishesUsed?: number;
  versionNumber?: number;
  versionLabel?: string | null;
};

export function Gallery({ teams, origin, session, shareBase, ownTeam, admin = false, available = true, manage }: {
  teams: TeamSummary[];
  origin: string;
  session: string;
  shareBase?: string | null;
  ownTeam?: string;
  admin?: boolean;
  available?: boolean;
  manage?: (team: TeamSummary) => ReactNode;
}) {
  useEffect(() => {
    if (location.hash === "#galerie")
      document.getElementById("galerie")?.scrollIntoView();
  }, []);
  return (
    <section aria-labelledby="galerie">
      {admin ? <h2 id="galerie">Équipes et créations</h2> : <h1 id="galerie" className="page-title">Galerie de l’atelier</h1>}
      <div className="gallery">
        {teams.map((team) => {
          const path = teamPath(session, team.code ?? team.id);
          return (
            <GameCard name={team.name} key={team.id}>
              {team.id === ownTeam && <p className="own-team">Mon équipe</p>}
              {team.archived ? <p>Équipe archivée</p> : available && origin && (
                <>
                  <GamePlayer mode="thumbnail" origin={origin} version={team.current} />
                  <ActionGroup>
                    <a className="action-link" href={gamePath(team.gameCode ?? team.current) + "?from=" + (admin ? "admin-gallery" : "gallery")}>
                      Jouer
                    </a>
                    {!admin && <a className="action-link" href={path}>Fiche de l’équipe</a>}
                    {shareBase && <WorkshopQR key={shareBase + path} url={shareBase + path} name={team.name} team compact />}
                  </ActionGroup>
                </>
              )}
              {manage?.(team)}
            </GameCard>
          );
        })}
      </div>
      {teams.length === 0 && <p>Aucune équipe dans cet atelier.</p>}
    </section>
  );
}
