import { readFileSync } from "node:fs";
import { escapeBridge, withGamePrelude } from "../shared/presentation.js";
import { maxHtmlBytes } from "./prompts.js";

const template = readFileSync(new URL("./final.html", import.meta.url), "utf8");
export const maxFinalTeams = 20;
const themes = ["espace", "foret", "ocean", "aurore"];
const childPolicy = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; form-action 'none'; base-uri 'none'">`;
const embed = html => Buffer.from(withGamePrelude(
  "<!doctype html>" + html.replace(/^\s*<!doctype[^>]*>/i, ""), childPolicy + escapeBridge,
)).toString("base64");
const scriptData = value => JSON.stringify(value).replaceAll("<", "\\u003c");

export function readFusion(value) {
  if (value?.status === "incompatible" && value.html === "" && value.title === "" &&
      typeof value.reason === "string" && value.reason.trim() && value.reason.length <= 500)
    return { reason: value.reason.trim() };
  if (value?.status !== "merged" || typeof value.title !== "string" || !value.title.trim() ||
      value.title.length > 100 || typeof value.html !== "string" || value.reason !== "")
    throw Error("Réponse de fusion invalide");
  return { title: value.title.trim(), html: value.html };
}

export function mergedDocument({ title, html }, names) {
  return `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
${childPolicy}<title>Grand final · Fusion</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#14172c;color:#fff;font:1rem/1.35 system-ui,sans-serif;min-height:100dvh;display:flex;flex-direction:column}
header{display:flex;align-items:center;flex-wrap:wrap;gap:.35rem 1rem;padding:.45rem .7rem}h1,p{margin:0;overflow-wrap:anywhere}h1{font-size:1.1rem;color:#ffd381}
button{align-self:flex-start;margin:.7rem;min-height:44px;border:0;border-radius:.5rem;padding:.5rem 1rem;font:inherit;color:#14172c;background:#ffd381;cursor:pointer}
iframe{width:100%;min-height:300px;flex:1;border:0;background:#101227}
</style></head><body><header><h1 id="title"></h1><p id="credits"></p></header>
<button id="start">Jouer au jeu fusionné</button>
<script id="data" type="application/json">${scriptData({ title, names, document: embed(html) })}</script>
<script>
const game=JSON.parse(document.getElementById('data').textContent);
document.title=document.getElementById('title').textContent=game.title;
document.getElementById('credits').textContent='Créé avec '+game.names.join(' · ');
const frame=document.createElement('iframe');
frame.title='Jeu fusionné';
frame.setAttribute('sandbox','allow-scripts');
const start=document.getElementById('start');
start.onclick=()=>{
  frame.srcdoc=new TextDecoder().decode(Uint8Array.from(atob(game.document),character=>character.charCodeAt(0)));
  start.replaceWith(frame);
  frame.focus();
};
addEventListener('message',event=>{if(event.source===frame.contentWindow&&event.data?.type==='djinnia:escape')parent.postMessage({type:'djinnia:escape'},'*')});
</script></body></html>`;
}

export function readNarrative(text, count) {
  const value = JSON.parse(text);
  const line = (text, max) => typeof text === "string" && text.trim().length > 0 && text.length <= max;
  if (!value || !line(value.title, 100) || !line(value.intro, 650) || !line(value.end, 650) ||
      !themes.includes(value.theme) || !Array.isArray(value.transitions) || value.transitions.length !== count - 1 ||
      !value.transitions.every(text => line(text, 280))) throw Error("Narration invalide");
  const { title, intro, end, theme, transitions } = value;
  return { title, intro, end, theme, transitions };
}

export function mockNarrative({ levels, wish, previous }) {
  return {
    title: previous ? "Le Grand final · Nouvelle édition" : "La traversée des mondes",
    intro: wish ? "Votre mission. " + wish : "Les équipes ont préparé des mondes à explorer. Lancez-vous et relevez leurs défis.",
    transitions: levels.slice(1).map(({ name }) => "Prochaine étape. Le monde de " + name + " vous attend."),
    end: "Vous avez traversé tous les mondes. Bravo aux joueuses, aux joueurs et aux équipes qui les ont imaginés !",
    theme: "espace",
  };
}

export function assemble(narrative, sources) {
  const levels = sources.map(({ name, html }) => ({ name, document: embed(html) }));
  const data = scriptData({ ...narrative, levels });
  const html = template.replace("<!-- narrative -->", () => '<script id="adventure" type="application/json">' + data + "</script>");
  // Base64 expansion for the workshop's full roster, plus the shell and bounded narrative.
  const maximum = maxFinalTeams * Math.ceil((maxHtmlBytes + Buffer.byteLength(childPolicy + escapeBridge) + 15) / 3) * 4 +
    Buffer.byteLength(template) + 100_000;
  if (Buffer.byteLength(html) > maximum) throw RangeError("Le fichier du Grand final dépasse la capacité d’assemblage.");
  return html;
}

export function finalFilename(title) {
  const slug = title.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").slice(0, 62).replace(/^-|-$/g, "");
  return "grand-final" + (slug ? "-" + slug : "") + ".html";
}
