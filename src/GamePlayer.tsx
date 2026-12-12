import { escapeBridge, mockInfo, withGamePrelude } from "../shared/presentation.js";
import { useEffect, useRef, useState } from "react";

const policy = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; connect-src 'none'; form-action 'none'; base-uri 'none'">`;
type ReturnLink = { href: string; label: string };
export type GameDisplay = {
  mock: ReturnType<typeof mockInfo>;
  sessionId: string;
  teamId: string;
  workshopCode: string | null;
  teamCode: string | null;
};
export function GamePlayer({
  origin = "",
  version,
  html,
  source,
  mode = "play",
  onLoad,
  display,
  fullscreenReturn,
  returnToWorkshop,
}: {
  origin?: string;
  version?: string;
  html?: string;
  source?: string;
  mode?: "play" | "thumbnail";
  onLoad?: () => void;
  display?: GameDisplay;
  fullscreenReturn?: ReturnLink;
  returnToWorkshop?: string | ReturnLink | (() => void);
}) {
  const host = useRef<HTMLDivElement>(null),
    stage = useRef<HTMLDivElement>(null),
    frame = useRef<HTMLIFrameElement>(null),
    entry = useRef<HTMLButtonElement>(null);
  const [immersive, Immersive] = useState(false),
    [viewport, Viewport] = useState("responsive"),
    [restart, Restart] = useState(0),
    [size, Size] = useState({ width: 960, height: 640 }),
    [area, Area] = useState({ width: 960, height: 640 }),
    [previewReady, PreviewReady] = useState(false);
  const [mock, Mock] = useState<{ version: number; label: string } | null>(
    html ? mockInfo(html) : null,
  );
  useEffect(() => {
    let live = true;
    if (html !== undefined) Mock(mockInfo(html));
    else if (version && !display && mode === "play")
      fetch("/api/games/" + encodeURIComponent(version) + "/display")
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (live) Mock(d?.mock || null);
        })
        .catch(() => {
          if (live) Mock(null);
        });
    return () => {
      live = false;
    };
  }, [html, version, display, mode]);
  const label = display ? display.mock : mock;
  const nativeRequested = useRef(false),
    active = useRef(false);
  const wasImmersive = useRef(false);
  async function leave() {
    if (!active.current) return;
    active.current = false;
    if (document.fullscreenElement === host.current)
      await document.exitFullscreen().catch(() => {});
    Immersive(false);
    nativeRequested.current = false;
    entry.current?.focus();
  }
  async function enter() {
    active.current = true;
    Immersive(true);
    try {
      if (host.current?.requestFullscreen) {
        await host.current.requestFullscreen();
        nativeRequested.current = true;
      }
    } catch {
      /* The immersive window remains usable when native fullscreen is denied. */
    }
    host.current?.querySelector<HTMLButtonElement>("button")?.focus();
  }
  useEffect(() => {
    const resize = new ResizeObserver(([e]) => {
      const { width, height } = e.contentRect;
      Area({ width, height });
      // HTML games may size a canvas only once on startup. Mount srcDoc only
      // after the host stage has a real layout to avoid a blank first preview.
      if (width > 0 && height > 0) PreviewReady(true);
    });
    if (stage.current) resize.observe(stage.current);
    return () => resize.disconnect();
  }, []);
  useEffect(() => {
    const change = () => {
      if (!document.fullscreenElement && active.current && nativeRequested.current) {
        nativeRequested.current = false;
        active.current = false;
        Immersive(false);
        entry.current?.focus();
      }
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") void leave();
    };
    const message = (e: MessageEvent) => {
      if (
        e.source === frame.current?.contentWindow &&
        e.data?.type === "djinnia:escape"
      )
        void leave();
    };
    document.addEventListener("fullscreenchange", change);
    window.addEventListener("keydown", key);
    window.addEventListener("message", message);
    return () => {
      document.removeEventListener("fullscreenchange", change);
      window.removeEventListener("keydown", key);
      window.removeEventListener("message", message);
    };
  }, []);
  useEffect(() => {
    if (!immersive && wasImmersive.current) entry.current?.focus();
    wasImmersive.current = immersive;
  }, [immersive]);
  useEffect(() => {
    if (!immersive) return;
    const old = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const siblings: { element: HTMLElement; inert: boolean }[] = [];
    let node: HTMLElement | null = host.current;
    while (node && node !== document.body) {
      for (const other of Array.from(node.parentElement?.children || [])) {
        if (other !== node && other instanceof HTMLElement) {
          siblings.push({ element: other, inert: other.inert });
          other.inert = true;
        }
      }
      node = node.parentElement;
    }

    return () => {
      document.body.style.overflow = old;
      for (const { element, inert } of siblings) element.inert = inert;
    };
  }, [immersive]);
  const fixed = mode === "thumbnail" || viewport === "fixed",
    width = mode === "thumbnail" ? 960 : size.width,
    height = mode === "thumbnail" ? 640 : size.height;
  const scale = Math.min(area.width / width, area.height / height);
  const workshop = typeof returnToWorkshop === "string"
    ? { href: returnToWorkshop, label: "Retour à l’atelier" }
    : returnToWorkshop;
  return (
    <div
      ref={host}
      className={`game-player game-player--${mode}${immersive ? " is-immersive" : ""}`}
    >
      {mode === "play" && (
        <div className="player-toolbar">
          {immersive ? (
            <button onClick={() => void leave()}>Quitter le plein écran</button>
          ) : (
            <>
              <button ref={entry} onClick={() => void enter()}>
                Plein écran
              </button>
              <label>
                Affichage
                <select
                  value={viewport}
                  onChange={(e) => Viewport(e.target.value)}
                >
                  <option value="responsive">Adaptatif</option>
                  <option value="fixed">Dimensions fixes</option>
                </select>
              </label>
            </>
          )}
          <button onClick={() => Restart((n) => n + 1)}>Recommencer</button>
          {typeof workshop === "function" ? (
            <button onClick={async () => { await leave(); workshop(); }}>
              Retour à la préparation
            </button>
          ) : workshop && (
            <a className="action-link" href={workshop.href} onClick={() => void leave()}>
              {workshop.label}
            </a>
          )}
          {immersive && fullscreenReturn && (
            <a className="action-link" href={fullscreenReturn.href} onClick={() => void leave()}>
              {fullscreenReturn.label}
            </a>
          )}
          {fixed && mode === "play" && !immersive && (
            <>
              <label>
                Largeur
                <input
                  type="number"
                  min="240"
                  max="3840"
                  value={size.width}
                  onChange={(e) =>
                    Size({
                      ...size,
                      width: Math.max(
                        240,
                        Math.min(3840, Number(e.target.value) || 960),
                      ),
                    })
                  }
                />
              </label>
              <label>
                Hauteur
                <input
                  type="number"
                  min="240"
                  max="2160"
                  value={size.height}
                  onChange={(e) =>
                    Size({
                      ...size,
                      height: Math.max(
                        240,
                        Math.min(2160, Number(e.target.value) || 640),
                      ),
                    })
                  }
                />
              </label>
            </>
          )}
        </div>
      )}
      {label && mode === "play" && (
        <p className="mock-label" role="status">
          {label.label}
        </p>
      )}
      <div ref={stage} className="game-stage">
        {(html === undefined || previewReady) && <iframe
          key={restart}
          ref={frame}
          title={mode === "thumbnail" ? "Aperçu du jeu" : "Jeu interactif"}
          sandbox="allow-scripts"
          loading={mode === "thumbnail" ? "lazy" : "eager"}
          src={html === undefined ? source ?? origin + "/game/" + version : undefined}
          srcDoc={html !== undefined ? withGamePrelude(html, policy + escapeBridge) : undefined}
          onLoad={onLoad}
          tabIndex={mode === "thumbnail" ? -1 : 0}
          style={
            fixed
              ? {
                  position: "absolute",
                  width,
                  height,
                  left: "50%",
                  top: "50%",
                  maxWidth: "none",
                  transform: `translate(-50%,-50%) scale(${scale})`,
                  transformOrigin: "center",
                }
              : undefined
          }
        />}
      </div>
    </div>
  );
}
