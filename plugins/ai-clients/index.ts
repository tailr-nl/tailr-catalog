/**
 * AI-tools en apps toestaan (#113).
 *
 * Elke AI-tool of app die met OAuth verbindt (Claude, ChatGPT, Claude Code, een eigen app met
 * "Inloggen met Tailr Core") is een OAuth-client. Per client kies je toestaan of blokkeren, met
 * een standaard voor nieuwe clients en rollen waarvoor deze controle niet geldt. Wat die rollen
 * daarna mogen, bepaalt de rechtenmatrix van de kern (Toegang → Rechten), niet deze plugin.
 *
 * Privé-accounts afvangen (bijv. een gratis ChatGPT die op je data traint): zet de standaard op
 * "goedkeuring nodig" en sta de client van de connector van je Claude- of ChatGPT-organisatie toe.
 * Een nieuwe client wordt dan geweigerd tot een beheerder hem toestaat. Hij komt als item in Te bevestigen
 * van Tailr Core (api.pending, #125), en de medewerker ziet het al op het toestemmingsscherm (oauth.consent).
 * Of blokkeer alles behalve de toegestane clients. De plugin houdt bij wie welke client gebruikt, zodat je ziet of
 * die echt verschillen. Let op (#118, docs/ai-clients-test.md): met CIMD gebruiken Claude en ChatGPT één client voor
 * iedereen; een aparte client voor de organisatie krijg je met een eigen app (client-id en -geheim) in de connector.
 *
 * Geldt alleen voor OAuth-tokens; sessies in de browser en API-sleutels gaan er niet langs.
 */
import { createHash } from "node:crypto";
import type { PluginApi } from "@tailr/plugin";

type State = "allow" | "block";
type DefaultAi = State | "approve";
/**
 * Sinds 1.5.0 (plugin-API 1.8): defaultAi en exemptRoles staan op de instellingenpagina van de kern
 * (api.settings.define), elk onder een eigen sleutel. De keuze per client is geen vaste instelling
 * maar hoort bij de lijst van clients: die blijft op het scherm van de plugin, onder de sleutel "clients".
 */
interface Config {
  /** Wat geldt voor een AI-client zonder eigen keuze: toestaan, blokkeren, of eerst goedkeuren */
  defaultAi: DefaultAi;
  /** Keuze per client-id */
  clients: Record<string, State>;
  /** Rollen waarvoor de controle op AI-tools niet geldt; hun rechten in de rechtenmatrix blijven gelden */
  exemptRoles: string[];
}
const DEFAULTS: Config = { defaultAi: "allow", clients: {}, exemptRoles: [] };
const isDefaultAi = (v: unknown): v is DefaultAi => v === "allow" || v === "block" || v === "approve";
const cleanClients = (v: unknown): Record<string, State> =>
  Object.fromEntries(Object.entries(v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {}).filter((e): e is [string, State] => e[1] === "allow" || e[1] === "block"));

/** Teksten voor het scherm (api.texts): sleutel = de Engelse tekst in web/index.html */
const TEXTS_NL: Record<string, string> = {
  "Allow AI tools and apps": "AI-tools en apps toestaan",
  "Every AI tool or app that connects with OAuth is listed here as a client. Choose per client whether it may connect. Browser sessions and API keys are not checked here.": "Elke AI-tool of app die met OAuth verbindt, staat hier als client. Kies per client of hij mag verbinden. Sessies in de browser en API-sleutels gaan hier niet langs.",
  "Default": "Standaard",
  "Loading…": "Laden…",
  "Set the default for new AI tools and the roles the check does not apply to on the Settings tab. Make the choice per client below; it applies immediately.": "De standaard voor nieuwe AI-tools en de rollen waarvoor de controle niet geldt, stel je in op het tabblad Instellingen. De keuze per client maak je hieronder; die geldt meteen.",
  "Business account only": "Alleen het zakelijke account",
  "A free or personal account of an AI tool (for example ChatGPT Free) may use your data for training. This is how you allow only the account of your organisation:": "Een gratis of privé-account van een AI-tool (bijvoorbeeld ChatGPT Free) kan je data gebruiken om van te leren. Zo laat je alleen het account van je organisatie toe:",
  "Add the connector in your Claude or ChatGPT organisation and connect once with your work account. The client appears above; set it to {allow}.": "Voeg de connector toe in je Claude- of ChatGPT-organisatie en verbind één keer met je werkaccount. De client verschijnt hierboven; zet hem op {allow}.",
  "On the Settings tab, set the default to {approval} (or to only the AI tools you allow).": "Zet de standaard op het tabblad Instellingen op {approval} (of op alleen toegestane AI-tools).",
  "Need approval first": "Hebben eerst goedkeuring nodig",
  "If someone connects with a personal account, the consent screen tells them that the AI tool is waiting for approval. The client is listed under {pending}: confirming allows it, rejecting blocks it. You can also choose above.": "Verbindt iemand met een privé-account, dan ziet hij op het toestemmingsscherm dat de AI-tool op goedkeuring wacht. De client staat in {pending}: bevestigen staat hem toe, afwijzen blokkeert hem. Je kunt ook hierboven kiezen.",
  "To confirm": "Te bevestigen",
  "To test whether a personal account gets its own client, see {file}. Look at the registration (CIMD URL or DCR), the redirect and the number of users per client.": "Testen of een privé-account een eigen client krijgt: zie {file}. Let op de aanmelding (CIMD-URL of DCR), de redirect en het aantal gebruikers per client.",
  "Tailr Core sees the client (name, redirect) and the user, not the account at the AI tool. If an AI tool uses one client for everyone, no new client appears here; you can then only decide per user or role, or with the settings of the AI tool itself.": "Tailr Core ziet de client (naam, redirect) en de gebruiker, niet het account aan de kant van de AI-tool. Gebruikt een AI-tool één client voor iedereen, dan zie je hier geen nieuwe client en kan het alleen per gebruiker of rol, of met de instellingen van de AI-tool zelf.",
  "CIMD (the client ID is a URL)": "CIMD (client-id is een URL)",
  "registered dynamically (DCR)": "dynamisch geregistreerd (DCR)",
  "own app": "eigen app",
  "not in the database": "niet in de database",
  "public, without a secret": "publiek, zonder geheim",
  "with a client secret ({method})": "met client-secret ({method})",
  "Registration": "Aanmelding",
  "New AI tools may connect.": "Nieuwe AI-tools mogen verbinden.",
  "New AI tools need approval first.": "Nieuwe AI-tools hebben eerst goedkeuring nodig.",
  "Only AI tools you allow below may connect.": "Alleen AI-tools die je hieronder toestaat, mogen verbinden.",
  "No roles with an exception.": "Geen rollen met een uitzondering.",
  "The check does not apply to 1 role.": "Voor 1 rol geldt de controle niet.",
  "The check does not apply to {n} roles.": "Voor {n} rollen geldt de controle niet.",
  "No AI tool or app yet": "Nog geen AI-tool of app",
  "No AI tool or app has connected with OAuth yet.": "Er heeft nog geen AI-tool of app met OAuth verbonden.",
  "Client": "Client",
  "Users": "Gebruikers",
  "Choice": "Keuze",
  "AI tool": "AI-tool",
  "Waiting for approval": "Wacht op goedkeuring",
  "Allowed": "Toegestaan",
  "Blocked": "Geblokkeerd",
  "View under To confirm": "In Te bevestigen",
  "Allow": "Toestaan",
  "Block": "Blokkeren",
  "last {date}": "laatst {date}",
  "refused {n}×": "{n}× geweigerd",
  "not used yet": "nog niet gebruikt",
  "Default (allow)": "Standaard (toestaan)",
  "Default (block)": "Standaard (blokkeren)",
  "Default (approval needed)": "Standaard (goedkeuring nodig)",
  "No name": "Zonder naam",
  "registered {date}": "aangemeld {date}",
  "turned off": "uitgeschakeld",
  "1 user": "1 gebruiker",
  "{n} users": "{n} gebruikers",
  "none": "geen",
  "Client ID": "Client-id",
  "Choice for {name}": "Keuze voor {name}",
  "client without a name": "client zonder naam",
  "Follows the default": "Volgt de standaard",
  "The name, redirect or registration changed after you allowed this client. Check it and choose again.": "De naam, redirect of aanmelding is veranderd nadat je deze client toestond. Controleer hem en kies opnieuw.",
  "This client is no longer known to Tailr Core. Connect the AI tool again.": "Deze client is niet meer bekend bij Tailr Core. Verbind de AI-tool opnieuw.",
  "The details of this client have changed since you saw them. Check them and choose again.": "De gegevens van deze client zijn veranderd sinds je ze zag. Controleer ze en kies opnieuw.",
};

interface ClientRow {
  clientId: string;
  name: string | null;
  uri: string | null;
  redirectUris: string | null;
  createdAt: string | null;
  disabled: number | null;
  clientDiscoveryId: string | null;
  softwareId: string | null;
  softwareVersion: string | null;
  tokenEndpointAuthMethod: string | null;
}

/** Hoe de client bij Tailr Core is aangemeld (#118): via een CIMD-URL, dynamisch (DCR) of als eigen app. */
type Registration = "cimd" | "dcr" | "app";
function registrationOf(row: ClientRow | undefined, isApp: boolean): Registration | null {
  if (isApp) return "app";
  if (!row) return null;
  if (row.clientDiscoveryId === "cimd" || /^https:\/\//.test(row.clientId)) return "cimd";
  return "dcr";
}

// Te bevestigen toont details zonder vertaling, daarom in beide talen
const REGISTRATION_LABEL: Record<Registration | "unknown", string> = { cimd: "CIMD (URL)", dcr: "dynamic / dynamisch (DCR)", app: "own app / eigen app", unknown: "unknown / onbekend" };

function urisOf(redirectUris: string | null): string[] {
  if (!redirectUris) return [];
  try {
    const parsed = JSON.parse(redirectUris);
    return (Array.isArray(parsed) ? parsed : [parsed]).map(String).filter(Boolean);
  } catch {
    return redirectUris.split(/[\s,]+/).filter(Boolean);
  }
}

function hostsOf(redirectUris: string | null): string[] {
  return [...new Set(urisOf(redirectUris).map((u) => { try { return new URL(u).host; } catch { return ""; } }).filter(Boolean))];
}

/** De gegevens waarop de beheerder beslist, als korte hash: verandert er één, dan is een nieuwe keuze nodig. */
function revisionOf(row: ClientRow): string {
  return createHash("sha256").update(JSON.stringify([row.name ?? "", urisOf(row.redirectUris).sort(), row.tokenEndpointAuthMethod ?? ""])).digest("hex").slice(0, 32);
}

/** Volledige redirects voor Te bevestigen; de kern neemt hooguit 50 regels van 300 tekens aan, dus een lange loopt door. */
function redirectLines(row: ClientRow): string[] {
  const lines = urisOf(row.redirectUris).flatMap((uri) => (uri.match(/.{1,290}/gsu) ?? []).map((part, i) => (i ? `… ${part}` : part)));
  if (!lines.length) return [REGISTRATION_LABEL.unknown];
  return lines.length <= 50 ? lines : [...lines.slice(0, 49), `+ ${lines.length - 49}: see / zie Allow AI tools / AI-tools toestaan`];
}

const CLIENT_GONE = "This client is no longer known to Tailr Core. Connect the AI tool again.";
const CLIENT_CHANGED = "The details of this client have changed since you saw them. Check them and choose again.";

export function register(api: PluginApi) {
  api.migrate([
    `CREATE TABLE tp_ai_clients_seen (
      client_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      user_name TEXT NOT NULL,
      first_at TEXT NOT NULL,
      last_at TEXT NOT NULL,
      allowed INTEGER NOT NULL DEFAULT 0,
      blocked INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (client_id, user_id)
    );`,
    // Niet meer in gebruik sinds 1.2.0 (wachtende clients staan in Te bevestigen); blijft voor de volgorde van de migraties
    `CREATE TABLE tp_ai_clients_notified (
      client_id TEXT PRIMARY KEY,
      first_user_name TEXT NOT NULL,
      at TEXT NOT NULL
    );`,
    // Een aanroep zonder client-ID heette tot en met 1.5.2 "(onbekend)": die regels bij "(unknown)" optellen
    `INSERT INTO tp_ai_clients_seen (client_id, user_id, user_name, first_at, last_at, allowed, blocked)
       SELECT '(unknown)', user_id, user_name, first_at, last_at, allowed, blocked FROM tp_ai_clients_seen WHERE client_id = '(onbekend)'
       ON CONFLICT(client_id, user_id) DO UPDATE SET first_at = min(first_at, excluded.first_at), last_at = max(last_at, excluded.last_at),
         allowed = allowed + excluded.allowed, blocked = blocked + excluded.blocked;
     DELETE FROM tp_ai_clients_seen WHERE client_id = '(onbekend)';`,
  ]);

  // Van 1.4.x: het object "config" eenmalig naar de losse sleutels, voor zover die nog leeg zijn.
  // Vóór define, want daarna geeft get voor een leeg veld de standaard.
  const legacy = api.settings.get<Partial<Config>>("config");
  if (legacy && typeof legacy === "object") {
    const moved: string[] = [];
    if (isDefaultAi(legacy.defaultAi) && api.settings.get("defaultAi") === undefined) api.settings.set("defaultAi", legacy.defaultAi), moved.push("defaultAi");
    if (Array.isArray(legacy.exemptRoles) && api.settings.get("exemptRoles") === undefined) api.settings.set("exemptRoles", [...new Set(legacy.exemptRoles.map(String))]), moved.push("exemptRoles");
    if (legacy.clients && api.settings.get("clients") === undefined) api.settings.set("clients", cleanClients(legacy.clients)), moved.push("clients");
    api.settings.remove("config");
    api.log.info(`settings moved to separate keys: ${moved.join(", ") || "nothing"}`);
  }

  api.settings.define({
    fields: [
      {
        name: "defaultAi",
        type: "select",
        label: { en: "New AI tools", nl: "Nieuwe AI-tools" },
        description: {
          en: "For a client without its own choice on the Allow AI tools screen. With approval, a new client appears under To confirm (administrators get an email) and the employee already sees this on the consent screen. Your own apps (under Apps) are always allowed unless you block them there.",
          nl: "Voor een client zonder eigen keuze op het scherm AI-tools toestaan. Met goedkeuring komt een nieuwe client in Te bevestigen (beheerders krijgen een mail) en ziet de medewerker het al op het toestemmingsscherm. Eigen apps (onder Apps) mogen altijd, tenzij je ze daar blokkeert.",
        },
        options: [
          { value: "allow", label: { en: "May connect", nl: "Mogen verbinden" }, description: { en: "Unless you block them on the Allow AI tools screen.", nl: "Tenzij je ze blokkeert op het scherm AI-tools toestaan." } },
          { value: "approve", label: { en: "Need approval first", nl: "Hebben eerst goedkeuring nodig" }, description: { en: "They appear under To confirm (administrators get an email), and the employee already sees this on the consent screen.", nl: "Ze komen in Te bevestigen (beheerders krijgen een mail), en de medewerker ziet het al op het toestemmingsscherm." } },
          { value: "block", label: { en: "Only what you allow", nl: "Alleen wat je toestaat" }, description: { en: "For example only the connector of your Claude or ChatGPT organisation.", nl: "Bijvoorbeeld alleen de connector van je Claude- of ChatGPT-organisatie." } },
        ],
        default: DEFAULTS.defaultAi,
        group: { en: "Default", nl: "Standaard" },
      },
      {
        name: "exemptRoles",
        type: "roles",
        label: { en: "Roles the AI tool policy does not apply to", nl: "Rollen waarvoor de controle op AI-tools niet geldt" },
        description: { en: "For example developers: they may connect any AI tool. Their permissions under Access → Permissions still apply. No selection: no exceptions.", nl: "Bijvoorbeeld ontwikkelaars: zij mogen elke AI-tool verbinden. Hun rechten onder Toegang → Rechten blijven gelden. Niets aangevinkt: geen uitzonderingen." },
        group: { en: "Default", nl: "Standaard" },
      },
    ],
  });

  const config = (): Config => ({
    defaultAi: api.settings.get<DefaultAi>("defaultAi") ?? DEFAULTS.defaultAi,
    clients: cleanClients(api.settings.get("clients")),
    exemptRoles: api.settings.get<string[]>("exemptRoles") ?? DEFAULTS.exemptRoles,
  });

  // Tabellen van Tailr Core en Better Auth, alleen lezen (een plugin is vertrouwde code)
  const appClients = () => new Map(api.db.all<{ oauth_client_id: string; name: string }>("SELECT oauth_client_id, name FROM tc_apps WHERE oauth_client_id IS NOT NULL").map((a) => [a.oauth_client_id, a.name]));
  const CLIENT_SELECT = 'SELECT clientId, name, uri, redirectUris, createdAt, disabled, clientDiscoveryId, softwareId, softwareVersion, tokenEndpointAuthMethod FROM "oauthClient"';
  const clientRows = (): ClientRow[] => {
    try {
      return api.db.all<ClientRow>(`${CLIENT_SELECT} ORDER BY createdAt DESC`);
    } catch {
      return [];
    }
  };
  const clientRow = (clientId: string): ClientRow | undefined => {
    try {
      return api.db.get<ClientRow>(`${CLIENT_SELECT} WHERE clientId = ?`, clientId);
    } catch {
      return undefined;
    }
  };

  /**
   * Per toegestane client de gegevens (revisionOf) waarvoor dat geldt. Van vóór 1.6.0 is er nog niets: dan leggen
   * we één keer vast hoe elke al toegestane client nu is, zodat die gewoon blijft werken. Is de tabel er (nog)
   * niet, dan undefined: later opnieuw. Bij het laden (adopt) vullen we ook aan wat ontbreekt: toegestaan met een
   * oudere versie die tussendoor draaide. Een client die er dan niet is, krijgt een lege waarde: die zag nog niemand.
   */
  function approvedRevisions(adopt = false): Record<string, string> | undefined {
    const stored = api.settings.get<Record<string, string>>("approved");
    if (stored && !adopt) return stored;
    let rows: ClientRow[];
    try {
      rows = api.db.all<ClientRow>(CLIENT_SELECT);
    } catch {
      return undefined;
    }
    const known = new Map(rows.map((r) => [r.clientId, r]));
    const approved = { ...stored };
    for (const [id, choice] of Object.entries(config().clients)) if (choice === "allow") approved[id] ??= known.has(id) ? revisionOf(known.get(id)!) : "";
    api.settings.set("approved", approved);
    return approved;
  }

  // Meteen bij het laden, niet pas bij de eerste aanroep
  approvedRevisions(true);

  /** Toegestaan, maar daarna veranderd? Een eigen app beheert de beheerder zelf, die telt niet mee. */
  function changedSinceAllowed(clientId: string): boolean {
    const row = clientRow(clientId);
    const approved = approvedRevisions();
    return Boolean(row && approved && approved[clientId] !== revisionOf(row) && !appClients().has(clientId));
  }

  /** Mag deze client? Eigen apps volgen de standaard niet: die staan toe tenzij je ze blokkeert. */
  function decide(cfg: Config, clientId: string | undefined, roleIds: string[]): { allowed: boolean; reason: "role" | "client" | "app" | "default" | "approval" } {
    if (roleIds.some((r) => cfg.exemptRoles.includes(r))) return { allowed: true, reason: "role" };
    const own = clientId ? cfg.clients[clientId] : undefined;
    if (own === "block" || (own && !changedSinceAllowed(clientId!))) return { allowed: own === "allow", reason: "client" };
    // Toegestaan, maar de gegevens zijn daarna veranderd: opnieuw vragen, tenzij elke nieuwe client mag
    if (own && cfg.defaultAi !== "allow") return { allowed: false, reason: "approval" };
    if (clientId && appClients().has(clientId)) return { allowed: true, reason: "app" };
    if (cfg.defaultAi === "approve") return { allowed: false, reason: "approval" };
    return { allowed: cfg.defaultAi === "allow", reason: "default" };
  }

  /**
   * Een nieuwe client in Te bevestigen van Tailr Core (#125), één keer per client. Tailr Core mailt
   * de beheerders en toont het item in de gewone lijst en teller; Bevestigen = toestaan,
   * Afwijzen = blokkeren (zie onDecide hieronder).
   */
  function requestApproval(clientId: string, user: { id: string; name: string }): string | undefined {
    // Een client die Tailr Core niet kent, valt niet te beoordelen: geen aanvraag
    const row = clientRow(clientId);
    if (!row) return undefined;
    const open = api.pending.open("client", clientId);
    if (open && matches(api.pending.get(open), row)) return open;
    // De gegevens op de kaart kloppen niet meer: een nieuwe kaart in plaats van de oude, zonder tweede mail
    if (open) api.pending.cancel(open, "The details of this client have changed; there is a new request.");
    const name = row.name;
    const id = api.pending.add({
      kind: "client",
      key: clientId,
      title: name ? { en: `AI tool "${name}" wants to connect`, nl: `AI-tool "${name}" wil verbinden` } : { en: "An AI tool without a name wants to connect", nl: "Een AI-tool zonder naam wil verbinden" },
      summary: {
        en: `${user.name} wants to connect this AI tool to Tailr Core. Confirming allows it for everyone; rejecting blocks it.`,
        nl: `${user.name} wil deze AI-tool met Tailr Core verbinden. Bevestigen staat hem toe voor iedereen; afwijzen blokkeert hem.`,
      },
      details: { Client: clientId, "Name / Naam": name ?? "—", Redirect: redirectLines(row), "Registration / Aanmelding": REGISTRATION_LABEL[registrationOf(row, appClients().has(clientId)) ?? "unknown"] },
      requester: user,
      // Beheerders kunnen een client ook zelf toestaan op het scherm van de plugin
      allowSelf: true,
      expiresInHours: 0,
      notify: !open,
      data: { clientId, revision: revisionOf(row) },
    });
    api.log.info(`new client ${clientId} (${name ?? "no name"}) is waiting for approval (${id}), first tried by ${user.name}`);
    return id;
  }

  /** Gaat dit item over de client zoals hij nu is? Een item van vóór 1.6.0 toonde de naam en de hosts. */
  function matches(item: { data: unknown; details: Record<string, unknown> | null } | undefined, row: ClientRow): boolean {
    const revision = (item?.data as { revision?: string } | null)?.revision;
    if (revision) return revision === revisionOf(row);
    const hosts = hostsOf(row.redirectUris);
    return item?.details?.["Name / Naam"] === (row.name ?? "—") && JSON.stringify(item.details.Redirect) === JSON.stringify(hosts.length ? hosts : [REGISTRATION_LABEL.unknown]);
  }

  /** Een eigen keuze voor een client: het open item in Te bevestigen is dan niet meer nodig. */
  function closeRequest(clientId: string, by: string) {
    const open = api.pending.open("client", clientId);
    if (open) api.pending.cancel(open, `Already decided on the Allow AI tools screen by ${by}`);
  }

  /** Bij toestaan hoort de client zoals de beheerder hem zag (row). */
  function setChoice(clientId: string, choice: State | null, row?: ClientRow) {
    const approved = approvedRevisions();
    if (approved) {
      const { [clientId]: _old, ...rest } = approved;
      api.settings.set("approved", choice === "allow" && row ? { ...rest, [clientId]: revisionOf(row) } : rest);
    }
    const clients = { ...config().clients };
    if (choice) clients[clientId] = choice;
    else delete clients[clientId];
    api.settings.set("clients", clients);
  }

  api.pending.onDecide("client", async (item, decision, approver) => {
    const { clientId } = (item.data ?? {}) as { clientId?: string };
    if (!clientId) throw new Error("The request has no client ID");
    const choice: State = decision === "confirm" ? "allow" : "block";
    const row = clientRow(clientId);
    if (choice === "allow" && !row) throw new Error(CLIENT_GONE);
    if (choice === "allow" && !matches(item, row!)) throw new Error(CLIENT_CHANGED);
    setChoice(clientId, choice, row);
    api.log.info(`${approver.name}: client ${clientId} → ${choice} (through To confirm)`);
    const requester = item.requester && api.users.list().find((u) => u.id === item.requester!.id);
    if (requester && api.users.mailEnabled()) {
      const name = clientRows().find((c) => c.clientId === clientId)?.name ?? "AI tool";
      // In beide talen: een plugin weet de taal van de ontvanger niet
      await api
        .sendMail(
          requester.email,
          choice === "allow" ? `Approved / Goedgekeurd: ${name}` : `Not allowed / Niet toegestaan: ${name}`,
          choice === "allow" ? `${approver.name} allowed "${name}". Connect your AI tool to Tailr Core again.

${approver.name} heeft "${name}" toegestaan. Verbind je AI-tool opnieuw met Tailr Core.
` : `${approver.name} does not allow "${name}". Ask your administrator which AI tool you can use.

${approver.name} staat "${name}" niet toe. Vraag je beheerder welke AI-tool je kunt gebruiken.
`,
        )
        .catch((e) => api.log.warn("email to the requester failed:", e));
    }
    return { choice };
  });

  // Gebruik bijhouden, hooguit één schrijfactie per client en gebruiker per minuut (behalve bij blokkeren)
  const lastWrite = new Map<string, number>();
  function note(clientId: string, userId: string, userName: string, allowed: boolean) {
    const key = `${clientId}|${userId}|${allowed}`;
    const now = Date.now();
    if (allowed && now - (lastWrite.get(key) ?? 0) < 60_000) return;
    lastWrite.set(key, now);
    const at = new Date(now).toISOString();
    api.db.run(
      `INSERT INTO tp_ai_clients_seen (client_id, user_id, user_name, first_at, last_at, allowed, blocked) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(client_id, user_id) DO UPDATE SET user_name = excluded.user_name, last_at = excluded.last_at,
         allowed = allowed + excluded.allowed, blocked = blocked + excluded.blocked`,
      clientId, userId, userName, at, at, allowed ? 1 : 0, allowed ? 0 : 1,
    );
  }

  api.guard("auth.before", (ctx) => {
    const p = ctx.principal;
    if (p.via !== "oauth") return;
    const clientId = p.clientId ?? "(unknown)";
    const { allowed, reason } = decide(config(), p.clientId, p.roleIds);
    note(clientId, p.id, p.name, allowed);
    if (allowed) return;
    if (reason === "approval") {
      if (!requestApproval(clientId, { id: p.id, name: p.name })) return { deny: "Tailr Core does not know this AI tool, so it cannot be approved. Connect the AI tool to Tailr Core again." };
      return { deny: "This AI tool has not been approved yet by the administrator of this Tailr Core installation. The administrator has been notified. Tell the user to wait for approval, or to use the AI tool of the organisation (for example the company Claude or ChatGPT workspace)." };
    }
    return { deny: "This AI tool or app is not allowed by the administrator of this Tailr Core installation. Ask the administrator which AI tool to use (for example the Claude connector of your organisation)." };
  });

  // Al op het toestemmingsscherm melden, vóór de AI-tool een token krijgt (#125)
  api.guard("oauth.consent", (ctx) => {
    const p = ctx.principal;
    const { allowed, reason } = decide(config(), ctx.client.id, p.roleIds);
    if (allowed) return;
    const en = ctx.locale === "en";
    if (reason === "approval") {
      if (!requestApproval(ctx.client.id, { id: p.id, name: p.name }))
        return { deny: en ? "Tailr Core does not know this AI tool. Start connecting again from the AI tool." : "Tailr Core kent deze AI-tool niet. Begin opnieuw met verbinden vanuit de AI-tool." };
      return {
        deny: en
          ? "This AI tool is waiting for approval by your administrator. They have been notified; try again once it has been approved."
          : "Deze AI-tool wacht op goedkeuring van je beheerder. Die heeft een melding gekregen; probeer het opnieuw zodra hij is goedgekeurd.",
        code: "approval_required",
      };
    }
    return {
      deny: en
        ? "Your administrator does not allow this AI tool. Ask which AI tool you can use, for example the connector of your organisation."
        : "Je beheerder staat deze AI-tool niet toe. Vraag welke AI-tool je wel kunt gebruiken, bijvoorbeeld de connector van je organisatie.",
    };
  });

  api.adminRoutes((r) => {
    r.get("/clients", (c) => {
      const cfg = config();
      const apps = appClients();
      const seen = api.db.all<{ client_id: string; user_id: string; user_name: string; first_at: string; last_at: string; allowed: number; blocked: number }>(
        "SELECT * FROM tp_ai_clients_seen ORDER BY last_at DESC",
      );
      const known = clientRows();
      const ids = new Set([...known.map((k) => k.clientId), ...seen.map((s) => s.client_id)]);
      const clients = [...ids].map((id) => {
        const row = known.find((k) => k.clientId === id);
        const users = seen.filter((s) => s.client_id === id).map((s) => ({ id: s.user_id, name: s.user_name, firstAt: s.first_at, lastAt: s.last_at, allowed: s.allowed, blocked: s.blocked }));
        const changed = cfg.clients[id] === "allow" && changedSinceAllowed(id);
        const choice = changed ? null : cfg.clients[id] ?? null;
        return {
          clientId: id,
          name: row?.name ?? null,
          uri: row?.uri ?? null,
          redirectHosts: hostsOf(row?.redirectUris ?? null),
          redirectUris: urisOf(row?.redirectUris ?? null),
          /** cimd, dcr of app; null als de client niet (meer) in de database staat (#118) */
          registration: registrationOf(row, apps.has(id)),
          softwareId: row?.softwareId ?? null,
          softwareVersion: row?.softwareVersion ?? null,
          /** "none" = publieke client zonder geheim; anders met client-secret */
          authMethod: row?.tokenEndpointAuthMethod ?? null,
          createdAt: row?.createdAt ?? null,
          disabled: Boolean(row?.disabled),
          app: apps.get(id) ?? null,
          choice,
          /** Toegestaan, maar daarna veranderd: telt als nog niet gekozen */
          changed,
          /** Gaat terug met de keuze: die geldt voor de gegevens die de beheerder hier ziet */
          revision: row ? revisionOf(row) : null,
          effective: decide({ ...cfg, exemptRoles: [] }, id, []).allowed ? "allow" : "block",
          /** Wacht op een keuze van de beheerder (stand "goedkeuring nodig") */
          pending: Boolean(row) && !choice && !apps.has(id) && (cfg.defaultAi === "approve" || (changed && cfg.defaultAi === "block")),
          /** Het item in Te bevestigen, als het er is */
          pendingId: api.pending.open("client", id) ?? null,
          users,
          lastAt: users[0]?.lastAt ?? null,
        };
      });
      clients.sort((a, b) => String(b.lastAt ?? b.createdAt ?? "").localeCompare(String(a.lastAt ?? a.createdAt ?? "")));
      clients.sort((a, b) => Number(b.pending) - Number(a.pending));
      return c.json({ defaultAi: cfg.defaultAi, exemptRoles: cfg.exemptRoles.length, clients, mailEnabled: api.users.mailEnabled() });
    });
    // De keuze voor één client (keuzelijst per client, en de knoppen bij een wachtende client)
    r.put("/clients/:id", async (c) => {
      const { choice, revision } = (await c.req.json()) as { choice: State | null; revision?: string | null };
      const id = c.req.param("id");
      const row = clientRow(id);
      if (choice === "allow" && !row) return c.json({ error: CLIENT_GONE }, 404);
      if (choice === "allow" && revision && revision !== revisionOf(row!)) return c.json({ error: CLIENT_CHANGED }, 409);
      const valid = choice === "allow" || choice === "block" ? choice : null;
      setChoice(id, valid, row);
      if (valid) closeRequest(id, c.get("principal").name);
      api.log.info(`${c.get("principal").name}: client ${id} → ${choice ?? "default"}`);
      return c.json({ ok: true });
    });
  });

  api.texts("nl", TEXTS_NL);
  api.nav({ label: { en: "Allow AI tools", nl: "AI-tools toestaan" }, path: "", adminOnly: true });
}
