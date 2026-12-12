import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { api, useAction } from "./api";
import { Button, Notice, Modal, ActionGroup } from "./ui";
export type Share = {
  base: string | null;
  url: string | null;
  code: string | null;
  configured: string | null;
  warning: string | null;
};
export function ArchiveAction({
  name,
  path,
  archived,
  purge = false,
  kind,
  onDone,
  disabled = false,
}: {
  name: string;
  path: string;
  archived: boolean;
  purge?: boolean;
  kind: "atelier" | "équipe";
  onDone: () => Promise<unknown>;
  disabled?: boolean;
}) {
  const [open, Open] = useState(false);
  const { error, pending, run } = useAction();
  return (
    <>
      {error && !open && <Notice error>{error}</Notice>}
      <Button
        disabled={disabled || pending}
        onClick={() => {
          if (archived && !purge)
            void run(async () => {
              await api(path + "/restore", {});
              await onDone();
            });
          else {
            Open(true);
          }
        }}
      >
        {purge ? "Supprimer définitivement" : archived ? "Restaurer" : kind === "atelier" ? "Archiver cet atelier" : "Archiver"}
      </Button>
      {open && (
        <Modal
          title={(purge ? "Supprimer définitivement : " : "Archiver : ") + name}
          closeLabel="Annuler"
          onClose={() => Open(false)}
          actions={
            <Button
              disabled={pending}
              onClick={() =>
                void run(async () => {
                  await api(path + (purge ? "/purge" : "/archive"), { confirmed: true });
                  Open(false);
                  await onDone();
                })
              }
            >
              Confirmer
            </Button>
          }
        >
          <p>
            {purge ? "Les jeux, équipes et historiques de jeu seront effacés. Seules les statistiques de consommation seront conservées."
              : "L’archivage conserve les données et permet de restaurer cet " + kind + "."}
          </p>
          {error && <Notice error>{error}</Notice>}
        </Modal>
      )}
    </>
  );
}
export function WorkshopQR({ url, name, compact = false, team = false }: {
  url: string;
  name: string;
  compact?: boolean;
  team?: boolean;
}) {
  const [qr, Q] = useState(""),
    [open, Open] = useState(false);
  useEffect(() => {
    let live = true;
    Q("");
    QRCode.toDataURL(url, {
      width: 700,
      margin: 4,
      errorCorrectionLevel: "M",
    }).then((q) => {
      if (live) Q(q);
    }).catch(() => {});
    return () => {
      live = false;
    };
  }, [url]);
  if (!qr) return null;
  const label = team ? "QR équipe" : "QR atelier";
  return (
    <>
      {compact ? (
        <Button className="participant-qr" aria-label={team ? label + " · " + name : label} onClick={() => Open(true)}>
          <span>{label}</span>
          <img width="76" height="76" src={qr} alt="" />
        </Button>
      ) : (
        <>
          <img className="qr-small" width="160" height="160" src={qr} alt={label} />
          <ActionGroup>
            <Button onClick={() => Open(true)}>Projeter le QR code</Button>
          </ActionGroup>
        </>
      )}
      {open && (
        <Modal
          title={label + " · " + name}
          closeLabel={compact ? "Fermer" : "Fermer la projection"}
          onClose={() => Open(false)}
        >
          <div className="qr-projection">
            <img src={qr} alt={"QR code pour " + name} />
            <p><a href={url}>{url}</a></p>
          </div>
        </Modal>
      )}
    </>
  );
}
export function NetworkShare({ name, share, published, archived }: {
  name: string;
  share: Share;
  published: boolean;
  archived: boolean;
}) {
  return (
    <section className="panel">
      <h2>QR atelier</h2>
      {share.code && <p>Code atelier <strong>{share.code}</strong></p>}
      {share.warning && <Notice error>{share.warning}</Notice>}
      {share.configured && <p>URL publique configurée : {share.configured}</p>}
      {share.url ? (
        <>
          <p>
            URL du QR code : <a href={share.url}>{share.url}</a>
          </p>
          {published && !archived ? (
            <WorkshopQR key={share.url} url={share.url} name={name} />
          ) : (
            <Notice>
              {archived
                ? "Atelier archivé : accès suspendu."
                : "Publiez le jeu pour ouvrir les inscriptions."}
            </Notice>
          )}
        </>
      ) : (
        <Notice>
          Aucune URL accessible aux téléphones. Connectez le serveur au Wi-Fi ou
          configurez PUBLIC_APP_URL.
        </Notice>
      )}
    </section>
  );
}
