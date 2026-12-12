const source = code => code.replace(/^\d+\|/gm, "");

// Adapt legacy fake documents to the structured protocol. Oversized sources expose only editable excerpts.
export function outputFor(input, html) {
  if (!input.blocks) return html;
  const edits = input.outline
    ? input.blocks.filter(({ code }) => source(code).includes("<p>Jeu jouable</p>")).map(({ id }) => ({
      block: id, find: "<p>Jeu jouable</p>", replace: html.split("<body>")[1].split("</body>")[0],
    }))
    : input.blocks.map(({ id, code }, i) => ({ block: id, find: source(code), replace: i ? "" : html }));
  return JSON.stringify({ edits, next: "" });
}

export function asDocumentRequest({ blocks, outline, ...input }) {
  return blocks ? { ...input, html: blocks.map(({ code }) => source(code)).join("") } : input;
}
