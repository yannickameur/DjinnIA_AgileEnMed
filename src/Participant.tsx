import { SitePage } from "./SitePage";
import { WorkshopQR, type Share } from "./Management";
import { Gallery, type TeamSummary } from "./Gallery";
import { useState, useEffect, useRef } from "react";
import { api, useAction } from "./api";
import {
  Button,
  Input,
  Notice,
  Mascot,
  GenerationState,
  ActionGroup,
  Reveal,
  Modal,
} from "./ui";
import { GamePlayer } from "./GamePlayer";
import { finalPath, galleryPath, gamePath, readTeamCredential, teamPath, workshopPath } from "./workshopLinks";
import { maxWishLength, validWish } from "../shared/wishes.js";
type WishJob = { id: string; status: string; kind: string; error: string };
type Team = TeamSummary & {
  session: string;
  quota: { used: number; limit: number; remaining: number };
  versions: { id: string; wish: string }[];
  jobs: WishJob[];
  candidates: { id: string; status: string; repair_used: number }[];
};
export type Workshop = {
  id: string;
  code: string | null;
  name: string;
  published: number;
  archived?: number;
  wishLimit?: number;
  share?: Share;
  shareBase?: string | null;
  shareURL?: string | null;
  final?: { title: string } | null;
  teams: TeamSummary[];
  teamCount?: number;
};
const workshopDate = "2026-12-12";
const workshopDateLabel = new Intl.DateTimeFormat("fr-FR", {
  dateStyle: "long",
  timeZone: "UTC",
}).format(new Date(workshopDate));

export function Participant({ id, gallery = false, viewedTeam }: {
  id: string;
  gallery?: boolean;
  viewedTeam?: string;
}) {
  const browsing = gallery || !!viewedTeam;
  const [session, S] = useState<Workshop>(),
    [config, C] = useState({ gameOrigin: "", mock: false }),
    [team, T] = useState<Team>(),
    [wish, W] = useState(""),
    [submitted, Submitted] = useState<{ team: string; job: string }>(),
    [openGame, OpenGame] = useState(""),
    [playedVersion, PlayedVersion] = useState(""),
    [help, Help] = useState(false),
    [info, Info] = useState(""),
    [availability, Availability] = useState("");
  const reference = session?.code ?? id;
  const path = workshopPath(reference);
  const credentialRef = useRef<ReturnType<typeof readTeamCredential>>(null);
  const currentRefresh = useRef<AbortController>(null);
  const { error, pending, run } = useAction();
  const draftKey = !browsing && team ? "wish:" + team.id : "";
  useEffect(() => {
    if (!draftKey) return;
    try {
      W(sessionStorage.getItem(draftKey) || "");
    } catch {}
    if (location.hash === "#mon-equipe")
      document.getElementById("mon-equipe")?.scrollIntoView();
  }, [draftKey]);
  function setWish(text: string) {
    W(text);
    try {
      if (text) sessionStorage.setItem(draftKey, text);
      else sessionStorage.removeItem(draftKey);
    } catch {}
  }
  const teamApi = (path: string, body: unknown) => {
    const credential = credentialRef.current!;
    return api("/teams/" + credential.id + path, body, credential.token);
  };
  function clearTeam(workshop: string, message = "") {
    localStorage.removeItem("team:" + workshop);
    currentRefresh.current?.abort();
    credentialRef.current = null;
    T(undefined);
    W("");
    Submitted(undefined);
    OpenGame("");
    PlayedVersion("");
    Info(message);
  }
  async function refresh() {
    currentRefresh.current?.abort();
    const controller = new AbortController(), { signal } = controller;
    currentRefresh.current = controller;
    try {
      let next: Workshop;
      try {
        next = await api("/sessions/" + encodeURIComponent(id), undefined, undefined, signal);
        if (signal.aborted) return;
        S(next);
        Availability("");
      } catch (e) {
        if (signal.aborted) return;
        if ((e as { status?: number }).status === 404) {
          S(undefined);
          T(undefined);
          Availability("Cet atelier est indisponible ou archivé.");
        } else {
          Availability("Impossible d’actualiser l’atelier. Vérifiez votre connexion.");
        }
        throw e;
      }
      const requested = credentialRef.current ?? readTeamCredential(next.id);
      credentialRef.current = requested;
      if (requested) {
        try {
          const t = await api(
            "/teams/" + requested.id, undefined, requested.token, signal,
          );
          if (signal.aborted) return;
          if (t.session !== next.id)
            clearTeam(next.id, "L’équipe mémorisée appartient à un autre atelier.");
          else T(t);
        } catch (e) {
          if (signal.aborted) return;
          if ((e as { status?: number }).status === 403)
            clearTeam(next.id, "Votre ancienne équipe est indisponible. Rejoignez ou créez une équipe.");
          else throw e;
        }
      }
    } finally {
      if (currentRefresh.current === controller) currentRefresh.current = null;
    }
  }
  useEffect(() => {
    void run(async () => {
      C(await api("/config"));
      await refresh();
    });
    const timer = setInterval(() => {
      if (!currentRefresh.current) void refresh().catch(() => {});
    }, 2000);
    return () => {
      clearInterval(timer);
      currentRefresh.current?.abort();
    };
  }, [id]);
  async function join(action: "teams" | "join", body: object) {
    if (!session) return;
    if (credentialRef.current || readTeamCredential(session.id))
      throw Error("Quittez d’abord votre équipe depuis l’accueil de l’atelier.");
    const { id: teamId, token } = await api("/sessions/" + encodeURIComponent(id) + "/" + action, body);
    const c = { id: teamId, token };
    localStorage.setItem("team:" + session.id, JSON.stringify(c));
    Info("");
    credentialRef.current = c;
    if (viewedTeam) location.assign(path + "#mon-equipe");
    else await refresh();
  }
  const pendingJob = submitted && team?.id === submitted.team && !team.jobs.some(j => j.id === submitted.job)
    ? { id: submitted.job, status: "queued", kind: "user", error: "" } : undefined;
  const job: WishJob | undefined = team?.jobs.find((j) =>
    ["queued", "running", "building", "testing", "repairing"].includes(j.status),
  ) ?? pendingJob;
  useEffect(() => {
    if (job?.id) OpenGame("");
  }, [job?.id]);
  const latestWish = team?.jobs.filter(j => j.kind === "user").at(-1);
  const currentOpen = !!team && openGame === team.current;
  const ready = !job && latestWish?.status === "done" && team?.versions.at(-1)?.id === team?.current;
  const remaining = Math.max(0, maxWishLength - wish.length);
  const card = session?.teams.find(item => item.id === viewedTeam || item.code === viewedTeam?.toUpperCase());
  const cardPath = card ? teamPath(reference, card.code ?? card.id) : "";
  const own = !!card && team?.id === card.id;
  const canJoin = !team && !credentialRef.current;
  const roster = session && (
    <section className="panel join-panel" aria-labelledby="team-list-title">
      <div className="section-header">
        <h2 id="team-list-title">{team ? "Équipes de l’atelier" : "Rejoindre une équipe existante"}</h2>
        <Button disabled={pending} onClick={() => void run(refresh)}>Actualiser les équipes</Button>
      </div>
      {session.teams.length === 0 ? <p>Aucune équipe active.</p> : (
        <ul className="team-roster">
          {session.teams.map((t) => (
            <li className="action-group" key={t.id}>
              <span>{t.name}</span>
              {canJoin && (
                <Button disabled={pending} aria-label={`Rejoindre ${t.name}`}
                  onClick={() => void run(() => join("join", { teamId: t.id }))}>Rejoindre</Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
  return (
    <SitePage action={!browsing && team && session && (
      <Button className="leave-team" disabled={pending} onClick={() => {
        clearTeam(session.id);
        location.replace(path);
      }}>Quitter l’équipe {team.name}</Button>
    )}>
      {session && (
        <>
          {browsing && <p className="eyebrow">{session.name}</p>}
          {!browsing && (
            <section className="participant-banner">
              <div>
                <h1 className="page-title" id="atelier">{session.name}</h1>
                <time dateTime={workshopDate}>{workshopDateLabel}</time>
                {session.code && <p>Code atelier <strong>{session.code}</strong></p>}
              </div>
              {session.shareURL && (
                <WorkshopQR key={session.shareURL} url={session.shareURL} name={session.name} compact />
              )}
            </section>
          )}
          <nav className="workshop-nav action-group" aria-label="Navigation de l’atelier">
            {!gallery && <a className="action-link" href={galleryPath(reference)}>Galerie des équipes</a>}
            {browsing && (
              <a className="action-link" href={team ? path + "#mon-equipe" : path}>
                {team ? "Retour à mon équipe" : "Rejoindre ou créer une équipe"}
              </a>
            )}
          </nav>
        </>
      )}
      {session?.final && (
        <section className="panel" aria-labelledby="final-announcement">
          <h2 id="final-announcement">Le grand final est disponible</h2>
          <p>{session.final.title}</p>
          <ActionGroup>
            <a className="action-link" href={finalPath(reference) + (gallery ? "?from=gallery" : "")}>Jouer au Grand final</a>
            <a className="action-link" href={finalPath(reference) + "/telecharger"}>Télécharger le jeu</a>
          </ActionGroup>
        </section>
      )}
      {error && <Notice error>{error}</Notice>}
      {info && <Notice>{info}</Notice>}
      {availability && <Notice error>{availability}</Notice>}
      {config.mock && <Notice>Mode démonstration — aucun appel IA.</Notice>}
      {session && gallery && (
        <Gallery teams={session.teams} origin={config.gameOrigin} session={reference} shareBase={session.shareBase} ownTeam={team?.id} />
      )}
      {session && viewedTeam && (
        card ? (
          <section className="panel team-profile">
            <div className="current-team-header">
              <div>
                <h1 className="page-title">{card.name}</h1>
                {own && <p className="own-team">Mon équipe</p>}
              </div>
              {session.shareBase && (
                <WorkshopQR key={session.shareBase + cardPath} url={session.shareBase + cardPath} name={card.name} team compact />
              )}
            </div>
            {config.gameOrigin && <GamePlayer mode="thumbnail" origin={config.gameOrigin} version={card.current} />}
            <ActionGroup>
              <a className="action-link" href={gamePath(card.gameCode ?? card.current) + "?from=team"}>Jouer</a>
              {canJoin && (
                <Button disabled={pending} onClick={() => void run(() => join("join", { teamId: card.id }))}>
                  Rejoindre {card.name}
                </Button>
              )}
            </ActionGroup>
          </section>
        ) : <Notice error>Cette équipe est indisponible ou archivée.</Notice>
      )}
      {session && !browsing && (
        <>
          {!team && roster}
          {!team ? canJoin && (
            <section className="panel join-panel" aria-labelledby="create-team-title">
              <h2 id="create-team-title">Créer une nouvelle équipe</h2>
              {session.teams.length >= 20 && (
                <Notice>
                  20 équipes actives. Vous pouvez rejoindre une équipe existante.
                </Notice>
              )}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const form = Object.fromEntries(new FormData(e.currentTarget));
                  void run(() => join("teams", form));
                }}
              >
                <label>
                  Nom de la nouvelle équipe
                  <Input name="name" required maxLength={60} />
                </label>
                <Button disabled={pending || session.teams.length >= 20}>
                  Créer mon équipe
                </Button>
              </form>
            </section>
          ) : (
            <section className="main-game" id="mon-equipe">
              <div className="panel">
                <div className="current-team-header">
                  <div>
                    <p className="eyebrow">ÉQUIPE COURANTE</p>
                    <h2>{team.name}</h2>
                    {session.shareBase && (
                      <a href={session.shareBase + gamePath(team.gameCode ?? team.current)}>
                        Partager le jeu
                      </a>
                    )}
                  </div>
                  {session.shareBase && (
                    <WorkshopQR key={team.id} url={session.shareBase + teamPath(reference, team.code ?? team.id)} name={team.name} team compact />
                  )}
                </div>
                {!session.shareURL && (
                  <p>Demandez une adresse de partage à l’animateur.</p>
                )}
              </div>
              <section className="panel wish-panel">
                <h2>Quel est ton vœu ?</h2>
                <section className="quota" aria-label="Quota de l’équipe">
                  <p>
                    {team.quota.remaining}/{team.quota.limit} vœux restants
                  </p>
                  <progress
                    aria-label="Quota de vœux utilisés"
                    max={team.quota.limit || 1}
                    value={team.quota.used}
                  />
                  {team.quota.remaining === 0 && (
                    <Notice>Tous vos vœux ont été utilisés</Notice>
                  )}
                </section>
                <Button onClick={() => Help(true)}>Conseils</Button>
                <textarea
                  aria-label="Quel est ton vœu ?"
                  aria-describedby="wish-counter"
                  disabled={team.quota.remaining === 0 || !!job || pending}
                  maxLength={maxWishLength}
                  value={wish}
                  onChange={(e) => setWish(e.target.value)}
                  placeholder="Ajoute des météorites à éviter…"
                />
                <p id="wish-counter" className={remaining <= 200 ? "wish-counter is-near-limit" : "wish-counter"}>
                  {wish.length.toLocaleString("fr-FR")} / {maxWishLength.toLocaleString("fr-FR")} · {remaining.toLocaleString("fr-FR")} restants
                  {remaining === 0 ? " · Limite atteinte" : remaining <= 200 ? " · Limite proche" : ""}
                </p>
                <Button
                  disabled={
                    team.quota.remaining === 0 ||
                    !!job ||
                    pending ||
                    !validWish(wish)
                  }
                  onClick={() =>
                    void run(async () => {
                      const result = await teamApi("/wish", { wish });
                      Submitted({ team: team.id, job: result.id });
                      OpenGame("");
                      setWish("");
                      await refresh();
                    })
                  }
                >
                  🧞 Exauce mon vœu !
                </Button>
                <p className="wish-counter">Un seul responsable d’équipe lance les vœux. Mettez-vous d’accord avant de cliquer pour éviter les demandes simultanées.</p>
                {job && (
                  <>
                    <GenerationState status={job.status} kind={job.kind} participant />
                    <Button
                      disabled={pending}
                      onClick={() =>
                        void run(async () => {
                          await teamApi("/jobs/" + job.id + "/cancel", {});
                          await refresh();
                        })
                      }
                    >
                      Annuler le vœu
                    </Button>
                  </>
                )}
                {ready && <Notice>Votre jeu est prêt ! Ouvrez la nouvelle version ci-dessous.</Notice>}
                {!job && latestWish?.status === "error" && <Notice error>{latestWish.error}</Notice>}
                {!job && latestWish?.status === "cancelled" && <Notice>Vœu annulé. La dernière version validée reste disponible.</Notice>}
              </section>
              <section className="panel" aria-label="Jeu courant">
                <Button aria-expanded={currentOpen} aria-controls="current-game" onClick={() => {
                  OpenGame(currentOpen ? "" : team.current);
                  if (!currentOpen) PlayedVersion(team.current);
                }}>
                  {currentOpen ? "Replier le jeu" : "Jouer à la version actuelle"}
                </Button>
                {job && <p>Dernière version validée · V{team.versions.findIndex(v => v.id === team.current) + 1}</p>}
                <div id="current-game" hidden={!currentOpen}>
                  {playedVersion === team.current && config.gameOrigin && <Reveal version={playedVersion}>
                    <GamePlayer origin={config.gameOrigin} version={playedVersion} returnToWorkshop="#atelier" />
                  </Reveal>}
                </div>
              </section>
              <section className="panel">
                <h2>Vos versions</h2>
                {team.versions.map((v, i) => (
                  <Button
                    className="version"
                    key={v.id}
                    disabled={!!job || pending || v.id === team.current}
                    onClick={() =>
                      void run(async () => {
                        await teamApi("/restore", { version: v.id });
                        await refresh();
                      })
                    }
                  >
                    V{i + 1} · {v.wish} {v.id === team.current ? "✓" : "↶"}
                  </Button>
                ))}
              </section>
            </section>
          )}
          {team && roster}
        </>
      )}
      {help && (
        <Modal title="Un vœu à la fois" onClose={() => Help(false)}>
          <Mascot small />
          <p>
            Décris une règle. Le Djinn active le jeu après son test technique.
            Si le résultat ne te convient pas, restaure une version précédente.
          </p>
        </Modal>
      )}
    </SitePage>
  );
}
