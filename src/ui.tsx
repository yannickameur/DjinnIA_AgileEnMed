import { GamePlayer } from "./GamePlayer";
import {
  useEffect,
  useRef,
  type ReactNode,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
} from "react";
export function Mascot({ small = false }: { small?: boolean }) {
  return (
    <img
      className={"djinn-mascot " + (small ? "small" : "")}
      src="/assets/djinnia-mascot.svg"
      alt="DjinnIA, le génie robotique magique"
    />
  );
}
export function Button(props: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button {...props} />;
}
export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} />;
}
export function Panel({ children }: { children: ReactNode }) {
  return <section className="panel">{children}</section>;
}
export function Notice({
  children,
  error = false,
}: {
  children: ReactNode;
  error?: boolean;
}) {
  return (
    <p className={error ? "error" : "notice"} role={error ? "alert" : "status"}>
      {children}
    </p>
  );
}
export function GenerationState({
  status,
  kind,
  participant = false,
}: {
  status: string;
  kind?: string;
  participant?: boolean;
}) {
  return (
    <div className="generation" role="status">
      <Mascot small />
      {participant && <strong>Votre nouveau jeu est en cours de création</strong>}
      <p>
        {kind === "repair" || status === "repairing" ? "Réparation automatique en cours…"
          : status === "queued" ? "En attente dans la file…"
          : status === "testing" ? "Validation du jeu…"
          : "Génération du jeu…"}
      </p>
      <progress aria-label="Génération en cours" />
      <small>{participant ? "Vous pouvez ouvrir la dernière version validée pendant l’attente." : "Votre jeu actuel reste disponible."}</small>
    </div>
  );
}
export function GameFrame({
  origin,
  version,
}: {
  origin: string;
  version: string;
}) {
  return <GamePlayer origin={origin} version={version} />;
}

export function GameCard({
  name,
  children,
}: {
  name: string;
  children: ReactNode;
}) {
  return (
    <article className="panel game-card">
      <h3>{name}</h3>
      {children}
    </article>
  );
}
export function Modal({
  title,
  children,
  onClose,
  closeLabel = "Fermer",
  actions,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  closeLabel?: string;
  actions?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} onCancel={onClose} aria-label={title}>
      <h2>{title}</h2>
      {children}
      <ActionGroup>
        <Button autoFocus onClick={onClose}>
          {closeLabel}
        </Button>
        {actions}
      </ActionGroup>
    </dialog>
  );
}
export function Reveal({
  version,
  children,
}: {
  version: string;
  children: ReactNode;
}) {
  return (
    <div className="reveal" key={version}>
      <span className="reveal-stars" aria-hidden="true">
        <Mascot small />✦ ✧ ★ ✧ ✦
      </span>
      {children}
    </div>
  );
}

export function FormField({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="form-field">
      <span>{label}</span>
      {children}
    </label>
  );
}
export function ActionGroup({ children }: { children: ReactNode }) {
  return <div className="action-group">{children}</div>;
}
export function CardActions({ children }: { children: ReactNode }) {
  return (
    <div className="card-actions">
      <ActionGroup>{children}</ActionGroup>
    </div>
  );
}
export function SectionHeader({
  title,
  children,
}: {
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="section-header">
      <h2>{title}</h2>
      {children && <ActionGroup>{children}</ActionGroup>}
    </div>
  );
}
