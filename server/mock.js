import { maxHtmlBytes } from "./prompts.js";

// Pure rendering: identical initial HTML + version + wish produces identical bytes.
// Never execute or rewrite the game's scripts. Restore uses stored HTML, not this renderer.
const themes = [
  { name: "Nuit étoilée", background: "#101b36", accent: "#94e8df", size: 48 },
  { name: "Forêt magique", background: "#123d2a", accent: "#b8ff73", size: 60 },
  {
    name: "Planète violette",
    background: "#381653",
    accent: "#ffd175",
    size: 72,
  },
];
const escape = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
export function renderMock(initialHtml, version, wish = "Jeu initial") {
  if (!Number.isSafeInteger(version) || version < 1)
    throw new Error("Invalid mock version");
  const theme = themes[(version - 1) % themes.length];
  const source = initialHtml.replace(
    /<!-- DJINNIA MOCK START -->[\s\S]*?<!-- DJINNIA MOCK END -->/g,
    "",
  );
  const decoration = `<!-- DJINNIA MOCK START -->
<style>
body { background: ${theme.background} !important; color: #ffffff !important; }
#star { font-size: ${theme.size}px !important; border: 2px solid ${theme.accent} !important; border-radius: 50% !important; background: ${theme.background} !important; }
</style>
<meta id="djinnia-mock-version" name="djinnia-mock" content="MOCK · V${version} · ${theme.name}">
<meta name="djinnia-mock-wish" content="${escape(wish)}">
<!-- DJINNIA MOCK END -->`;
  // Keep the entire game within the source limit, even when it leaves no room for metadata.
  return Buffer.byteLength(source) + Buffer.byteLength(decoration) > maxHtmlBytes
    ? source
    : source.replace(/(?:<\/body\s*>\s*)?<\/html\s*>\s*$/i, ending => decoration + ending);
}
