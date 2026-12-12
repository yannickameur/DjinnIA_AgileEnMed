import { readFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
export function privateIPv4(ip) {
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) return false;
  const n = ip.split(".").map(Number);
  return (
    n.length === 4 &&
    n.every((x) => Number.isInteger(x) && x >= 0 && x <= 255) &&
    (n[0] === 10 ||
      (n[0] === 172 && n[1] >= 16 && n[1] <= 31) ||
      (n[0] === 192 && n[1] === 168))
  );
}
export function lanAddresses(interfaces = networkInterfaces()) {
  const result = [];
  for (const [name, entries] of Object.entries(interfaces)) {
    if (
      /^(lo\d*|docker.*|br-.*|br\d+|vEthernet.*|VMware.*|veth.*|virbr.*|vbox.*|vmnet.*|cni.*|flannel.*|podman.*|tun\d*|tap\d*|utun.*|wg\d*|tailscale.*|zt.*|dummy.*)$/i.test(
        name,
      )
    )
      continue;
    for (const a of entries || [])
      if (
        (a.family === "IPv4" || a.family === 4) &&
        !a.internal &&
        privateIPv4(a.address) &&
        !result.some((v) => v.address === a.address)
      )
        result.push({ name, address: a.address });
  }
  return result.sort((a, b) => a.address.localeCompare(b.address));
}
export function validatedPublicURL(value) {
  if (!value) return null;
  try {
    const u = new URL(value);
    if (
      u.username ||
      u.password ||
      u.search ||
      u.hash ||
      u.pathname !== "/" ||
      !["https:", "http:"].includes(u.protocol)
    )
      return null;
    const host = u.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host.endsWith(".localhost") ||
      host === "[::1]" ||
      host === "[::]" ||
      /^\[fe[89ab]/i.test(host) ||
      host === "0.0.0.0" ||
      /^127\./.test(host) ||
      /^169\.254\./.test(host)
    )
      return null;
    if (u.protocol !== "https:" && !privateIPv4(host)) return null;
    return u.origin;
  } catch {
    return null;
  }
}
export function defaultRouteInterfaces(table) {
  const routes = table
    .trim()
    .split(/\r?\n/)
    .slice(1)
    .map((line) => line.trim().split(/\s+/))
    .filter(
      (c) =>
        c[1] === "00000000" &&
        c[7] === "00000000" &&
        parseInt(c[3], 16) & 1 &&
        Number.isFinite(Number(c[6])),
    );
  if (!routes.length) return [];
  const metric = Math.min(...routes.map((c) => Number(c[6])));
  return [
    ...new Set(routes.filter((c) => Number(c[6]) === metric).map((c) => c[0])),
  ];
}
function systemDefaultRoutes() {
  try {
    return defaultRouteInterfaces(readFileSync("/proc/net/route", "utf8"));
  } catch {
    return [];
  }
}
export function discoverNetwork({
  interfaces,
  port = 3000,
  publicURL,
  blockedValues = [],
  defaultInterfaces = interfaces === undefined ? systemDefaultRoutes() : [],
} = {}) {
  const addresses = lanAddresses(interfaces),
    configured = blockedValues.some(
      (value) => value && publicURL?.includes(value),
    )
      ? null
      : validatedPublicURL(publicURL);
  const preferred = addresses.filter((a) => defaultInterfaces.includes(a.name));
  const selected =
    preferred.length === 1
      ? preferred[0]
      : addresses.length === 1
        ? addresses[0]
        : null;
  const auto =
    configured || (selected ? `http://${selected.address}:${port}` : null);
  return {
    options: addresses.map((a) => ({
      ...a,
      url: `http://${a.address}:${port}`,
    })),
    configured,
    auto,
    warning:
      publicURL && !configured
        ? "PUBLIC_APP_URL invalide : une origine partageable sans secret est nécessaire."
        : !auto
          ? addresses.length
            ? "Adresse LAN incertaine : aucune interface unique associée à la route par défaut. Vérifiez le réseau du serveur."
            : "Aucune adresse IPv4 LAN utilisable. Connectez le serveur au réseau local ou configurez une URL publique HTTPS."
          : null,
  };
}
