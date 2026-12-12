// Controlled MOCK markup only. Stored snapshots are never rewritten.
export function mockInfo(html) {
  const block = html.match(
    /<!-- DJINNIA MOCK START -->[\s\S]*?<!-- DJINNIA MOCK END -->/,
  )?.[0];
  if (!block) return null;
  const found = block.match(
    /MOCK · V(\d+) · (Nuit étoilée|Forêt magique|Planète violette)/,
  );
  return found ? { version: Number(found[1]), label: found[0] } : null;
}
export function presentGame(html) {
  const info = mockInfo(html);
  if (!info) return html;
  return html.replace(
    /<!-- DJINNIA MOCK START -->[\s\S]*?<!-- DJINNIA MOCK END -->/,
    (block) =>
      block.replace(
        /<aside id="djinnia-mock-version"[\s\S]*?<\/aside>/,
        `<meta id="djinnia-mock-version" name="djinnia-mock" content="${info.label}">`,
      ),
  );
}
export const escapeBridge = `<script>addEventListener('keydown',function(e){if(e.key==='Escape')parent.postMessage({type:'djinnia:escape'},'*')},true);</script>`;

export function withGamePrelude(html, prelude) {
  const document = presentGame(html);
  const leadingMarkup = /^(?:\s|<!--[\s\S]*?-->)*(?:<!doctype[^>]*>)?(?:\s|<!--[\s\S]*?-->)*/i;
  const root = /^<html(?=[\s>])(?:[^"'<>]|"[^"]*"|'[^']*')*>(?:\s|<!--[\s\S]*?-->)*/i;
  const head = /^<head(?=[\s>])(?:[^"'<>]|"[^"]*"|'[^']*')*>/i;
  let position = 0;
  for (const tag of [leadingMarkup, root, head])
    position += document.slice(position).match(tag)?.[0].length ?? 0;
  return document.slice(0, position) + prelude + document.slice(position);
}
