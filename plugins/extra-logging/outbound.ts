/**
 * Een POST naar een adres dat een beheerder invult, met dezelfde adrescontrole als Tailr Core: elk
 * gevonden adres van de host is openbaar, of staat op OUTBOUND_ALLOWED_HOSTS van de server. Anders dan
 * Tailr Core bij zijn eigen webhooks mag een openbaar adres hier ook http zijn; dat is onversleuteld. De plugin-API heeft hier geen hulpmiddel voor. We verbinden alleen met de gecontroleerde
 * adressen en volgen geen doorverwijzing.
 */
import { lookup } from "node:dns/promises";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { BlockList, isIP } from "node:net";

const family = (address: string) => (isIP(address) === 6 ? "ipv6" : "ipv4");

const INTERNAL = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
  ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as [string, number][]) {
  INTERNAL.addSubnet(net, bits, "ipv4");
  // Hetzelfde IPv4-adres in een IPv6-adres (IPv4-in-IPv6 en NAT64)
  for (const prefix of ["::ffff:", "64:ff9b::"]) INTERNAL.addSubnet(`${prefix}${net}`, 96 + bits, "ipv6");
}
for (const [net, bits] of [
  ["::", 96], ["64:ff9b:1::", 48], ["100::", 64], ["2001::", 32], ["2001:db8::", 32], ["2002::", 16], ["fc00::", 7], ["fe80::", 10], ["fec0::", 10], ["ff00::", 8],
] as [string, number][]) INTERNAL.addSubnet(net, bits, "ipv6");

/** Openbaar, of door de serverbeheerder toegestaan: een hostnaam, *.domein, adres of reeks */
export function isAllowed(host: string, address: string, allow = process.env.OUTBOUND_ALLOWED_HOSTS ?? ""): boolean {
  const plain = address.replace(/%.*$/, "");
  if (!isIP(plain)) return false;
  if (!INTERNAL.check(plain, family(plain))) return true;
  const name = host.toLowerCase();
  return allow.toLowerCase().split(/[\s,]+/).filter(Boolean).some((entry) => {
    if (entry.startsWith("*.")) return name.endsWith(entry.slice(1)) && name.length > entry.length - 1;
    const [base, bits] = entry.split("/");
    const net = base.replace(/^\[|\]$/g, "");
    if (!isIP(net)) return entry === name;
    const size = bits === undefined ? (isIP(net) === 6 ? 128 : 32) : Number(bits);
    if (!Number.isInteger(size) || size < 0 || size > (isIP(net) === 6 ? 128 : 32)) return false;
    const range = new BlockList();
    range.addSubnet(net, size, family(net));
    return range.check(plain, family(plain));
  });
}

type Find = (host: string, options: { all: true; verbatim: true }) => Promise<{ address: string; family: number }[]>;

/** Geeft de HTTP-status; gooit een fout als het adres niet mag of er geen antwoord komt. */
export async function post(address: string, headers: Record<string, string>, body: string, timeoutMs: number, find: Find = lookup as Find): Promise<number> {
  const signal = AbortSignal.timeout(timeoutMs);
  // Het opzoeken van de naam is niet af te breken; daarom wint de tijd van de hele poging
  const expired = new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(new Error("no answer in time")), { once: true }));
  return Promise.race([attempt(address, headers, body, signal, find), expired]);
}

async function attempt(address: string, headers: Record<string, string>, body: string, signal: AbortSignal, find: Find): Promise<number> {
  const url = new URL(address);
  if (url.username || url.password) throw new Error("the address must not contain a user name or password");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const found = isIP(host) ? [{ address: host, family: isIP(host) }] : await find(host, { all: true, verbatim: true });
  if (!found.length || !found.every((a) => isAllowed(host, a.address))) {
    throw new Error("this is an internal address; the server administrator can allow it with OUTBOUND_ALLOWED_HOSTS");
  }
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const req = (url.protocol === "https:" ? httpsRequest : httpRequest)(url, {
      method: "POST",
      agent: false,
      headers: { ...headers, "content-length": Buffer.byteLength(body) },
      signal,
      // Alleen de gecontroleerde adressen, zonder de naam nog een keer op te zoeken
      lookup: (_host: string, options: { all?: boolean }, done: (...args: any[]) => void) => (options.all ? done(null, found) : done(null, found[0].address, found[0].family)),
    } as never, (res) => {
      res.on("error", () => undefined);
      res.resume();
      resolve(res.statusCode ?? 0);
    });
    req.on("error", (e) => reject(e));
    req.end(body);
  });
}
