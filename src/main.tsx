import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Button, Input, Mascot, Notice } from "./ui";
import { api, useAction } from "./api";
import { Admin, AdminLogin } from "./Admin";
import { Participant } from "./Participant";
import { GamePlayer, type GameDisplay } from "./GamePlayer";
import { SitePage } from "./SitePage";
import { finalPath, galleryPath, readTeamCredential, teamPath, workshopPath } from "./workshopLinks";
import { isLinkCode, linkCodePattern } from "../shared/linkCodes.js";
import "./style.css";

const eventWifiName = import.meta.env.VITE_WORKSHOP_WIFI_NAME;
const eventWifiPassword = import.meta.env.VITE_WORKSHOP_WIFI_PASSWORD;
const linkedinUrl = "https://www.linkedin.com/in/yannickameur/";

function SharedGame({ id }: { id: string }) {
  const [origin, O] = useState(""),
    [error, E] = useState(""),
    [game, Game] = useState<GameDisplay>();
  useEffect(() => {
    Promise.all([api("/config"), api("/games/" + encodeURIComponent(id) + "/display")])
      .then(([config, display]) => { O(config.gameOrigin); Game(display); })
      .catch((e) => E(e.message));
  }, [id]);
  const reference = game?.workshopCode ?? game?.sessionId;
  const path = reference ? workshopPath(reference) : "";
  const from = new URLSearchParams(location.search).get("from");
  const ownTeam = game && readTeamCredential(game.sessionId);
  const workshop = ownTeam
    ? { href: path + "#mon-equipe", label: "Retour à mon équipe" }
    : { href: path || "/", label: path ? "Retour à l’atelier" : "Accueil" };
  const back = from === "admin-gallery"
    ? { href: game ? "/admin/sessions/" + encodeURIComponent(game.sessionId) + "?onglet=equipes" : "/admin", label: "Retour à l’administration" }
    : from === "gallery" && reference ? { href: galleryPath(reference), label: "Retour à la galerie" }
    : from === "team" && game ? { href: teamPath(game.workshopCode ?? game.sessionId, game.teamCode ?? game.teamId), label: "Retour à la fiche équipe" }
    : workshop;
  return (
    <SitePage action={
      <a className="action-link" href={back.href}>{back.label}</a>
    }>
      {error && <Notice error>{error}</Notice>}
      <h1 className="page-title">À vous de jouer</h1>
      {origin && <GamePlayer origin={origin} version={id} display={game} fullscreenReturn={back}
        returnToWorkshop={from !== "admin-gallery" && back !== workshop ? workshop : undefined} />}
    </SitePage>
  );
}
function PublishedFinal({ id }: { id: string }) {
  const [game, Game] = useState<{ origin: string; title: string; sessionId: string; code: string | null }>();
  const [error, ErrorText] = useState("");
  useEffect(() => {
    Promise.all([api("/config"), api("/sessions/" + encodeURIComponent(id))])
      .then(([config, session]) => {
        if (session.final) Game({ origin: config.gameOrigin, title: session.final.title, sessionId: session.id, code: session.code });
        else ErrorText("Grand final indisponible.");
      })
      .catch((error: Error) => ErrorText(error.message));
  }, [id]);
  const reference = game?.code ?? id;
  const from = new URLSearchParams(location.search).get("from");
  const back = from === "admin-final" && game
    ? { href: "/admin/sessions/" + encodeURIComponent(game.sessionId) + "?onglet=grand-final", label: "Retour à l’administration" }
    : from === "gallery" ? { href: galleryPath(reference), label: "Retour à la galerie" }
      : { href: workshopPath(reference), label: "Retour à l’atelier" };
  return (
    <SitePage action={<a className="action-link" href={back.href}>{back.label}</a>}>
      <h1 className="page-title">{game?.title ?? "Grand final"}</h1>
      {error && <Notice error>{error}</Notice>}
      {game && <>
        <GamePlayer source={game.origin + "/grand-final/" + encodeURIComponent(reference)} fullscreenReturn={back} />
        <a className="action-link" href={finalPath(reference) + "/telecharger"}>Télécharger le jeu</a>
      </>}
    </SitePage>
  );
}
function JoinWorkshop() {
  const { error, pending, run } = useAction();
  return (
    <section className="panel" aria-labelledby="join-workshop">
      <h2 id="join-workshop">Rejoindre un atelier</h2>
      <form className="action-group workshop-join" onSubmit={event => {
        event.preventDefault();
        const code = String(new FormData(event.currentTarget).get("code") ?? "").trim().toUpperCase();
        void run(async () => {
          if (!isLinkCode(code)) throw Error("Saisissez le code à quatre caractères donné par l’animateur.");
          await api("/sessions/" + code);
          location.assign(workshopPath(code));
        });
      }}>
        <label className="form-field">
          Code atelier
          <Input name="code" autoCapitalize="characters" autoComplete="off" spellCheck={false} maxLength={4} size={8} required />
        </label>
        <Button disabled={pending}>Rejoindre</Button>
      </form>
      {error && <Notice error>{error}</Notice>}
    </section>
  );
}
const shortParticipant = new RegExp("^/(" + linkCodePattern + ")(?:/(g)|/e/([^/]+))?/?$", "i");
const shortFinal = new RegExp("^/(" + linkCodePattern + ")/f/?$", "i");
function App() {
  const path = location.pathname,
    params = new URLSearchParams(location.search);
  // Compatibility also works with the Vite development server.
  if (path === "/" && params.has("session")) {
    location.replace("/session/" + encodeURIComponent(params.get("session")!));
    return null;
  }
  if (path === "/" && params.has("game")) {
    location.replace("/play/" + encodeURIComponent(params.get("game")!));
    return null;
  }
  const participant = path.match(shortParticipant) ?? path.match(/^\/session\/([^/]+)(?:\/(galerie)|\/equipe\/([^/]+))?\/?$/),
    final = path.match(shortFinal) ?? path.match(/^\/session\/([^/]+)\/grand-final\/?$/),
    sessionAdmin = path.match(/^\/admin\/sessions\/([^/]+)\/?$/),
    shared = path.match(/^\/play\/([^/]+)\/?$/);
  const home = path === "/",
    login = path === "/admin/login",
    admin = path === "/admin" || path === "/admin/archives" || path === "/admin/settings" || !!sessionAdmin;
  if (admin) return <Admin id={sessionAdmin?.[1]} archives={path === "/admin/archives"} settings={path === "/admin/settings"} />;
  if (final) return <PublishedFinal id={final[1]} />;
  if (participant) {
    if (!participant[2] && !participant[3] && location.hash === "#galerie") {
      location.replace(galleryPath(participant[1]));
      return null;
    }
    return <Participant id={participant[1]} gallery={!!participant[2]} viewedTeam={participant[3]} />;
  }
  if (shared) return <SharedGame id={shared[1]} />;
  return (
    <SitePage action={<a className="action-link" href={home ? "/admin/login" : "/"}>{home ? "Connexion" : "Accueil"}</a>}>
      {home ? (
          <>
            <section className="hero">
              <div>
                <p className="eyebrow">LE PO ET SON DJINNIA</p>
                <h1>
                  Vos idées sont
                  <br />
                  ses <em>ordres !</em>
                </h1>
                <p>
                  Imaginez un jeu. Faites un vœu. Créez votre aventure en
                  équipe.
                </p>
              </div>
              <picture style={{ display: "contents" }}>
                <source
                  media="(prefers-reduced-motion: no-preference)"
                  srcSet="/assets/djinnia-mascot-wave.gif"
                />
                <Mascot />
              </picture>
            </section>
            <JoinWorkshop />
            {eventWifiName && eventWifiPassword && (
              <section className="panel wifi-card" aria-labelledby="wifi-title">
                <div>
                  <p className="eyebrow">AGILE EN MED · CASABLANCA</p>
                  <h2 id="wifi-title">Wi-Fi de l’événement</h2>
                  <p>Connectez votre téléphone à ce réseau pour participer à l’atelier.</p>
                </div>
                <dl className="wifi-details">
                  <div>
                    <dt>Réseau</dt>
                    <dd>{eventWifiName}</dd>
                  </div>
                  <div>
                    <dt>Mot de passe</dt>
                    <dd><code>{eventWifiPassword}</code></dd>
                  </div>
                </dl>
              </section>
            )}
            <section className="panel linkedin-card" aria-labelledby="linkedin-title">
              <div>
                <p className="eyebrow">RETROUVER L’INTERVENANT</p>
                <h2 id="linkedin-title">Yannick Ameur sur LinkedIn</h2>
                <p>Scannez le code ou ouvrez directement son profil.</p>
                <a href={linkedinUrl} target="_blank" rel="noreferrer">
                  linkedin.com/in/yannickameur
                </a>
              </div>
              <a
                className="linkedin-qr"
                href={linkedinUrl}
                target="_blank"
                rel="noreferrer"
                aria-label="Ouvrir le profil LinkedIn de Yannick Ameur"
              >
                <img
                  src="/assets/yannick-ameur-linkedin.png"
                  alt="Code QR vers le profil LinkedIn de Yannick Ameur"
                  width="160"
                  height="160"
                />
              </a>
            </section>
            <section className="panel">
              <h2>Un atelier, mille possibilités</h2>
              <p>
                Scannez le QR code de votre animateur pour accéder directement à l’atelier.
                Aucun compte IA n’est nécessaire.
              </p>
            </section>
          </>
      ) : login ? <AdminLogin /> : <Notice error>Page introuvable.</Notice>}
    </SitePage>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
