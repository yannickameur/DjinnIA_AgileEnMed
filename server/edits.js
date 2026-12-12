import { getLineInfo, parse as parseJs, tokenizer } from "acorn";
import { parse as parseHtml } from "parse5";
import { editOutputTokens, editPrompt, estimatedTokens, maxHtmlBytes, requiredContext } from "./prompts.js";

export const maxEditSteps = 3;
const blockSize = 3600;

export function wishSteps(wish) {
  const sections = wish.split(/(?:^|\n)\s*\d+[.)][ \t]+/).slice(1).map(step => step.trim());
  return sections.length >= 2 && sections.length <= maxEditSteps ? sections : [""];
}

function scripts(html) {
  const pending = [parseHtml(html, { sourceCodeLocationInfo: true })];
  const result = [];
  while (pending.length) {
    const node = pending.pop();
    for (const child of node.childNodes ?? []) pending.push(child);
    const loc = node.sourceCodeLocation;
    if (node.tagName !== "script" || !loc?.startTag || !loc.endTag) continue;
    const type = node.attrs.find(({ name }) => name === "type")?.value.trim().toLowerCase();
    if (type && !/^(?:module|(?:text|application)\/(?:java|ecma)script)$/.test(type)) continue;
    const start = loc.startTag.endOffset, end = loc.endTag.startOffset;
    result.push({ start, end, sourceType: type === "module" ? "module" : "script" });
  }
  return result.sort((a, b) => a.start - b.start);
}

const statements = (html, { start, end, sourceType }) =>
  parseJs(html.slice(start, end), { ecmaVersion: "latest", sourceType }).body;

export function verifyScriptSyntax(html) {
  for (const script of scripts(html)) statements(html, script);
}

export function scriptSyntaxIssue(html) {
  for (const [index, script] of scripts(html).entries()) {
    try { statements(html, script); } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      const offset = script.start + error.pos;
      const { line, column } = getLineInfo(html, offset);
      let kind = [
        [/^Unterminated string/i, "unterminated_string"],
        [/^Unterminated template/i, "unterminated_template"],
        [/^Unterminated comment/i, "unterminated_comment"],
        [/^Identifier .* already been declared/i, "duplicate_declaration"],
        [/^Unexpected token/i, "unexpected_token"],
      ].find(([pattern]) => pattern.test(error.message))?.[1] ?? "syntax_error";
      if (offset === script.end && kind === "unexpected_token") {
        const open = [];
        for (const token of tokenizer(html.slice(script.start, script.end), { ecmaVersion: "latest" })) {
          const label = token.type.label;
          if (["{", "${", "(", "["].includes(label)) open.push(label);
          if (["}", ")", "]"].includes(label)) open.pop();
        }
        kind = ({ "{": "unclosed_brace", "${": "unclosed_template_expression",
          "(": "unclosed_parenthesis", "[": "unclosed_bracket" })[open.at(-1)] ?? "unexpected_end";
      }
      return { script: index + 1, line, column: column + 1, kind, message: error.message.slice(0, 180),
        scriptStart: script.start, scriptEnd: script.end, offset };
    }
  }
  return null;
}

function syntaxRepair(html, reference, issue) {
  const { scriptStart, scriptEnd, offset, script, line, column, kind, message } = issue;
  let start = 0, end = html.length, oldEnd = reference?.length ?? 0;
  if (reference) {
    while (start < end && start < oldEnd && html[start] === reference[start]) start++;
    while (end > start && oldEnd > start && html[end - 1] === reference[oldEnd - 1]) {
      end--;
      oldEnd--;
    }
  }
  const nearChange = reference && start >= scriptStart && end <= scriptEnd && end - start <= 2600 &&
    (offset === scriptEnd || (offset >= start - 300 && offset <= end + 300));
  const left = nearChange ? start : offset;
  const right = nearChange ? end : offset;
  const from = Math.max(scriptStart, html.lastIndexOf("\n", Math.max(scriptStart, left - 1400)) + 1, left - 2000);
  const newline = html.indexOf("\n", Math.min(scriptEnd, right + 1400));
  const to = Math.min(scriptEnd, newline < 0 ? scriptEnd : newline, right + 2000);
  const code = html.slice(from, to);
  const location = getLineInfo(html, from);
  const referenceEnd = end <= to && start >= from ? to + oldEnd - end : null;
  return {
    block: { id: "b0", start: from, code, names: "", kind: "js" },
    diagnostic: { script, line, column, kind, message, fragmentLine: location.line,
      ...(nearChange && referenceEnd !== null && { validSource: reference.slice(from, referenceEnd) }) },
  };
}

function sourceBlocks(html) {
  const blocks = [];
  function add(start, end, names, kind) {
    while (start < end) {
      let cut = end;
      if (end - start > blockSize * 2) {
        const newline = html.lastIndexOf("\n", start + blockSize);
        cut = newline > start + blockSize / 2 ? newline + 1 : start + blockSize;
        if (/[\uDC00-\uDFFF]/u.test(html[cut])) cut--;
      }
      const code = html.slice(start, cut);
      if (code.trim()) blocks.push({ id: "b" + blocks.length, start, code, names, kind });
      start = cut;
    }
  }
  let end = 0;
  for (const script of scripts(html)) {
    add(end, script.start, "", "html");
    let nodes;
    try { nodes = statements(html, script); } catch { nodes = []; }
    let start = script.start;
    let names = [];
    for (const node of nodes) {
      if (script.start + node.end - start > blockSize && script.start + node.start > start && names.length) {
        add(start, script.start + node.start, names.join(", "), "js");
        start = script.start + node.start;
        names = [];
      }
      if (node.id?.name) names.push(node.id.name);
      for (const { id } of node.declarations ?? []) if (id.name) names.push(id.name);
    }
    add(start, script.end, names.join(", "), "js");
    end = script.end;
  }
  add(end, html.length, "", "html");
  return blocks;
}

function terms(text) {
  return new Set(text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").match(/[a-z][a-z\d]{3,}/g));
}

export function prepareEdit(operation, html, wish, originalWish, step, context, stepNumber = 1, stepCount = 1, reference, feedback = "", maxTokens = editOutputTokens) {
  const body = { wish, originalWish, ...(step && { step, stepNumber, stepCount }), ...(feedback && { feedback }) };
  const visible = ({ id, names, code }) => ({
    id, ...(names && { names }), code: code.split("\n").map((line, i) => (i + 1) + "|" + line).join("\n"),
  });
  const issue = operation === "REPAIR" && scriptSyntaxIssue(html);
  if (issue) {
    const { block, diagnostic } = syntaxRepair(html, reference, issue);
    const prompt = editPrompt(operation, { ...body, diagnostic, blocks: [visible(block)] });
    if (requiredContext(prompt, maxTokens) <= context) return { prompt, blocks: [block], omitted: 0 };
    return { prompt, blocks: [], omitted: 1 };
  }
  const blocks = sourceBlocks(html);
  let prompt = editPrompt(operation, { ...body, blocks: blocks.map(visible) });
  if (requiredContext(prompt, maxTokens) <= context) return { prompt, blocks, omitted: 0 };

  const wanted = terms(step || originalWish || wish);
  const requestedBlocks = new Set(step?.match(/\bb\d+\b/g));
  const ranked = blocks.map(block => {
    const words = terms(block.names + " " + block.code);
    const score = [...wanted].filter(word => words.has(word)).length;
    return { block, score: 4 * score + Number(block.kind === "js") + 100 * Number(requestedBlocks.has(block.id)) };
  }).sort((a, b) => b.score - a.score);
  const index = blocks.map(({ id, names, kind }) => id + " " + (names || kind).slice(0, 100)).join("\n");
  const outline = index.length <= 4000 ? index : index.slice(0, index.lastIndexOf("\n", 4000)) +
    "\nOutline shortened. Total source blocks: " + blocks.length;
  const selected = new Set();
  let remaining = context - requiredContext(editPrompt(operation, { ...body, outline, blocks: [] }), maxTokens);
  for (const { block } of ranked) {
    const cost = estimatedTokens(JSON.stringify(visible(block))) + 4;
    if (cost <= remaining) {
      selected.add(block);
      remaining -= cost;
    }
  }
  const scope = blocks.filter(block => selected.has(block));
  prompt = editPrompt(operation, { ...body, outline, blocks: scope.map(visible) });
  return { prompt, blocks: scope, omitted: blocks.length - scope.length };
}

export function applyEdits(html, blocks, output) {
  const invalid = (reason) => Error("invalid_edit", { cause: reason });
  if (Buffer.byteLength(output) > 96 * 1024) throw invalid("patch_size");
  const { edits, next } = JSON.parse(output) ?? {};
  if (!Array.isArray(edits) || edits.length > 32 || typeof next !== "string" || next.length > 1000 ||
      (!edits.length && !next.trim())) throw invalid("patch_shape");
  const byId = new Map(blocks.map(block => [block.id, block]));
  const ranges = edits.map(edit => {
    const block = byId.get(edit?.block);
    let { find } = edit ?? {};
    const replace = edit?.replace;
    if (!block || typeof find !== "string" || !find.trim() || typeof replace !== "string")
      throw invalid("patch_shape");
    const address = /^@(\d+)(?:-(\d+))?$/.exec(find);
    let at;
    if (address) {
      const first = Number(address[1]), last = Number(address[2] ?? address[1]);
      const lines = block.code.split("\n");
      if (first < 1 || first > last || last > lines.length) throw invalid("anchor_range");
      find = lines.slice(first - 1, last).join("\n");
      at = first === 1 ? 0 : lines.slice(0, first - 1).join("\n").length + 1;
    } else {
      at = block.code.indexOf(find);
      if (at < 0 || block.code.indexOf(find, at + 1) >= 0) throw invalid("anchor_text");
    }
    if (find === replace || !find.trim()) throw invalid("anchor_empty");
    return { start: block.start + at, end: block.start + at + find.length, replace };
  }).sort((a, b) => a.start - b.start);
  let end = 0;
  const pieces = [];
  for (const range of ranges) {
    if (range.start < end) throw invalid("anchor_overlap");
    pieces.push(html.slice(end, range.start), range.replace);
    end = range.end;
  }
  const updated = pieces.join("") + html.slice(end);
  if (Buffer.byteLength(updated) > maxHtmlBytes) throw invalid("html_size");
  return { html: updated, next: next.trim(), applied: ranges.length };
}
