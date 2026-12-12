import { isLinkCode } from "../shared/linkCodes.js";

export const workshopPath = (id: string) =>
  isLinkCode(id) ? "/" + id.toUpperCase() : "/session/" + encodeURIComponent(id);
export const galleryPath = (session: string) =>
  workshopPath(session) + (isLinkCode(session) ? "/g" : "/galerie");
export const finalPath = (session: string) =>
  workshopPath(session) + (isLinkCode(session) ? "/f" : "/grand-final");
export const teamPath = (session: string, team: string) =>
  workshopPath(session) + (isLinkCode(session) ? "/e/" : "/equipe/") + encodeURIComponent(team);
export const gamePath = (game: string) => "/play/" + encodeURIComponent(game);

export function readTeamCredential(session: string): { id: string; token: string } | null {
  try {
    const saved = JSON.parse(localStorage.getItem("team:" + session) || "null");
    return saved && typeof saved.id === "string" && typeof saved.token === "string"
      ? saved
      : null;
  } catch {
    return null;
  }
}
