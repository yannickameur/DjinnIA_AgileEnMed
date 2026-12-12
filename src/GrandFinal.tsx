import { useEffect, useRef, useState, type ReactNode } from "react";
import { api, useAction, useDraft } from "./api";
import { GamePlayer } from "./GamePlayer";
import type { Metrics } from "./Admin";
import type { TeamSummary } from "./Gallery";
import { ActionGroup, Button, FormField, GenerationState, Modal, Notice } from "./ui";
import { finalPath } from "./workshopLinks";

const adventure = `Fais un seul jeu avec plusieurs niveaux. Garde le jeu de base pour débuter.

Le score doit continuer à s'additionner entre les niveaux et ne pas repartir à zéro.

Le passage au niveau suivant fait gagner un cœur.

Les options et pouvoirs gagnés dans un niveau doivent pouvoir être réutilisés dans les suivants.

Les possibilités de récupérer ces options doivent être ajoutées aux niveaux suivants.

Si des événements sont déclenchés par des paliers de score, recalcule les seuils en tenant compte du score de début de niveau et du palier attendu.

À la fin de tous les niveaux, le joueur a gagné. Affiche son score final, célèbre sa victoire et fais défiler un générique de fin mentionnant la conférence, les équipes participantes et l'animateur.

Le résultat doit être un seul jeu cohérent et jouable.`;

type Revision = { id: string; title: string; result: "merged" | "sequence"; levels: { name: string; number: number }[]; metrics: Metrics | null };
type Job = { id: string; error: string | null; metrics: Metrics | null };
type FinalStatus = {
  state: { draft: string; previewed: number; published: string | null } | null;
  revisions: Revision[];
  job: (Job & { status: string }) | null;
  pastFailures: Job[];
};

export function GrandFinal({ id, code, teams, published, origin, models, defaultModel, modelError, apiMode, mock, activeModel, renderMetrics, onRunningChange }: {
  id: string;
  code: string | null;
  teams: TeamSummary[];
  published: boolean;
  origin: string;
  models: string[];
  defaultModel: string;
  modelError: string;
  apiMode: boolean;
  mock: boolean;
  activeModel?: string | null;
  renderMetrics: (metrics: Metrics) => ReactNode;
  onRunningChange: (running: boolean) => void;
}) {
  const route = "/admin/sessions/" + id + "/grand-final";
  const [status, Status] = useState<FinalStatus>();
  const [order, Order] = useDraft<string[]>("admin:final-order:" + id, []);
  const [peek, Peek] = useState("");
  const [brief, setBrief] = useDraft("admin:final-brief:" + id, { wish: "", requireFusion: false });
  const { wish, requireFusion } = brief;
  const [override, Override] = useState("");
  const [preview, Preview] = useState<{ id: string; html: string }>();
  const [loaded, Loaded] = useState(false);
  const [submitted, Submitted] = useState("");
  const refreshSequence = useRef(0);
  const { error, pending, run } = useAction();
  const { state, job, revisions = [], pastFailures = [] } = status ?? {};
  const running = !!job && ["queued", "building", "testing"].includes(job.status);
  const busy = pending || running;
  const available = teams.filter(team => !team.archived);
  const ordered = order.flatMap(id => available.filter(team => team.id === id));
  const draft = revisions.find(revision => revision.id === state?.draft);
  const model = models.includes(override) ? override : models.includes(defaultModel) ? defaultModel : models[0] ?? "";
  const modelReady = !apiMode || !!model;
  async function refresh() {
    const sequence = ++refreshSequence.current;
    const next = await api(route);
    if (sequence === refreshSequence.current) Status(next);
  }
  useEffect(() => {
    void run(refresh);
  }, [id]);
  useEffect(() => onRunningChange(running), [running, onRunningChange]);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => void refresh().catch(() => {}), 1200);
    return () => clearInterval(timer);
  }, [running, id]);
  function move(index: number, step: number) {
    const next = ordered.map(team => team.id);
    [next[index], next[index + step]] = [next[index + step], next[index]];
    Order(next);
  }
  function launch(revision?: Revision) {
    void run(async () => {
      const result = await api(route, {
        wish,
        mode: revision?.result ?? (requireFusion && !mock ? "merged" : "sequence"),
        ...(revision ? { revision: revision.id } : { levels: ordered.map(team => ({ team: team.id, version: team.current })) }),
        ...(apiMode && model !== defaultModel && { model }),
      });
      Submitted(result.id);
      await refresh();
    });
  }
  async function change(action: string, revision: string) {
    await api(route + "/" + action, { revision });
    await refresh();
  }
  return (
    <section className="panel grand-final" aria-labelledby="grand-final">
      <h2 id="grand-final">Grand final</h2>
      {state?.published && <p><a href={finalPath(code ?? id) + "?from=admin-final"}>Le grand final est disponible</a></p>}
      {error && !preview && <Notice error>{error}</Notice>}
      {job?.status === "error" && job.id === submitted && <Notice error>{job.error}</Notice>}
      {job?.status === "done" && <Notice>Le dernier assemblage a réussi.</Notice>}
      {running && <GenerationState status={job.status} />}
      <fieldset disabled={busy}>
        <legend>Jeux courants des équipes</legend>
        {!available.length && <p>Aucune équipe active dans cet atelier.</p>}
        {available.map(team => (
          <div key={team.id} className="final-source">
            <ActionGroup>
              <label className="checkbox-label">
                <input type="checkbox" checked={order.includes(team.id)} onChange={event =>
                  Order(event.target.checked ? [...order, team.id] : order.filter(id => id !== team.id))
                } />
                {team.name} · V{team.versionNumber}
              </label>
              <Button aria-expanded={peek === team.id} aria-label={"Aperçu de " + team.name} onClick={() => Peek(peek === team.id ? "" : team.id)}>Aperçu</Button>
            </ActionGroup>
            {team.versionLabel && <p>{team.versionLabel}</p>}
            {peek === team.id && origin && <GamePlayer origin={origin} version={team.current} mode="thumbnail" />}
          </div>
        ))}
      </fieldset>
      {!!ordered.length && (
        <fieldset disabled={busy}>
          <legend>Ordre des jeux sélectionnés</legend>
          <ol>
            {ordered.map((team, index) => (
              <li key={team.id}>
                <span>{team.name} · V{team.versionNumber}</span>
                <ActionGroup>
                  <Button disabled={index === 0} aria-label={"Monter " + team.name} onClick={() => move(index, -1)}>Monter</Button>
                  <Button disabled={index === ordered.length - 1} aria-label={"Descendre " + team.name} onClick={() => move(index, 1)}>Descendre</Button>
                </ActionGroup>
              </li>
            ))}
          </ol>
        </fieldset>
      )}
      <fieldset className="final-mode-options" disabled={busy}>
        <legend>Mode d’assemblage</legend>
        <div>
          <label className="checkbox-label">
            <input type="radio" name="final-mode" checked={requireFusion && !mock} disabled={mock}
              aria-describedby="final-mode-fusion" onChange={() => setBrief({ ...brief, requireFusion: true })} />
            Fusion unifiée
          </label>
          <p className="final-diagram" aria-hidden="true">
            <span>Jeu A</span> + <span>Jeu B</span> + <span>Jeu C</span> → <span>Un jeu fusionné</span>
          </p>
          <p id="final-mode-fusion">Les mécaniques peuvent être combinées dans un seul jeu, avec des règles et un état communs. Une fusion complexe peut échouer.
            {mock && " Disponible avec un fournisseur Local ou API."}</p>
        </div>
        <div>
          <label className="checkbox-label">
            <input type="radio" name="final-mode" checked={!requireFusion || mock}
              aria-describedby="final-mode-sequence" onChange={() => setBrief({ ...brief, requireFusion: false })} />
            Succession de jeux
          </label>
          <p className="final-diagram" aria-hidden="true">
            <span>Jeu A</span> → <span>Jeu B</span> → <span>Jeu C</span>
          </p>
          <p id="final-mode-sequence">Chaque jeu conserve son fonctionnement. Des transitions guident les joueurs d’un jeu au suivant.
            {mock && " Mock prépare les transitions sans appel IA."}</p>
        </div>
      </fieldset>
      <Button disabled={busy || mock} onClick={() => {
        if (wish.trim() && !window.confirm("Remplacer la consigne actuelle par cet exemple ?")) return;
        setBrief({ wish: adventure, requireFusion: true });
      }}>Aventure à niveaux avec progression</Button>
      <FormField label="Consigne du Grand final">
        <textarea placeholder={requireFusion && !mock ? "Quelles mécaniques veux-tu réunir ?" : "Quel fil conducteur veux-tu donner aux transitions ?"} value={wish}
          maxLength={3000} disabled={busy} onChange={event => setBrief({ ...brief, wish: event.target.value })} />
      </FormField>
      {!apiMode && !mock && activeModel && <p>Modèle local · {activeModel}</p>}
      {apiMode && <>
        <FormField label="Modèle OpenAI du Grand final">
          <select value={model} disabled={busy || !models.length} onChange={event => Override(event.target.value)}>
            {!models.length && <option value="">Modèles indisponibles</option>}
            {models.map(model => <option key={model}>{model}</option>)}
          </select>
        </FormField>
        {modelError && <Notice error>{modelError}</Notice>}
      </>}
      <ActionGroup>
        <Button disabled={busy || !ordered.length || !modelReady} onClick={() => launch()}>Assembler les jeux</Button>
        {draft && <Button disabled={busy || !wish.trim() || !modelReady || (mock && draft.result === "merged")} onClick={() => launch(draft)}>Réviser ce brouillon</Button>}
      </ActionGroup>
      {draft && state && <>
        <h3>Brouillon · {draft.title}</h3>
        <p>{draft.result === "merged" ? "Fusion unifiée" : "Succession de jeux"} · Une révision conserve le mode du brouillon.</p>
        <p>{draft.levels.map(level => level.name + " · V" + level.number).join(draft.result === "sequence" ? " → " : " · ")}</p>
        <p role="status">{state.published === draft.id ? "Cette version est publiée."
          : !state.previewed ? "Brouillon à prévisualiser."
          : published ? "Version prévisualisée, prête à publier."
          : "Version prévisualisée. Publiez d’abord l’atelier."}</p>
        <ActionGroup>
          <Button disabled={busy} onClick={() => void run(async () => {
            Loaded(false);
            Preview(await api(route + "/preview"));
          })}>Prévisualiser le Grand final</Button>
          <Button disabled={busy || !published || !state.previewed || state.published === draft.id} onClick={() => void run(() => change("publish", draft.id))}>Publier le Grand final</Button>
        </ActionGroup>
      </>}
      {job && <details key={job.id} open={job.status === "error" && job.id === submitted || undefined}>
        <summary>Dernier assemblage · {job.status === "error" ? "Échec" : job.status === "cancelled" ? "Annulé" : job.status === "done" ? "Réussi" : "En cours"}</summary>
        {job.error && job.id !== submitted && <p>{job.error}</p>}
        {job.metrics && renderMetrics(job.metrics)}
      </details>}
      {!!pastFailures.length && <details>
        <summary>Assemblages précédents en échec ou annulés ({pastFailures.length})</summary>
        {pastFailures.map(entry => <details key={entry.id}>
          <summary>Assemblage {entry.id.slice(0, 8)}</summary>
          <p>{entry.error ?? "Assemblage annulé."}</p>
          {entry.metrics && renderMetrics(entry.metrics)}
        </details>)}
      </details>}
      {!!revisions.length && <details>
        <summary>Versions du Grand final ({revisions.length})</summary>
        <ol reversed>
          {revisions.map((revision, index) => (
            <li key={revision.id}>
              <p>V{revisions.length - index} · {revision.title}{revision.id === state?.published && " · Publiée"}{revision.id === state?.draft && " · Brouillon sélectionné"}</p>
              {revision.id !== state?.draft && <Button disabled={busy} onClick={() => void run(() => change("restore", revision.id))}>Restaurer V{revisions.length - index}</Button>}
              {revision.metrics && <details><summary>Métriques de cette version</summary>{renderMetrics(revision.metrics)}</details>}
            </li>
          ))}
        </ol>
      </details>}
      {preview && <Modal title="Prévisualisation du Grand final" onClose={() => Preview(undefined)}
        actions={<Button disabled={pending || !loaded} onClick={() => void run(async () => {
          await change("preview", preview.id);
          Preview(undefined);
        })}>Valider la prévisualisation</Button>}>
        {error && <Notice error>{error}</Notice>}
        <GamePlayer html={preview.html} onLoad={() => Loaded(true)} />
      </Modal>}
    </section>
  );
}
