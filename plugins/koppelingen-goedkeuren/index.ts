/**
 * Koppelingen goedkeuren (#113).
 *
 * Maakt iemand via de AI een koppeling, connector of Git-bron aan, dan gebeurt dat niet direct:
 * het verzoek wacht op goedkeuring van een beheerder (standaard een andere beheerder dan de
 * aanvrager). Na goedkeuren voert de plugin het verzoek alsnog uit namens de aanvrager.
 *
 * Een koppeling via de AI (direct of met het stappenplan) maakt Tailr Core nooit zelf aan: de AI
 * krijgt een invullink. Die wordt daarom vooraf goedgekeurd: daarna mag de aanvrager 24 uur die
 * connector opzetten, en vraagt hij zijn AI-tool opnieuw.
 *
 * Instelling "altijd": ook wat beheerders in de beheeromgeving doen, moet worden goedgekeurd.
 *
 * Sinds 2.3.0: geeft Tailr Core bij het uitvoeren een invullink (een koppeling uit de beheeromgeving,
 * of een nieuwe versie die eerst nieuwe instellingen vraagt), dan is die voor de aanvrager: alleen die
 * kan hem openen. De goedkeurder krijgt uitleg, de aanvrager een knop op het Beheeroverzicht en op het
 * scherm van de plugin. De link staat alleen in het geheugen en in het antwoord op die knop.
 *
 * Sinds 2.0.0 staan de verzoeken in Te bevestigen van Tailr Core (api.pending, #125): dezelfde lijst
 * en teller als de beheeracties van de AI. Tailr Core mailt de goedkeurders; Bevestigen en Afwijzen
 * komen terug in onDecide hieronder.
 *
 * Sinds 2.2.0 (plugin-API 1.8) staan de instellingen op de instellingenpagina van de kern
 * (api.settings.define), elk veld onder een eigen sleutel. Het eigen scherm toont nog hoe het nu
 * staat en verwijst naar Te bevestigen. Wie mag goedkeuren is geen instelling meer (tailr-core #298:
 * plugins regelen geen toegang in hun instellingen): alle beheerders, zoals Te bevestigen dat doet.
 */
import { createHash } from "node:crypto";
import type { PluginApi, PluginPrincipal, SlotContent } from "@tailr/plugin";

type Kind = "connection" | "connector" | "connector-connect" | "connector-update" | "source" | "source-update" | "setup";

interface Config {
  /** "ai": alleen wat via de AI komt; "always": ook de beheeromgeving */
  scope: "ai" | "always";
  /** Mag de aanvrager zijn eigen verzoek goedkeuren? (handig met één beheerder) */
  allowSelf: boolean;
}
const DEFAULTS: Config = { scope: "ai", allowSelf: false };
const FIELDS = Object.keys(DEFAULTS) as (keyof Config)[];
const SETUP_GRANT_HOURS = 24;

const LABEL: Record<Kind, string> = {
  connection: "Nieuwe koppeling",
  connector: "Connector opslaan",
  "connector-connect": "Connector opslaan en koppelen",
  "connector-update": "Connector bijwerken",
  source: "Git-bron toevoegen",
  "source-update": "Git-bron wijzigen",
  setup: "Koppeling opzetten (stappenplan)",
};
const LABEL_EN: Record<Kind, string> = {
  connection: "New connection",
  connector: "Save connector",
  "connector-connect": "Save connector and connect",
  "connector-update": "Update connector",
  source: "Add Git source",
  "source-update": "Change Git source",
  setup: "Set up connection (guide)",
};

/** Teksten voor het scherm (api.texts): sleutel = de Engelse tekst in web/index.html */
const TEXTS_NL: Record<string, string> = {
  "The setup page has expired. Make the request again if you still need it.": "De invulpagina is verlopen. Doe het verzoek opnieuw als je het nog nodig hebt.",
  "This is already done.": "Dit is al klaar.",
  "{reason}. Make the request again if you still need it.": "{reason}. Doe het verzoek opnieuw als je het nog nodig hebt.",
  "{reason}. Try again later.": "{reason}. Probeer het later opnieuw.",
  "This request is finished or expired. Make the request again if you still need it.": "Dit verzoek is afgerond of verlopen. Doe het opnieuw als je het nog nodig hebt.",
  "Approve connections": "Koppelingen goedkeuren",
  "New connections, connectors and Git sources made through the AI wait for approval by an administrator. After approval, Tailr Core carries out the request on behalf of the requester. You approve a connection through the AI in advance: the requester may then set up that connector for 24 hours and asks their AI tool again.": "Nieuwe koppelingen, connectors en Git-bronnen die via de AI worden gemaakt, wachten op goedkeuring van een beheerder. Na goedkeuren voert Tailr Core het verzoek uit namens de aanvrager. Een koppeling via de AI keur je vooraf goed: de aanvrager mag die connector dan 24 uur opzetten en vraagt zijn AI-tool opnieuw.",
  "Finish yourself": "Zelf afmaken",
  "These requests of yours have been approved. Fill in what is still needed on the setup page. Only you can open that page.": "Deze verzoeken van jou zijn goedgekeurd. Vul op de invulpagina in wat nog nodig is. Alleen jij kunt die pagina openen.",
  "Requests": "Verzoeken",
  "Go to To confirm": "Naar Te bevestigen",
  "The requests are listed with the rest under To confirm, with From: Approve connections. You confirm or reject them there.": "De verzoeken staan bij de rest in Te bevestigen, met Van: Koppelingen goedkeuren. Daar bevestig je ze of wijs je ze af.",
  "Current situation": "Hoe het nu staat",
  "Loading…": "Laden…",
  "Everything waits for approval, also what administrators do in the admin environment.": "Alles wacht op goedkeuring, ook wat beheerders in de beheeromgeving doen.",
  "Only what comes through the AI waits for approval.": "Alleen wat via de AI komt, wacht op goedkeuring.",
  "All administrators can approve.": "Alle beheerders kunnen goedkeuren.",
  "The requester may approve their own request.": "De aanvrager mag zijn eigen verzoek goedkeuren.",
  "The requester may not approve their own request.": "De aanvrager mag zijn eigen verzoek niet goedkeuren.",
  "Approvers get an email for each new request; the requester gets the decision by email.": "Goedkeurders krijgen een mail bij een nieuw verzoek; de aanvrager hoort de beslissing per mail.",
  "No mail server has been set up: approvers only see new requests under To confirm.": "Er is geen mailserver ingesteld: goedkeurders zien nieuwe verzoeken alleen in Te bevestigen.",
  "Note: there is only one administrator. Allow the requester to approve their own requests, or add an administrator.": "Let op: er is maar één beheerder. Zet aan dat de aanvrager zelf mag goedkeuren, of voeg een beheerder toe.",
  "Open setup page": "Invulpagina openen",
  "(possible until {date})": "(kan tot {date})",
};

type Obj = Record<string, unknown>;
const obj = (value: unknown): Obj => (value && typeof value === "object" && !Array.isArray(value) ? (value as Obj) : {});
const objects = (value: unknown): Obj[] => (Array.isArray(value) ? value.map(obj) : []);

const UPLOAD = "/api/admin/adapters/upload";
/** Verder met een stappenplan: dat maakt nieuwe invullinks */
const GUIDE_STEP = /^\/api\/admin\/setup-guides\/([^/]+)\/(?:next|resume)$/;

/** Welke beheeracties bewaakt worden */
function classify(method: string, path: string, body: unknown): Kind | undefined {
  // Een bron die ergens anders heen gaat wijzen, is in feite een nieuwe bron
  if (method === "PATCH" && /^\/api\/admin\/sources\/[^/]+$/.test(path)) return ["url", "ref", "path"].some((key) => obj(body)[key] !== undefined) ? "source-update" : undefined;
  if (method !== "POST") return undefined;
  if (path === "/api/admin/connections") return "connection";
  // Met connect maakt Tailr Core ook een koppeling, via een invullink
  if (path === "/api/admin/adapters") return obj(body).connect !== undefined ? "connector-connect" : "connector";
  if (/^\/api\/admin\/connections\/[^/]+\/update-adapter$/.test(path)) return "connector-update";
  if (path === "/api/admin/sources") return "source";
  if (path === "/api/admin/setup-guides") return "setup";
  return undefined;
}

/** Onderdelen van een connector die hieronder apart staan of niets doen */
const KNOWN = new Set("$schema auth baseUrl category context description files headers homepage hosts id inbox limits maturity minCore name presentation readme readmeNl requires scripts setup tools type url variantOf variantTitle vars version webhooks connect".split(" "));

/** De SQL van een functie, in stukken die op de kaart passen; hooguit vier per functie, zodat een lange de rest niet verdringt */
function sqlRows(tool: Obj): string[] {
  const text = `${tool.name}: ${String(tool.sql).trim().replace(/\s*\n\s*/g, " ⏎ ")}`;
  const parts = text.match(/.{1,240}/gsu) ?? [];
  return parts.length > 4 ? [...parts.slice(0, 4), `… ${tool.name}: ${text.length} characters / tekens`] : parts;
}

/** Wat een connector is en mag doen, uit de connector zelf */
function describe(adapter: Obj): Obj {
  const out: Obj = {};
  if (adapter.id) out.adapterId = adapter.id;
  if (adapter.name) out.adapterName = adapter.name;
  if (adapter.version) out.version = adapter.version;
  if (adapter.type) out.type = adapter.type;
  if (adapter.baseUrl ?? adapter.url) out.baseUrl = adapter.baseUrl ?? adapter.url;
  if (Array.isArray(adapter.hosts) && adapter.hosts.length) out.hosts = adapter.hosts;
  const auth = obj(adapter.auth);
  const signIn = [auth.type, auth.authorizeUrl, auth.tokenUrl].filter(Boolean);
  if (signIn.length) out.auth = signIn;
  const label = (t: Obj) => `${t.name}${t.level ? ` (${t.level})` : ""}`;
  const tools = objects(adapter.tools).filter((t) => t.name);
  if (tools.length) out.tools = tools.map((t) => `${label(t)}${t.path || t.url ? ` ${t.method ?? "GET"} ${t.url ?? t.path}` : ""}`);
  const scripts = objects(adapter.scripts).filter((t) => t.name);
  if (scripts.length) out.scripts = scripts.map((t) => [label(t), ...objects(t.requests).map((r) => `${r.method} ${r.path}`)].join(", "));
  const calls = scripts.filter((t) => Array.isArray(t.uses) && t.uses.length);
  if (calls.length) out.uses = calls.map((t) => `${t.name}: ${(t.uses as unknown[]).join(", ")}`);
  const requires = objects(adapter.requires);
  if (requires.length) out.requires = requires.map((r) => `${r.alias}: ${r.adapter}`);
  const sql = tools.filter((t) => t.sql);
  if (sql.length) out.sql = sql.flatMap(sqlRows);
  const webhooks = objects(adapter.webhooks);
  if (webhooks.length) out.webhooks = webhooks.map((w) => String(w.name ?? "?"));
  const files = obj(adapter.files);
  if (Object.keys(files).length) out.files = Object.entries(files).map(([name, text]) => `${name} (${String(text).length})`);
  const context = adapter.context ?? files["context.md"];
  if (typeof context === "string" && context.trim()) out.context = context.trim();
  const other = Object.keys(adapter).filter((key) => !KNOWN.has(key));
  if (other.length) out.other = other;
  return out;
}

/**
 * Wat de goedkeurder te zien krijgt; nooit de waarden van instellingen of tokens. Altijd uit de velden die
 * Tailr Core zelf gebruikt: bij een connector de body, bij een koppeling eerst de meegestuurde connector.
 */
function summarize(kind: Kind, body: Obj | undefined, path: string, catalog?: Obj, connections: Obj[] = []): Obj {
  const b = body ?? {};
  const saves = kind === "connector" || kind === "connector-connect";
  const inline = saves ? b : kind === "connection" && b.adapter ? obj(b.adapter) : undefined;
  const out: Obj = {};
  if (kind === "connection" || kind === "setup") {
    if (inline) out.origin = "Sent with the request itself, not from the catalog / In het verzoek zelf meegestuurd, niet uit de catalogus";
    else if (b.adapterId) out.adapterId = b.adapterId;
  }
  const made: Obj = {};
  if (kind === "connector-connect") made.connect = "Yes, a connection is made too / Ja, er komt ook een koppeling bij";
  // De koppeling die ontstaat: bij een connector staat die in connect
  const target = saves ? obj(b.connect) : b;
  if (target.slug) made.slug = target.slug;
  if (target.name) made.name = target.name;
  const vars = Object.keys(obj(saves ? target.values : target.vars));
  if (vars.length) made.vars = vars;
  const bound = Object.entries(obj(target.bindings));
  if (bound.length) made.bindings = bound.map(([alias, id]) => {
    const found = connections.find((c) => c.id === id);
    return `${alias}: ${found ? `${found.name} (${found.slug})` : `${id} (unknown / onbekend)`}`;
  });
  // Bij een connector met koppeling staat de koppeling bovenaan: onder een lange connector valt ze niet op
  const about = inline ? describe(inline) : catalog ? describe(catalog) : {};
  Object.assign(out, ...(kind === "connector-connect" ? [made, about] : [about, made]));
  if (kind === "source" || kind === "source-update") {
    if (b.url ?? b.repo) out.repo = b.url ?? b.repo;
    if (b.ref !== undefined) out.ref = b.ref;
    if (b.path !== undefined) out.folder = b.path;
    if (kind === "source-update") out.sourceId = path.split("/")[4];
  }
  if (b.token) out.token = "(filled in / ingevuld)";
  if (kind === "connector-update") out.connectionId = path.split("/")[4];
  return out;
}

/** Namen voor de beheerder in Te bevestigen; dat toont ze zonder vertaling, daarom in beide talen */
const NAMES: Record<string, string> = {
  adapterId: "Connector", adapterName: "Connector name / Naam connector", origin: "Origin / Herkomst", version: "Version / Versie", type: "Type / Soort", baseUrl: "Address / Adres", hosts: "Hosts", auth: "Sign-in / Inloggen",
  tools: "Functions / Functies", scripts: "Functions with code / Functies met code", uses: "Code calls / Code roept aan", requires: "Needs connections / Heeft koppelingen nodig", sql: "SQL", webhooks: "Webhooks", files: "Files (characters) / Bestanden (tekens)", context: "Explanation for the AI / Uitleg voor de AI",
  other: "Unknown parts / Onbekende onderdelen", connect: "Connect / Koppelen", slug: "Short name / Korte naam", name: "Name / Naam", vars: "Settings / Instellingen", bindings: "Uses connection / Gebruikt koppeling", repo: "Repo", ref: "Branch or tag / Branch of tag", folder: "Folder / Map",
  sourceId: "Source / Bron", token: "Token", connectionId: "Connection / Koppeling", from: "Current version / Huidige versie", to: "New version / Nieuwe versie", changes: "What changes / Wat verandert",
};
/** Tailr Core bewaart per veld hooguit 1000 tekens, of 50 regels van 300 tekens. Wat niet past, wordt genoemd. */
const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 40)}… (${text.length} characters / tekens)` : text);
const rows = (list: string[]) => (list.length > 50 ? [...list.slice(0, 49), `… and ${list.length - 49} more / en nog ${list.length - 49}`] : list).map((row) => cut(row, 300));
const labelled = (summary: Obj) => Object.fromEntries(Object.entries(summary).map(([k, v]) => [NAMES[k] ?? k, Array.isArray(v) ? rows(v.map(String)) : cut(String(v), 1000)]));

const isAi = (via: string) => via === "internal" || via === "oauth";
/** Vooraf goedkeuren (recht voor 24 uur) in plaats van achteraf uitvoeren */
const isGrant = (kind: Kind, via: string) => kind === "setup" || (kind === "connection" && isAi(via));

/** Een koppeling uit de beheeromgeving, of een connector met connect: Tailr Core geeft daarvoor na goedkeuren een invullink */
const endsWithLink = (kind: Kind, via: string) => kind === "connector-connect" || (kind === "connection" && !isAi(via));

const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value ?? null)).digest("hex");

/** Waar een toestemming voor geldt: een connector uit de catalogus, of precies de meegestuurde connector */
const adapterIdOf = (body: unknown) => {
  const b = obj(body);
  return b.adapter ? `inline:${hash(b.adapter)}` : String(b.adapterId ?? "");
};

/** Wat versleuteld bij het item in Te bevestigen staat (de body kan tokens bevatten) */
interface RequestData {
  kind: Kind;
  method: string;
  path: string;
  via: string;
  body: unknown;
}

/** Een goedgekeurd verzoek dat de aanvrager zelf afmaakt op de invulpagina van Tailr Core */
interface Unfinished {
  requesterId: string;
  kind: Kind;
  subject: string;
  /** Om een nieuwe link te vragen als de oude verlopen is; zonder geheimen */
  request: { method: string; path: string; body: unknown };
  /** De invulpagina, met het token erin: nooit loggen, mailen of bewaren */
  href: string;
  /** Tot wanneer de link werkt */
  linkUntil: number;
  /** Tot wanneer de aanvrager een nieuwe link kan krijgen */
  until: number;
  renewing?: Promise<string | { error: string }>;
}

/** De invulpagina uit het antwoord van Tailr Core, als pad binnen de beheeromgeving */
function setupPage(data: unknown): { href: string; linkUntil: number } | undefined {
  const { setupUrl, expiresAt } = (data ?? {}) as { setupUrl?: unknown; expiresAt?: unknown };
  if (typeof setupUrl !== "string") return undefined;
  const url = new URL(setupUrl);
  return { href: `${url.pathname}${url.search}`, linkUntil: Date.parse(String(expiresAt)) || Date.now() };
}

/** De eigen tabel van 1.x; open verzoeken daarin gaan bij het laden naar Te bevestigen */
interface LegacyRow {
  id: string;
  requester_id: string;
  requester_name: string;
  via: string;
  kind: Kind;
  method: string;
  path: string;
  summary_json: string;
  body_hash: string;
}

/** Een fout met waarden erin: `error` blijft de hele Engelse tekst, het scherm vertaalt `errorText` met `errorValues`. */
const failure = (errorText: string, errorValues: Record<string, string | number>) => ({ error: errorText.replace(/\{(\w+)\}/g, (all, key: string) => String(errorValues[key] ?? all)), errorText, errorValues });

export function register(api: PluginApi) {
  api.migrate([
    `CREATE TABLE tp_koppelingen_goedkeuren_requests (
      id TEXT PRIMARY KEY,
      at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      requester_id TEXT NOT NULL,
      requester_name TEXT NOT NULL,
      requester_email TEXT,
      via TEXT NOT NULL,
      kind TEXT NOT NULL,
      method TEXT NOT NULL,
      path TEXT NOT NULL,
      summary_json TEXT NOT NULL,
      body_hash TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      decided_by TEXT,
      decided_by_name TEXT,
      decided_at TEXT,
      note TEXT,
      result_status INTEGER,
      result_json TEXT
    );
    CREATE TABLE tp_koppelingen_goedkeuren_grants (
      requester_id TEXT NOT NULL,
      adapter_id TEXT NOT NULL,
      request_id TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      PRIMARY KEY (requester_id, adapter_id)
    );`,
  ]);

  // Van 2.1.x: het object "config" eenmalig naar de losse sleutels, voor zover die nog leeg zijn.
  // Vóór define, want daarna geeft get voor een leeg veld de standaard.
  const legacy = api.settings.get<Partial<Config> & { approvers?: unknown }>("config");
  if (legacy && typeof legacy === "object") {
    const clean: Partial<Config> = {
      scope: legacy.scope === "ai" || legacy.scope === "always" ? legacy.scope : undefined,
      allowSelf: typeof legacy.allowSelf === "boolean" ? legacy.allowSelf : undefined,
    };
    const moved = FIELDS.filter((key) => clean[key] !== undefined && api.settings.get(key) === undefined);
    for (const key of moved) api.settings.set(key, clean[key]);
    api.settings.remove("config");
    api.log.info(`settings moved to separate keys: ${moved.join(", ") || "nothing"}`);
    if (Array.isArray(legacy.approvers) && legacy.approvers.length) api.log.warn("Only certain administrators could approve requests. That is no longer a setting: all administrators can approve new requests.");
  }

  const activeAdmins = () => api.users.list().filter((u) => u.isAdmin && !u.disabled);
  api.settings.define({
    fields: [
      {
        name: "scope",
        type: "select",
        label: { en: "What waits for approval", nl: "Wat wacht op goedkeuring" },
        description: { en: "Always: also what administrators do in the admin environment.", nl: "Altijd: ook wat beheerders in de beheeromgeving doen." },
        options: [
          { value: "ai", label: { en: "Only what comes through the AI", nl: "Alleen wat via de AI komt" } },
          { value: "always", label: { en: "Always", nl: "Altijd" }, description: { en: "Also what administrators do in the admin environment.", nl: "Ook wat beheerders in de beheeromgeving doen." } },
        ],
        default: DEFAULTS.scope,
      },
      {
        name: "allowSelf",
        type: "boolean",
        label: { en: "The requester may approve their own request", nl: "De aanvrager mag zijn eigen verzoek goedkeuren" },
        description: {
          en: "Only useful with a single administrator. All administrators can approve requests; they get an email for each new request if a mail server is set up.",
          nl: "Alleen handig met één beheerder. Alle beheerders kunnen verzoeken goedkeuren; ze krijgen een mail bij elk nieuw verzoek als er een mailserver is.",
        },
        default: DEFAULTS.allowSelf,
      },
    ],
  });

  const config = (): Config => ({
    scope: api.settings.get<Config["scope"]>("scope") === "always" ? "always" : "ai",
    allowSelf: api.settings.get<boolean>("allowSelf") === true,
  });
  /** Goedgekeurde verzoeken die de plugin nu zelf uitvoert: één keer doorlaten */
  const replaying = new Set<string>();
  const replayKey = (requesterId: string, method: string, path: string, body: unknown) => `${requesterId}|${method}|${path}|${hash(body)}`;
  async function carryOut(requesterId: string, method: string, path: string, body: unknown): Promise<{ status: number; data: unknown }> {
    const replay = replayKey(requesterId, method, path, body);
    replaying.add(replay);
    try {
      return await api.adminFetch(requesterId, method, path, body);
    } finally {
      replaying.delete(replay);
    }
  }
  const errorOf = (data: unknown) => (data as { error?: string } | null)?.error ?? JSON.stringify(data).slice(0, 300);

  /**
   * Geheimen gaan niet mee naar de invulpagina: de aanvrager vult ze daar zelf in. Een
   * instelling is geheim tenzij de connector secret: false zegt, zoals in Tailr Core. Staat de connector
   * niet in de lijst (zoals een variant), dan gaat er geen enkele waarde mee.
   */
  async function withoutSecrets(requesterId: string, body: unknown): Promise<unknown> {
    const b = (body ?? {}) as { vars?: Record<string, string>; adapterId?: string; adapter?: { vars?: unknown } };
    if (!b.vars || !Object.keys(b.vars).length) return body;
    type Var = { name: string; secret?: boolean };
    let known: unknown = b.adapter?.vars;
    if (!b.adapter) {
      const catalog = await api.adminFetch(requesterId, "GET", "/api/admin/catalog");
      if (Array.isArray(catalog.data)) known = (catalog.data as { id: string; vars?: unknown }[]).find((a) => a.id === b.adapterId)?.vars;
    }
    const open = new Set(Array.isArray(known) ? (known as Var[]).filter((v) => v.secret === false).map((v) => v.name) : []);
    return { ...b, vars: Object.fromEntries(Object.entries(b.vars).filter(([name]) => open.has(name))) };
  }

  /** Alleen in het geheugen, net als de links van Tailr Core zelf: na een herstart vraagt de aanvrager het opnieuw */
  const unfinished = new Map<string, Unfinished>();
  const unfinishedOf = (userId: string) => {
    for (const [id, u] of unfinished) if (u.until <= Date.now()) unfinished.delete(id);
    return [...unfinished].filter(([, u]) => u.requesterId === userId);
  };

  /** Vernieuwen mag alleen met de goedgekeurde versie: vastgelegd in het verzoek, of de connector zit er zelf in. */
  const sameVersion = (u: Unfinished) => {
    const b = (u.request.body ?? {}) as { expectedRevision?: unknown; adapter?: unknown };
    return typeof b.expectedRevision === "string" || Boolean(b.adapter) || u.kind === "connector" || u.kind === "connector-connect";
  };
  /** Opnieuw proberen helpt niet: het verzoek klopt niet meer, of de connector is intussen gewijzigd */
  const isFinal = (status: number, data: unknown) =>
    [400, 404, 422].includes(status) || (status === 409 && ["connector_changed", "update_changed"].includes(String((data as { code?: unknown } | null)?.code)));

  /**
   * De link voor de aanvrager; is hij verlopen, dan hetzelfde verzoek nog een keer voor een nieuwe. Bij
   * het bijwerken van een connector altijd een nieuwe: een ander verzoek voor dezelfde koppeling kan de
   * vorige al hebben vervangen. Mag vernieuwen niet, dan blijft de eerste link gelden tot hij verloopt.
   */
  function openPage(id: string, u: Unfinished): Promise<string | { error: string }> {
    if ((u.kind !== "connector-update" || !sameVersion(u)) && Date.now() < u.linkUntil) return Promise.resolve(u.href);
    if (!sameVersion(u)) {
      unfinished.delete(id);
      return Promise.resolve({ error: "The setup page has expired. Make the request again if you still need it." });
    }
    u.renewing ??= (async () => {
      try {
        const result = await carryOut(u.requesterId, u.request.method, u.request.path, u.request.body);
        const page = result.status < 400 ? setupPage(result.data) : undefined;
        if (page) {
          Object.assign(u, page);
          return u.href;
        }
        // Al klaar, of het kan niet meer: dan heeft de knop geen zin meer. Bij een andere fout blijft hij staan.
        const final = result.status < 400 || isFinal(result.status, result.data);
        if (final) unfinished.delete(id);
        if (result.status < 400) return { error: "This is already done." };
        const reason = errorOf(result.data).replace(/[.\s]*$/, "");
        return final ? failure("{reason}. Make the request again if you still need it.", { reason }) : failure("{reason}. Try again later.", { reason });
      } finally {
        u.renewing = undefined;
      }
    })();
    return u.renewing;
  }

  // De invulpagina is afgemaakt: de knop van de aanvrager kan weg
  api.on("admin.completed", (e) => {
    const token = e.method === "POST" && e.status < 400 ? /^\/api\/admin\/setup-links\/([^/]+)$/.exec(e.path)?.[1] : undefined;
    if (token) for (const [id, u] of unfinished) if (u.href.endsWith(`token=${token}`)) unfinished.delete(id);
  });

  const link = (id: string) => `${api.publicUrl}/pending?id=${encodeURIComponent(id)}`;

  const what = (summary: Record<string, unknown>) => [summary.adapterName ?? summary.adapterId, summary.name ?? summary.slug, summary.repo].filter(Boolean).join(" · ");

  const titleOf = (u: Unfinished) => ({ en: `Finish: ${u.subject || LABEL_EN[u.kind]}`, nl: `Afmaken: ${u.subject || LABEL[u.kind]}` });

  /** Een verzoek in Te bevestigen zetten. Hetzelfde verzoek dat al open staat, geeft hetzelfde id. */
  function addRequest(requester: { id: string; name: string }, data: RequestData, key: string, summary: Record<string, unknown>): { id: string; fresh: boolean } {
    const existing = api.pending.open("request", key);
    if (existing) return { id: existing, fresh: false };
    const cfg = config();
    const subject = what(summary);
    const grant = isGrant(data.kind, data.via);
    const id = api.pending.add({
      kind: "request",
      key,
      title: { nl: `${LABEL[data.kind]}${subject ? `: ${subject}` : ""}`, en: `${LABEL_EN[data.kind]}${subject ? `: ${subject}` : ""}` },
      summary: grant
        ? {
            en: `${requester.name} wants to set up this connection through the AI. Once confirmed, that is allowed for ${SETUP_GRANT_HOURS} hours; the requester then asks their AI tool again.`,
            nl: `${requester.name} wil via de AI deze koppeling opzetten. Na bevestigen mag dat ${SETUP_GRANT_HOURS} uur; de aanvrager vraagt zijn AI-tool dan opnieuw.`,
          }
        : data.kind === "connector-connect"
        ? {
            en: `${requester.name} wants to save this connector and make a connection with it ${isAi(data.via) ? "through the AI" : "in the admin environment"}. Once confirmed, the requester gets a setup page. The connector and the connection are made together when the requester finishes that page.`,
            nl: `${requester.name} wil ${isAi(data.via) ? "via de AI" : "in de beheeromgeving"} deze connector opslaan en er een koppeling mee maken. Na bevestigen krijgt de aanvrager een invulpagina. De connector en de koppeling ontstaan samen als de aanvrager die pagina afmaakt.`,
          }
        : endsWithLink(data.kind, data.via)
        ? {
            en: `${requester.name} wants to make this connection in the admin environment. Once confirmed, the requester finishes it on a setup page and fills in the address and the other values there.`,
            nl: `${requester.name} wil deze koppeling in de beheeromgeving maken. Na bevestigen maakt de aanvrager hem zelf af op een invulpagina en vult daar zelf het adres en de andere waarden in.`,
          }
        : {
            en: `${requester.name} wants to do this ${isAi(data.via) ? "through the AI" : "in the admin environment"}. Once confirmed, Tailr Core carries it out on behalf of the requester.`,
            nl: `${requester.name} wil dit ${isAi(data.via) ? "via de AI" : "in de beheeromgeving"} doen. Na bevestigen voert Tailr Core het uit namens de aanvrager.`,
          },
      details: labelled(summary),
      requester: { id: requester.id, name: requester.name },
      allowSelf: cfg.allowSelf,
      data,
    });
    return { id, fresh: true };
  }

  // Open verzoeken uit de eigen tabel van 1.x naar Te bevestigen (één keer)
  for (const row of api.db.all<LegacyRow>("SELECT * FROM tp_koppelingen_goedkeuren_requests WHERE status = 'pending'")) {
    const body = api.settings.get<unknown>(`body:${row.id}`) ?? null;
    const key = `${row.requester_id}|${row.body_hash}`;
    const { id } = addRequest({ id: row.requester_id, name: row.requester_name }, { kind: row.kind, method: row.method, path: row.path, via: row.via, body }, key, JSON.parse(row.summary_json));
    api.db.run("UPDATE tp_koppelingen_goedkeuren_requests SET status = 'moved', note = ? WHERE id = ?", id, row.id);
    api.settings.remove(`body:${row.id}`);
    api.log.info(`request ${row.id} is now listed under To confirm as ${id}`);
  }

  async function notifyRequester(requesterId: string, data: RequestData, approved: boolean, approver: string, note?: string, failed?: { en: string; nl: string }, finish = false) {
    if (!api.users.mailEnabled()) return;
    // Het adres van nu, niet dat van het moment van aanvragen; oudere items bevatten nog een adres, dat telt niet
    const to = api.users.get(requesterId);
    if (!to?.email || to.disabled) return;
    const screen = `${api.publicUrl}/plugins/koppelingen-goedkeuren`;
    // In beide talen: een plugin weet de taal van de ontvanger niet
    const subject = approved ? `Approved / Goedgekeurd: ${LABEL_EN[data.kind]}` : `Rejected / Afgewezen: ${LABEL_EN[data.kind]}`;
    const en = !approved
      ? `Your request was rejected by ${approver}.${note ? `\n\nReason: ${note}` : ""}`
      : isGrant(data.kind, data.via)
      ? `Your request was approved by ${approver}. Ask your AI tool again to set up the connection; you can do that for the next ${SETUP_GRANT_HOURS} hours.`
      : finish
      ? `Your request was approved by ${approver}. Finish it yourself: open the setup page with the button on the admin overview or on ${screen}. You can do that for the next ${SETUP_GRANT_HOURS} hours.`
      : failed
      ? `Your request was approved by ${approver}.\n${failed.en}`
      : `Your request was approved by ${approver} and carried out.`;
    const nl = !approved
      ? `Je verzoek (${LABEL[data.kind]}) is afgewezen door ${approver}.${note ? `\n\nReden: ${note}` : ""}`
      : isGrant(data.kind, data.via)
      ? `Je verzoek (${LABEL[data.kind]}) is goedgekeurd door ${approver}. Vraag je AI-tool opnieuw om de koppeling op te zetten; dat kan de komende ${SETUP_GRANT_HOURS} uur.`
      : finish
      ? `Je verzoek (${LABEL[data.kind]}) is goedgekeurd door ${approver}. Maak het zelf af: open de invulpagina via de knop op het Beheeroverzicht of op ${screen}. Dat kan de komende ${SETUP_GRANT_HOURS} uur.`
      : failed
      ? `Je verzoek (${LABEL[data.kind]}) is goedgekeurd door ${approver}.\n${failed.nl}`
      : `Je verzoek (${LABEL[data.kind]}) is goedgekeurd door ${approver} en uitgevoerd.`;
    const text = `${en}\n\n${nl}\n`;
    await api.sendMail(to.email, subject, text).catch((e) => api.log.warn("email to the requester failed:", e));
  }

  /** De connector zoals Tailr Core hem nu heeft; lukt opzoeken niet, dan staat alleen het id in het verzoek */
  async function fromCatalog(kind: Kind, userId: string, body: Obj): Promise<Obj | undefined> {
    if ((kind !== "connection" && kind !== "setup") || body.adapter || typeof body.adapterId !== "string") return undefined;
    const found = await api.adminFetch(userId, "GET", `/api/admin/adapters/${encodeURIComponent(body.adapterId)}`);
    return found.status < 400 && obj(found.data).id === body.adapterId ? obj(found.data) : undefined;
  }

  /** De bestaande koppelingen, alleen als het verzoek er een gebruikt: de goedkeurder ziet dan de naam in plaats van het id */
  async function connectionsFor(userId: string, body: Obj): Promise<Obj[]> {
    if (![body.bindings, obj(body.connect).bindings].some((b) => Object.keys(obj(b)).length)) return [];
    return objects((await api.adminFetch(userId, "GET", "/api/admin/connections")).data);
  }

  /** Welke koppeling wordt bijgewerkt, van welke naar welke versie, en wat er verandert */
  async function updateOf(userId: string, connectionId: string): Promise<Obj> {
    const found = await api.adminFetch(userId, "GET", "/api/admin/catalog/updates");
    const update = objects(obj(found.data).connectors).find((u) => u.id === connectionId);
    if (!update) return {};
    const changes = Array.isArray(update.changes) ? update.changes.map((c) => (typeof c === "string" ? c : [...new Set([obj(c).en, obj(c).nl].filter(Boolean))].join(" / ") || JSON.stringify(c))) : [];
    return { adapterId: update.moduleId, name: update.name, from: update.from, to: update.to, ...(changes.length ? { changes } : {}) };
  }

  api.guard("admin.before", async (ctx) => {
    const p: PluginPrincipal = ctx.principal;
    const guide = ctx.method === "POST" ? GUIDE_STEP.exec(ctx.path)?.[1] : undefined;
    const upload = ctx.method === "POST" && ctx.path === UPLOAD;
    const kind = guide ? "setup" : classify(ctx.method, ctx.path, ctx.body);
    if (!kind && !upload) return;
    // Een goedgekeurd verzoek dat de plugin nu zelf uitvoert
    const replay = replayKey(p.id, ctx.method, ctx.path, ctx.body);
    if (replaying.has(replay)) {
      replaying.delete(replay);
      return;
    }
    const cfg = config();
    if (cfg.scope === "ai" && !isAi(p.via)) return;
    // Een zip is hier niet te lezen: de goedkeurder zou niet weten wat hij goedkeurt
    if (!kind) return { deny: "A connector in a zip file cannot be approved, because the approver cannot see what is in it. Save the connector itself instead (with files); that request goes to an administrator for approval.", code: "approval_required" };
    let body = obj(ctx.body);
    if (guide) {
      // Verder met een stappenplan mag zolang de toestemming voor die connector geldt; daarna eerst opnieuw vragen
      const current = await api.adminFetch(p.id, "GET", `/api/admin/setup-guides/${encodeURIComponent(guide)}`);
      const connection = obj(obj(current.data).connection);
      if (current.status >= 400 || !connection.adapterId || connection.id) return;
      body = { adapterId: connection.adapterId };
    }
    const grantMode = isGrant(kind, p.via);

    if (grantMode) {
      const grant = api.db.get<{ request_id: string }>(
        "SELECT request_id FROM tp_koppelingen_goedkeuren_grants WHERE requester_id = ? AND adapter_id = ? AND expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now')",
        p.id,
        adapterIdOf(body),
      );
      if (grant) return;
    }

    // Hetzelfde verzoek staat al open: niet nog een keer (vooraf goedkeuren: dezelfde connector)
    const key = grantMode ? `${p.id}|grant:${adapterIdOf(body)}` : `${p.id}|${ctx.method} ${ctx.path}|${hash(ctx.body)}`;
    const summary = summarize(kind, body, ctx.path, await fromCatalog(kind, p.id, body), await connectionsFor(p.id, body));
    if (kind === "connector-update") Object.assign(summary, await updateOf(p.id, String(summary.connectionId)));
    // De volledige body (met eventuele tokens) staat alleen versleuteld bij het item, en is weg na de beslissing
    const { id, fresh } = addRequest({ id: p.id, name: p.name }, { kind, method: ctx.method, path: ctx.path, via: p.via, body: guide ? body : ctx.body ?? null }, key, summary);
    if (fresh) api.log.info(`request ${id}: ${LABEL_EN[kind]} by ${p.name} (${p.via})`);
    return {
      deny: grantMode
        ? `Setting up this connection needs approval by an administrator first. It is waiting as request ${id} in Tailr Core under "To confirm" (${link(id)}). Tell the user; once it is approved, they can ask you again.`
        : kind === "connector-connect"
        ? `This connector and its connection need approval by an administrator first. They are waiting as request ${id} in Tailr Core under "To confirm" (${link(id)}). Once approved, the user finishes the connection with the button on the admin overview; do not retry.`
        : endsWithLink(kind, p.via)
        ? `This connection needs approval by an administrator first. It is waiting as request ${id} in Tailr Core under "To confirm" (${link(id)}). Once approved, you finish it yourself with the button on the admin overview.`
        : `This change needs approval by an administrator first. It is waiting as request ${id} in Tailr Core under "To confirm" (${link(id)}). Once approved, Tailr Core carries it out; do not retry.`,
      code: "approval_required",
    };
  });

  api.pending.onDecide("request", async (item, decision, approver, note) => {
    const data = item.data as RequestData | null;
    if (!data || !item.requester) throw new Error("The request is no longer complete (data is missing)");
    if (decision === "reject") {
      void notifyRequester(item.requester.id, data, false, approver.name, note);
      return { rejected: true };
    }
    if (isGrant(data.kind, data.via)) {
      const adapterId = adapterIdOf(data.body);
      const expires = new Date(Date.now() + SETUP_GRANT_HOURS * 3_600_000).toISOString();
      api.db.run(
        "INSERT INTO tp_koppelingen_goedkeuren_grants (requester_id, adapter_id, request_id, expires_at) VALUES (?, ?, ?, ?) ON CONFLICT(requester_id, adapter_id) DO UPDATE SET request_id = excluded.request_id, expires_at = excluded.expires_at",
        item.requester.id, adapterId, item.id, expires,
      );
      void notifyRequester(item.requester.id, data, true, approver.name);
      return { grantedUntil: expires };
    }
    // Uitvoeren namens de aanvrager, met dezelfde controles als altijd
    const requester = item.requester;
    const body = data.kind === "connection" ? await withoutSecrets(requester.id, data.body) : data.body;
    const result = await carryOut(requester.id, data.method, data.path, body);
    if (result.status >= 400) {
      const message = errorOf(result.data);
      void notifyRequester(item.requester.id, data, true, approver.name, undefined, { en: `Carrying it out failed: ${message}`, nl: `Uitvoeren mislukte: ${message}` });
      throw new Error(`Carrying out the request failed (${result.status}): ${message}`);
    }
    const page = setupPage(result.data);
    if (page) {
      const subject = what(summarize(data.kind, (data.body ?? {}) as Record<string, unknown>, data.path));
      const until = Date.now() + SETUP_GRANT_HOURS * 3_600_000;
      unfinished.set(item.id, { requesterId: requester.id, kind: data.kind, subject, request: { method: data.method, path: data.path, body }, ...page, until });
      void notifyRequester(item.requester.id, data, true, approver.name, undefined, undefined, true);
      // Zonder de link: die werkt alleen voor de aanvrager
      const self = approver.id === requester.id;
      return {
        finishedBy: requester.name,
        until: new Date(until).toISOString(),
        message: self ? {
          en: "Approved. Now finish this yourself: open the setup page with the button on the admin overview.",
          nl: "Goedgekeurd. Maak dit nu zelf af: open de invulpagina met de knop op het Beheeroverzicht.",
        } : {
          en: `Approved. ${requester.name} finishes this on the setup page and finds a button for it on the admin overview. You do not have to do anything else.`,
          nl: `Goedgekeurd. ${requester.name} maakt dit zelf af op de invulpagina en vindt daarvoor een knop op het Beheeroverzicht. Jij hoeft niets meer te doen.`,
        },
      };
    }
    void notifyRequester(item.requester.id, data, true, approver.name);
    return { status: result.status, data: result.data };
  });

  api.adminRoutes((r) => {
    // Voor het scherm: hoe het nu staat. Wijzigen gebeurt op de instellingenpagina van de kern.
    r.get("/status", (c) => {
      const cfg = config();
      return c.json({ scope: cfg.scope, allowSelf: cfg.allowSelf, admins: activeAdmins().length, mailEnabled: api.users.mailEnabled(),
        // Alleen wat de aanvrager zelf nog moet afmaken, zonder de link
        unfinished: unfinishedOf(c.get("principal").id).map(([id, u]) => ({ id, title: titleOf(u), until: new Date(u.until).toISOString() })) });
    });
    // De invulpagina, alleen voor de aanvrager in zijn eigen browser
    r.post("/unfinished/:id/open", async (c) => {
      const p = c.get("principal");
      const id = c.req.param("id");
      const found = p.via === "session" ? unfinishedOf(p.id).find(([key]) => key === id)?.[1] : undefined;
      if (!found) return c.json({ error: "This request is finished or expired. Make the request again if you still need it." }, 404);
      const href = await openPage(id, found);
      c.header("cache-control", "no-store");
      return typeof href === "string" ? c.json({ href }) : c.json(href, 409);
    });
  });

  // Eén beheerder die zijn eigen verzoeken niet mag goedkeuren: die blijven dan wachten
  const singleAdmin = (): SlotContent[] => {
    if (config().allowSelf || activeAdmins().length !== 1) return [];
    return [{
      id: "single-admin",
      tone: "warning",
      title: { en: "Approve connections", nl: "Koppelingen goedkeuren" },
      text: {
        en: "There is only one administrator, and requesters may not approve their own requests. Their own requests then stay waiting. Allow self-approval, or add an administrator.",
        nl: "Er is maar één beheerder, en een aanvrager mag zijn eigen verzoek niet goedkeuren. Zijn eigen verzoeken blijven dan wachten. Sta zelf goedkeuren toe, of voeg een beheerder toe.",
      },
      actions: [{ id: "settings", label: { en: "Settings", nl: "Instellingen" }, href: "/plugins/koppelingen-goedkeuren" }],
    }];
  };
  // Goedgekeurd, en nu aan de aanvrager; een plek toont hooguit 3 blokken, het scherm van de plugin toont alles
  api.slots.register("admin.overview", (user) => [
    ...singleAdmin(),
    ...unfinishedOf(user.id).map(([id, u], i): SlotContent => ({
      id: `unfinished-${i + 1}`,
      tone: "success",
      title: titleOf(u),
      text: {
        en: "Your request is approved. Open the setup page to fill in what is still needed and finish it.",
        nl: "Je verzoek is goedgekeurd. Open de invulpagina om in te vullen wat nog nodig is en het af te maken.",
      },
      actions: [{ id: "open", label: { en: "Open setup page", nl: "Invulpagina openen" }, post: `unfinished/${id}/open`, admin: true, primary: true }],
    })),
  ].slice(0, 3));

  api.texts("nl", TEXTS_NL);
  api.nav({ label: { en: "Approve connections", nl: "Koppelingen goedkeuren" }, path: "", adminOnly: true });
}
