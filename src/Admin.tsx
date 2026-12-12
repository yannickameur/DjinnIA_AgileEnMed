import { SitePage } from "./SitePage";
import { useEffect, useRef, useState } from "react";
import { ArchiveAction, NetworkShare } from "./Management";
import { api, useAction, useDraft } from "./api";
import { AdminNav } from "./AdminNav";
import {
  Button,
  Input,
  Notice,
  FormField,
  GenerationState,
  ActionGroup,
  SectionHeader,
  CardActions,
} from "./ui";
import { GamePlayer } from "./GamePlayer";
import { type Workshop } from "./Participant";
import { Gallery } from "./Gallery";
import { GrandFinal } from "./GrandFinal";
import { useWorkshopTab, WorkshopPanel, WorkshopTabs, type WorkshopTab } from "./WorkshopTabs";
type Game = { html: string; name: string; revision: string; previewed: number };
type AdminSession = { expires: number; warningAt: number; renewable: boolean };
const actions = { create: "Créer", improve: "Améliorer", correct: "Corriger" } as const;
type GameAction = keyof typeof actions;
type MetricsTotals = {
  input: number | null; output: number | null; cached: number | null; calls: number | null;
  elapsed: number | null; estimatedCost: number | null; reservedCost: number | null;
};
type Attempt = MetricsTotals & {
  kind: string; provider: string | null; model: string | null;
  inputRate: number | null; outputRate: number | null; cachedRate: number | null;
};
export type Metrics = MetricsTotals & { attempts: Attempt[] };
type Revision = { revision: string; name: string; wish: string | null; model: string | null; metrics: Metrics | null };
type Creation = {
  status: string; error: string | null; wish: string; model: string | null;
  operation: GameAction | null; metrics?: Metrics | null;
};
const formatMetric = (value: number | null, unit = "") => value === null
  ? "inconnu" : value.toLocaleString("fr-FR", { maximumFractionDigits: 8 }) + unit;
function Totals({ data }: { data: MetricsTotals }) {
  return <>
    <p>Tokens · Entrée {formatMetric(data.input)} · Sortie {formatMetric(data.output)} · Entrée en cache {formatMetric(data.cached)}</p>
    <p>Coût estimé d’après les tokens · {formatMetric(data.estimatedCost, " €")}</p>
    <p>Montant réservé avant appel · {formatMetric(data.reservedCost, " €")}</p>
    <p>Durée de traitement · {formatMetric(data.elapsed === null ? null : data.elapsed / 1000, " s")} · Appels · {formatMetric(data.calls)}</p>
  </>;
}
function AttemptRates({ attempt }: { attempt: Attempt }) {
  return attempt.provider !== "mock" && attempt.provider !== "local" && <p>
    Tarifs par million de tokens · Entrée {formatMetric(attempt.inputRate, " €")} · Sortie {formatMetric(attempt.outputRate, " €")}
    {attempt.cachedRate !== null && " · Entrée en cache " + formatMetric(attempt.cachedRate, " €")}
  </p>;
}
function RevisionMetrics({ data }: { data: Metrics }) {
  const main = data.attempts[0];
  return <>
    <p>Modèle utilisé · {main.model ?? (main.provider === "mock" ? "Mock" : "inconnu")}</p>
    <Totals data={data} />
    {data.attempts.length === 1 ? <AttemptRates attempt={main} /> : data.attempts.map((attempt, index) => (
      <details key={index}>
        <summary>
          {attempt.kind === "repair" ? "Réparation automatique" : "Tentative principale"}
          {" · "}{attempt.model ?? (attempt.provider === "mock" ? "Mock" : "Modèle inconnu")}
        </summary>
        <AttemptRates attempt={attempt} />
        <Totals data={attempt} />
      </details>
    ))}
  </>;
}
export function AdminLogin() {
  const [key, K] = useState("");
  const { error, pending, run } = useAction();
  const params = new URLSearchParams(location.search);
  const requested = params.get("retour") ?? "";
  const destination = /^\/admin\/(?:sessions\/[\w-]+|archives|settings)\/?(?:\?[^#]*)?$/.test(requested)
    ? requested : "/admin";
  useEffect(() => {
    api("/admin/session")
      .then(() => location.replace(destination))
      .catch(() => {});
  }, []);
  return (
    <section className="panel login-panel admin-space">
      <h1 className="page-title">Connexion</h1>
      <p>Accès à l’espace animateur.</p>
      {params.has("expire") && <Notice>Votre session a expiré. Reconnectez-vous pour reprendre votre travail.</Notice>}
      {error && <Notice error>{error}</Notice>}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            try {
              await api("/admin/login", { secret: key });
              location.replace(destination);
            } finally {
              K("");
            }
          });
        }}
      >
        <FormField label="Mot de passe">
          <Input
            type="password"
            value={key}
            onChange={(e) => K(e.target.value)}
            autoComplete="current-password"
            required
          />
        </FormField>
        <Button disabled={pending}>Connexion</Button>
      </form>
    </section>
  );
}
const providerNames: Record<string, string> = { mock: "Mock", local: "Local", real: "API" };
type ProviderStatus = { mode: string; model: string | null; available: boolean; error: string | null };
type GenerationSettings = ProviderStatus & { localModel: string | null; api: ProviderStatus; teamBudgetCents: number };
type ModelInventory = { models: string[]; error?: string | null };
type Usage = {
  provider: "real" | "local"; model: string; calls: number | null; repairs: number | null;
  input: number | null; output: number | null; cached: number | null; elapsed: number | null;
};
function ModelUsage({ rows }: { rows: Usage[] }) {
  return rows.map((row) => (
    <p key={row.model}>
      <strong>{row.model || "Modèle non renseigné"}</strong>
      {" · "}{row.calls === null ? "appels inconnus" : row.calls + " appels"}
      {" · "}{row.repairs === null ? "réparations inconnues" : row.repairs + " réparations"}
      {" · "}Tokens entrée {row.input ?? "—"} · sortie {row.output ?? "—"} · cache {row.cached ?? "—"}
      {" · "}Durée {row.elapsed === null ? "—" : (row.elapsed / 1000).toFixed(1) + " s"}
    </p>
  ));
}
function Settings() {
  const [settings, Set] = useState<GenerationSettings>();
  const [choice, Choose] = useState("");
  const [model, ChooseModel] = useState("");
  const [inventory, SetInventory] = useState<ModelInventory>();
  const [budget, Budget] = useState("");
  const [budgetSaved, BudgetSaved] = useState(false);
  const { error, pending, run } = useAction();
  const modelProvider = choice === "real" ? "OpenAI" : "Ollama";
  function showActive(active: GenerationSettings) {
    Set(active);
    Choose(active.mode);
    ChooseModel((active.mode === "real" ? active.api.model : active.localModel) ?? "");
  }
  async function loadModels(mode: string) {
    SetInventory(undefined);
    if (mode === "local") SetInventory(await api("/admin/settings/models"));
    if (mode === "real") {
      const { models } = await api("/admin/settings/openai-models");
      SetInventory({ models, error: models.length ? null : "Aucun modèle OpenAI compatible et tarifé n’est disponible pour ce projet." });
    }
  }
  useEffect(() => {
    void run(async () => {
      const active: GenerationSettings = await api("/admin/settings");
      showActive(active);
      Budget((active.teamBudgetCents / 100).toFixed(2));
      await loadModels(active.mode);
    });
  }, []);
  return (
    <section className="panel generation-settings">
      <h2>Génis — Fournisseur IA</h2>
      {error && <Notice error>{error}</Notice>}
      {settings && <>
        <p role="status">Actif · {providerNames[settings.mode]}{settings.model && " · " + settings.model} · {settings.available ? "Disponible" : "Indisponible"}</p>
        {settings.error && <Notice error>{settings.error}</Notice>}
        <form onSubmit={(e) => {
          e.preventDefault();
          void run(async () => showActive(await api("/admin/settings", { mode: choice, model })));
        }}>
          <fieldset disabled={pending}>
            <legend>Fournisseur à appliquer</legend>
            {["mock", "local", "real"].map((mode) => (
              <label className="checkbox-label" key={mode}>
                <input type="radio" name="provider" checked={choice === mode} onChange={() => {
                  Choose(mode);
                  ChooseModel((mode === "real" ? settings.api.model : settings.localModel) ?? "");
                  void run(() => loadModels(mode));
                }} />
                {providerNames[mode]}
              </label>
            ))}
            {choice !== "mock" && <>
              {!inventory && pending && <p role="status">Recherche des modèles {modelProvider}…</p>}
              {inventory?.error && <Notice error>{inventory.error}</Notice>}
              {choice === "real" && !!inventory?.models.length && settings.api.model && !inventory.models.includes(settings.api.model) &&
                <Notice error>Le modèle enregistré {settings.api.model} est absent de l’inventaire du projet.</Notice>}
              {!!inventory?.models.length && (
                <FormField label={"Modèle " + modelProvider}>
                  <select value={inventory.models.includes(model) ? model : ""} onChange={(e) => ChooseModel(e.target.value)} required>
                    <option value="" disabled>Choisir un modèle</option>
                    {inventory.models.map((name) => <option key={name}>{name}</option>)}
                  </select>
                </FormField>
              )}
            </>}
          </fieldset>
          <ActionGroup>
            <Button disabled={pending || (choice !== "mock" && !inventory?.models.includes(model))}>Appliquer</Button>
          </ActionGroup>
        </form>
        <form onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            const { teamBudgetCents } = await api("/admin/settings/team-budget", {
              teamBudgetCents: Math.round(Number(budget) * 100),
            });
            Budget((teamBudgetCents / 100).toFixed(2));
            BudgetSaved(true);
          });
        }}>
          <FormField label="Plafond de dépenses par équipe (€)">
            <Input type="number" min="0.01" step="0.01" required value={budget} disabled={pending}
              onChange={e => { Budget(e.target.value); BudgetSaved(false); }} />
          </FormField>
          <p>Ce plafond s’applique à chaque équipe sur l’ensemble de ses vœux et de leurs réparations automatiques.</p>
          <Button disabled={pending}>Enregistrer le plafond de dépenses</Button>
          {budgetSaved && <p role="status">Plafond de dépenses enregistré.</p>}
        </form>
      </>}
    </section>
  );
}
export function Admin({
  id,
  archives = false,
  settings = false,
}: {
  id?: string;
  archives?: boolean;
  settings?: boolean;
}) {
  const { active: tab, select: selectTab } = useWorkshopTab(id);
  const [assembling, Assembling] = useState(false);
  const [errorTab, ErrorTab] = useState<WorkshopTab | null>(null);
  const [descriptions, setDescriptions] = useDraft("admin:preparation:" + id, { create: "", improve: "", correct: "" });
  const [access, Access] = useState<AdminSession>(),
    [warning, Warning] = useState(false),
    [ready, R] = useState(false),
    [dashboard, D] = useState<{
      sessions: Workshop[];
      cost: number;
      limit: number | null;
      defaultApiModel: string | null;
      activeModel: string | null;
      workshopCosts: { active: number; archived: number; removed: number; unassigned: number };
      legacyCost: number;
      modelUsage: Usage[];
      ai: {
        mode: "mock" | "local" | "real" | "invalid";
        issues: string[];
        providerUnavailable: boolean;
      };
      teams: {
        id: string;
        name: string;
        workshop: string;
        generations: number;
        repairs: number;
      }[];
    }>(),
    [session, S] = useState<Workshop & { publishedRevision: string | null }>(),
    [game, G] = useState<Game>(),
    [preparation, Preparation] = useState<"create" | "modify" | "import" | "rstyle" | "mercenaires">("create"),
    [modification, setModification] = useState<"improve" | "correct">("improve"),
    [creation, Creation] = useState<Creation | null>(null),
    [revisions, setRevisions] = useState<Revision[]>([]),
    [models, setModels] = useState<string[]>([]),
    [modelOverride, setModelOverride] = useState(""),
    [modelError, setModelError] = useState(""),
    [creationCost, CreationCost] = useState(0),
    [origin, O] = useState(""),
    [wishLimit, WishLimit] = useState(10),
    [sessionLimit, SessionLimit] = useState(10),
    [name, N] = useState(""),
    [creating, Creating] = useState(false),
    [preview, Preview] = useState(false),
    [previewCount, PreviewCount] = useState(0);
  const limitDirty = useRef(false);
  const rev = useRef(""),
    renewing = useRef(false),
    { error, pending, run: execute } = useAction();
  function run(action: () => Promise<unknown>, scope = tab) {
    ErrorTab(id && ready ? scope : null);
    return execute(action);
  }
  const refreshSequence = useRef(0);
  const generating = !!creation && ["queued", "building", "testing", "repairing"].includes(creation.status);
  const action = preparation === "modify" ? modification : preparation === "create" ? "create" : null;
  const description = action ? descriptions[action] : "";
  const apiMode = dashboard?.ai.mode === "real";
  const defaultModel = dashboard?.defaultApiModel ?? "";
  const model = modelOverride || (models.includes(defaultModel) ? defaultModel : models[0] ?? "");
  const archived = !!session?.archived;
  const selectedIndex = revisions.findIndex((revision) => revision.revision === game?.revision);
  const selected = revisions[selectedIndex];
  const isPublished = !!game && session?.publishedRevision === game.revision;
  const publicationStatus = isPublished ? "La version sélectionnée est publiée."
    : game?.previewed ? "Version prévisualisée, prête à publier."
    : "Prévisualisez la version sélectionnée avant de la publier.";
  async function refresh() {
    const sequence = ++refreshSequence.current;
    const [d, s] = await Promise.all([
      api("/admin"),
      id ? api("/admin/sessions/" + id) : null,
    ]);
    if (sequence !== refreshSequence.current) return;
    D(d);
    if (s) {
      S(s);
      Creation(s.creation ?? null);
      setRevisions(s.revisions);
      CreationCost(s.creationCost ?? 0);
      if (!limitDirty.current) SessionLimit(s.wishLimit);
      if (rev.current !== s.game.revision) {
        Preview(false);
        rev.current = s.game.revision;
      }
      G(s.game);
    }
  }
  useEffect(() => {
    void run(async () => {
      Access(await api("/admin/session"));
      await refresh();
      O((await api("/config")).gameOrigin);

      R(true);
    });
    const timer = setInterval(() => void refresh().catch(() => {}), 15000);
    return () => clearInterval(timer);
  }, [id]);
  useEffect(() => {
    setModels([]);
    setModelOverride("");
    setModelError("");
    if (!id || !apiMode || archived) return;
    const controller = new AbortController();
    api("/admin/sessions/" + id + "/openai-models", undefined, undefined, controller.signal)
      .then(({ models }: { models: string[] }) => {
        if (controller.signal.aborted) return;
        setModels(models);
        if (!models.length) setModelError("Aucun modèle tarifé n’est disponible pour ce projet OpenAI.");
      })
      .catch((error: Error) => { if (!controller.signal.aborted) setModelError(error.message); });
    return () => controller.abort();
  }, [id, apiMode, archived]);
  useEffect(() => {
    if (!generating) return;
    const timer = setInterval(() => void refresh().catch(() => {}), 1500);
    return () => clearInterval(timer);
  }, [generating, id]);
  async function renewSession() {
    if (renewing.current) return;
    renewing.current = true;
    try {
      Access(await api("/admin/session/renew", {}));
    } finally {
      renewing.current = false;
    }
  }
  useEffect(() => {
    if (!access) return;
    Warning(Date.now() >= access.warningAt);
    const warn = setTimeout(() => Warning(true), Math.max(0, access.warningAt - Date.now()));
    const expire = setTimeout(() => {
      api("/admin/session").then(Access).catch(() => {});
    }, Math.max(0, access.expires - Date.now()));
    const activity = (event: Event) => {
      if (event.isTrusted && !document.hidden && access.renewable && Date.now() >= access.warningAt)
        void renewSession().catch(() => {});
    };
    addEventListener("input", activity);
    addEventListener("pointerdown", activity);
    return () => {
      clearTimeout(warn);
      clearTimeout(expire);
      removeEventListener("input", activity);
      removeEventListener("pointerdown", activity);
    };
  }, [access]);
  async function select(body: object, route = "prepare") {
    Preview(false);
    const g = await api("/admin/sessions/" + id + "/" + route, body);
    refreshSequence.current++;
    rev.current = g.revision;
    G(g);
    await refresh();
  }
  async function confirmPreview(revision: string) {
    if (rev.current !== revision) return;
    await api("/admin/sessions/" + id + "/preview", { revision });
    await refresh();
  }
  return (
    <SitePage action={ready && (
      <Button
        onClick={() =>
          void run(async () => {
            await api("/admin/logout", {});
            location.replace("/");
          })
        }
      >
        Déconnexion
      </Button>
    )}>
    <div className="admin-space">
      {ready && warning && <Notice>
        Votre session animateur arrive à expiration. Vos consignes restent dans cet onglet.
        {access?.renewable
          ? <Button onClick={() => void run(renewSession)}>Prolonger la session</Button>
          : <span> Reconnectez-vous pour continuer.</span>}
      </Notice>}
      {error && (!errorTab || errorTab === tab) && <Notice error>{error}</Notice>}
      {!ready ? (
        <p role="status">Vérification de l’accès…</p>
      ) : (
        <>
          <AdminNav />
          <section className="admin-heading">
            <p className="eyebrow">ESPACE ANIMATEUR</p>
            <h1 className="page-title">
              {id ? session?.name : archives ? "Archives" : settings ? "Paramétrage" : "Mes ateliers"}
            </h1>
          </section>
          {settings ? <Settings /> : !id ? (
            <>
              {!archives && (
                <Button onClick={() => Creating(!creating)}>
                  Créer un atelier
                </Button>
              )}
              {creating && (
                <form
                  className="panel"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void run(async () => {
                      const s = await api("/sessions", { name, wishLimit });
                      location.href = "/admin/sessions/" + s.id;
                    });
                  }}
                >
                  <FormField label="Nom de l’atelier">
                    <Input
                      value={name}
                      maxLength={100}
                      onChange={(e) => N(e.target.value)}
                      required
                    />
                  </FormField>
                  <FormField label="Nombre de vœux par équipe">
                    <Input
                      type="number"
                      min={1}
                      max={30}
                      step={1}
                      required
                      value={wishLimit}
                      onChange={(e) => WishLimit(Number(e.target.value))}
                    />
                  </FormField>
                  <ActionGroup>
                    {" "}
                    <Button disabled={pending || !name.trim()}>Créer</Button>
                  </ActionGroup>
                </form>
              )}
              <section className="session-list">
                {dashboard?.sessions
                  .filter((s) => (archives ? !!s.archived : !s.archived))
                  .map((s) => (
                    <article className="panel" key={s.id}>
                      <h2>
                        <a href={"/admin/sessions/" + s.id}>{s.name}</a>
                      </h2>
                      <p>
                        {s.archived
                          ? "Archivé"
                          : s.published
                            ? "Publié"
                            : "Brouillon"}{" "}
                        · {s.teamCount ?? 0} équipe(s)
                      </p>
                      <CardActions>
                        <a
                          className="action-link"
                          href={"/admin/sessions/" + s.id}
                        >
                          Préparer et suivre
                        </a>
                        <ArchiveAction
                          kind="atelier"
                          name={s.name}
                          path={"/admin/sessions/" + s.id}
                          archived={!!s.archived}
                          onDone={refresh}
                        />
                        {archives && (
                          <ArchiveAction purge archived kind="atelier" name={s.name}
                            path={"/admin/sessions/" + s.id} onDone={refresh} />
                        )}
                      </CardActions>
                    </article>
                  ))}
              </section>
              {dashboard?.sessions.filter((s) =>
                archives ? !!s.archived : !s.archived,
              ).length === 0 && (
                <p>
                  {archives
                    ? "Aucun atelier archivé."
                    : "Créez votre premier atelier."}
                </p>
              )}
            </>
          ) : (
            <>
              <WorkshopTabs active={tab} select={selectTab} preparing={generating} assembling={!archived && assembling} />
              <WorkshopPanel active={tab} tab="atelier">
              <section className="panel">
                <SectionHeader title="Vœux par équipe" />
                <form
                  className="quota-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void run(async () => {
                      await api("/admin/sessions/" + id + "/quota", {
                        wishLimit: sessionLimit,
                      });
                      limitDirty.current = false;
                      await refresh();
                    });
                  }}
                >
                  <FormField label="Nombre de vœux par équipe">
                    <Input
                      type="number"
                      min={1}
                      max={30}
                      step={1}
                      value={sessionLimit}
                      onChange={(e) => {
                        limitDirty.current = true;
                        SessionLimit(Number(e.target.value));
                      }}
                      required
                      disabled={!!session?.archived}
                    />
                  </FormField>
                  <ActionGroup>
                    <Button disabled={pending || !!session?.archived}>
                      Enregistrer le plafond
                    </Button>
                  </ActionGroup>
                </form>
                <p>
                  Ce plafond s’applique à toutes les équipes. Il ne modifie pas
                  le budget API ni les vœux déjà utilisés.
                </p>
              </section>
              <section className="panel" id="publication-atelier" tabIndex={-1}>
                <SectionHeader title="Publication de l’atelier" />
                <p>{session?.published ? "Atelier publié" : "Atelier non publié"}</p>
                <p role="status">{publicationStatus}</p>
                <ActionGroup>
                  <Button onClick={() => selectTab("preparer")}>Ouvrir la préparation</Button>
                  <Button disabled={!game?.previewed || generating || pending || archived}
                    onClick={() => void run(async () => {
                      await api("/sessions/" + id + "/publish", { revision: game!.revision });
                      await refresh();
                    })}>Publier</Button>
                </ActionGroup>
              </section>
              {session?.share && (
                <NetworkShare
                  name={session.name}
                  share={session.share}
                  published={!!session.published}
                  archived={!!session.archived}
                />
              )}
              </WorkshopPanel>
              <WorkshopPanel active={tab} tab="preparer">
              <section className="panel">
                <SectionHeader title="Gestion de l’atelier" />
                {!!session?.archived && <Notice>Atelier archivé : restaurez-le pour le modifier.</Notice>}
                {session && (
                  <ArchiveAction kind="atelier" name={session.name}
                    path={"/admin/sessions/" + id} archived={!!session.archived} onDone={refresh} />
                )}
              </section>
              <section className="panel">
                <SectionHeader title="Préparer le jeu" />
                <fieldset>
                  <legend>Action</legend>
                  {([["create", "Créer avec DjinnIA"], ["modify", "Modifier le jeu"],
                    ["import", "Importer un jeu HTML"], ["rstyle", "Djinn R Style"], ["mercenaires", "Le DjinnIA et les mercenaires du désert"]] as const).map(([value, label]) => (
                    <label className="checkbox-label" key={value}>
                      <input type="radio" name="preparation" checked={preparation === value} onChange={() => Preparation(value)} />
                      {label}
                    </label>
                  ))}
                </fieldset>
                {(preparation === "rstyle" || preparation === "mercenaires") && (
                <div>
                  <p>Jeu de départ autonome, jouable et modifiable par les vœux de l’équipe.</p>
                  <Button
                    disabled={pending || generating || !!session?.archived}
                    onClick={() => void run(() => select({ source: preparation }))}
                  >
                    Sélectionner ce jeu
                  </Button>
                </div>
                )}
                {preparation === "import" && <FormField label="Importer un fichier HTML">
                  <Input
                    type="file"
                    accept=".html,text/html"
                    disabled={pending || generating || !!session?.archived}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) {
                        Preview(false);
                        void run(async () => {
                          if (file.size > 150000)
                            throw Error("Fichier trop grand (150 Ko maximum)");
                          await select({
                            html: await file.text(),
                            name: file.name,
                          });
                        });
                      }
                    }}
                  />
                </FormField>}
                {action && <form onSubmit={(e) => {
                  e.preventDefault();
                  void run(async () => {
                    const result = await api("/admin/sessions/" + id + "/create-game", {
                      wish: description, operation: action, revision: game?.revision,
                      ...(apiMode && (modelOverride || model !== defaultModel) && { model }),
                    });
                    Preview(false);
                    Creation({ status: "queued", error: null, wish: description, model: result.model, operation: action });
                    await refresh();
                  });
                }}>
                  {action === "create" && <h3>Créer un jeu avec DjinnIA</h3>}
                  {preparation === "modify" && <fieldset>
                    <legend>Type de modification</legend>
                    {(["improve", "correct"] as const).map((value) => (
                      <label className="checkbox-label" key={value}>
                        <input type="radio" name="modification" checked={modification === value} onChange={() => setModification(value)} />
                        {actions[value]}
                      </label>
                    ))}
                  </fieldset>}
                  {apiMode && <>
                    <FormField label="Modèle OpenAI">
                      <select value={model} onChange={(e) => setModelOverride(e.target.value === defaultModel ? "" : e.target.value)} disabled={pending || generating || archived || !models.length} required>
                        {!models.length && <option value="">Modèles indisponibles</option>}
                        {models.map((id) => <option key={id}>{id}</option>)}
                      </select>
                    </FormField>
                    {modelError && <Notice error>{modelError}</Notice>}
                  </>}
                  <FormField label={action === "create" ? "Description du jeu" : action === "improve" ? "Évolution souhaitée" : "Dysfonctionnement à corriger"}>
                    <textarea
                      value={description}
                      aria-describedby={action === "create" ? "description-length" : "description-help description-length"}
                      aria-invalid={description.length > 20000}
                      required
                      disabled={generating || !!session?.archived}
                      onChange={(e) => setDescriptions({ ...descriptions, [action]: e.target.value })}
                    />
                  </FormField>
                  {action !== "create" && <p id="description-help">
                    {action === "improve"
                      ? "Décrivez la fonctionnalité à ajouter ou la règle à faire évoluer."
                      : "Décrivez ce qui se passe et le comportement attendu."}
                  </p>}
                  <p id="description-length">{description.length.toLocaleString("fr-FR")} / 20 000 caractères</p>
                  {description.length > 20000 && <Notice error>La description dépasse 20 000 caractères.</Notice>}
                  <Button disabled={pending || generating || archived || !game || !description.trim() || description.length > 20000 || (apiMode && !model)}>
                    {action === "create" ? "Exaucer mon vœu" : actions[action] + " le jeu"}
                  </Button>
                </form>}
                <p>Jeu sélectionné · <strong>{game?.name}</strong>{selected && " · Version " + (revisions.length - selectedIndex)}</p>
                {generating && <GenerationState status={creation!.status} kind={creation!.status === "repairing" ? "repair" : "create"} />}
                {creation?.status === "error" && <Notice error>{creation.error}</Notice>}
                {creation && <details>
                  <summary>Dernière demande · {actions[creation.operation ?? "create"]}{creation.model && " · " + creation.model}</summary>
                  <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{creation.wish}</p>
                  {creation.status !== "done" && creation.metrics && <RevisionMetrics data={creation.metrics} />}
                </details>}
                {selected?.metrics && <>
                  <h3>Métriques de la version sélectionnée</h3>
                  <p>Validation technique réussie</p>
                  <RevisionMetrics data={selected.metrics} />
                </>}
                <Button
                  disabled={!game || pending || generating || !!session?.archived}
                  onClick={() => {
                    PreviewCount((n) => n + 1);
                    Preview(true);
                  }}
                >
                  Prévisualiser
                </Button>
                <Button disabled={!game?.previewed || generating || pending || archived}
                  onClick={() => {
                    selectTab("atelier");
                    requestAnimationFrame(() => document.getElementById("publication-atelier")?.focus());
                  }}>Aller à la publication</Button>
                <p role="status">{publicationStatus}</p>
                {preview && game && (
                  <GamePlayer
                    key={game.revision + ":" + previewCount}
                    html={game.html}
                    returnToWorkshop={() => Preview(false)}
                    onLoad={() => void run(() => confirmPreview(game.revision), "preparer")}
                  />
                )}
                {revisions.length > 0 && <details>
                  <summary>Historique des versions ({revisions.length})</summary>
                  <ol reversed>
                    {revisions.map((revision) => (
                      <li key={revision.revision}>
                        {revision.name}{revision.model && " · " + revision.model}
                        {revision.revision === game?.revision ? " · Sélectionnée" : (
                          <Button type="button" disabled={pending || generating || archived}
                            onClick={() => void run(() => select({ revision: revision.revision }, "restore-revision"))}>
                            Restaurer
                          </Button>
                        )}
                        {revision.wish && <details>
                          <summary>Description envoyée</summary>
                          <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{revision.wish}</p>
                        </details>}
                        {revision.revision !== game?.revision && revision.metrics && <details>
                          <summary>Métriques de cette version</summary>
                          <RevisionMetrics data={revision.metrics} />
                        </details>}
                      </li>
                    ))}
                  </ol>
                </details>}
              </section>
              </WorkshopPanel>
              <WorkshopPanel active={tab} tab="grand-final">
              {session && !archived && (
                <GrandFinal id={session.id} code={session.code} teams={session.teams} published={!!session.published} origin={origin} models={models}
                  defaultModel={defaultModel} modelError={modelError} apiMode={apiMode}
                  mock={dashboard?.ai.mode === "mock"} activeModel={dashboard?.activeModel}
                  renderMetrics={metrics => <RevisionMetrics data={metrics} />} onRunningChange={Assembling} />
              )}
              {archived && <Notice>Restaurez l’atelier pour accéder au Grand final.</Notice>}
              </WorkshopPanel>
              <WorkshopPanel active={tab} tab="equipes">
              {session && (
                <Gallery
                  teams={session.teams}
                  origin={origin}
                  session={session.code ?? session.id}
                  shareBase={session.share?.base}
                  available={!!session.published && !session.archived}
                  admin
                  manage={(team) => (
                    <>
                      <p>{team.wishesUsed ?? 0} vœux utilisés</p>
                      <ArchiveAction kind="équipe" name={team.name}
                        path={"/admin/sessions/" + session.id + "/teams/" + team.id}
                        archived={!!team.archived}
                        disabled={!!session.archived && !!team.archived}
                        onDone={refresh} />
                    </>
                  )}
                />
              )}
              </WorkshopPanel>
            </>
          )}
          {dashboard && (
            <section className="panel" role={id ? "tabpanel" : undefined}
              id={id ? "panneau-consommation" : undefined}
              aria-labelledby={id ? "onglet-consommation" : undefined}
              tabIndex={id ? 0 : undefined} hidden={!!id && tab !== "consommation"}>
              <h2>Consommation IA</h2>
              {dashboard.ai && <p>
                {dashboard.ai.mode === "mock"
                  ? "IA en simulation. Aucun appel fournisseur."
                  : dashboard.ai.issues.length
                    ? "Génération indisponible. Vérifiez " + dashboard.ai.issues.join(", ") + "."
                    : dashboard.ai.mode === "local"
                      ? "Génis Local · aucun coût API externe."
                      : dashboard.ai.providerUnavailable
                      ? "Le dernier appel au fournisseur IA a échoué."
                      : "Mode réel configuré. La disponibilité dépend du fournisseur."}
              </p>}
              <h3>Budget API</h3>
              <p>
                Total historique · {dashboard.cost.toFixed(4)} € utilisés ou réservés /{" "}
                {dashboard.limit === null ? "budget invalide" : dashboard.limit + " €"}
              </p>
              {dashboard.limit !== null && (
                <progress
                  max={dashboard.limit}
                  value={dashboard.cost}
                  aria-label="Budget utilisé et réservé"
                />
              )}
              <ul>
                <li>Ateliers actifs · {dashboard.workshopCosts.active.toFixed(4)} €</li>
                <li>Ateliers archivés · {dashboard.workshopCosts.archived.toFixed(4)} €</li>
                <li>Anciens ateliers supprimés · {dashboard.workshopCosts.removed.toFixed(4)} €</li>
                {dashboard.workshopCosts.unassigned !== 0 && <li>Coûts sans atelier identifié · {dashboard.workshopCosts.unassigned.toFixed(4)} €</li>}
              </ul>
              {dashboard.legacyCost > 0 && <p>
                Le total inclut {dashboard.legacyCost.toFixed(4)} € de données anciennes. Le fournisseur n’a pas été enregistré et les compteurs d’appels et de tokens peuvent être inconnus.
              </p>}
              {id && <p>Générations de cet atelier · {creationCost.toFixed(4)} € utilisés ou réservés</p>}
              {dashboard.modelUsage.some((row) => row.provider === "real") && <>
                <h3>Modèles API</h3>
                <ModelUsage rows={dashboard.modelUsage.filter((row) => row.provider === "real")} />
              </>}
              {dashboard.modelUsage.some((row) => row.provider === "local") && <>
                <h3>Modèles locaux</h3>
                <ModelUsage rows={dashboard.modelUsage.filter((row) => row.provider === "local")} />
              </>}
              <h3>Équipes actives</h3>
              {dashboard.teams.map((t) => (
                <p key={t.id}>{t.name} · {t.workshop} · {t.generations} vœux · {t.repairs} réparations</p>
              ))}
              {!dashboard.teams.length && <p>Aucune équipe active.</p>}
              <Button onClick={() => void run(refresh)}>Actualiser</Button>
            </section>
          )}
        </>
      )}
    </div>
    </SitePage>
  );
}
