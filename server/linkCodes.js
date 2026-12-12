import { randomInt } from "node:crypto";
import { isLinkCode, linkCodeAlphabet } from "../shared/linkCodes.js";

export function addLinkCode(db, kind, id) {
  const insert = db.prepare("INSERT INTO public_links(code,kind,resource) VALUES(?,?,?) ON CONFLICT(code) DO NOTHING");
  // Walk the entire code space from a random start if collisions occur.
  const radix = linkCodeAlphabet.length;
  const capacity = radix ** 4;
  const start = randomInt(capacity);
  for (let i = 0; i < capacity; i++) {
    let value = (start + i) % capacity;
    let code = "";
    for (let digit = 0; digit < 4; digit++) {
      code = linkCodeAlphabet[value % radix] + code;
      value = Math.floor(value / radix);
    }
    if (insert.run(code, kind, id).changes) return code;
  }
  throw new RangeError("Tous les codes de partage sont attribués.");
}

export function linkCode(db, kind, id) {
  return db.prepare("SELECT code FROM public_links WHERE kind=? AND resource=?").get(kind, id)?.code ?? null;
}

export function resolveLink(db, kind, reference) {
  if (!isLinkCode(reference)) return reference;
  return db.prepare("SELECT resource FROM public_links WHERE kind=? AND code=?")
    .get(kind, reference.toUpperCase())?.resource ?? reference;
}
