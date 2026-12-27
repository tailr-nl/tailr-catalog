/**
 * Mededeling (#194, eerder in de kern als #80).
 *
 * Een beheerder zet een korte tekst bovenaan elke pagina (plek banner, haakje F), eventueel per
 * taal, met een einddatum en een doelgroep: iedereen, of alleen bepaalde rollen. Iedereen kan hem
 * wegklikken (als de beheerder dat toestaat); een nieuwe versie verschijnt dan weer.
 *
 * De kern tekent het blok met zijn veilige markdown-omzetter: geen HTML van de plugin op de pagina.
 */
import { randomBytes } from "node:crypto";
import type { PluginApi, SlotContent } from "@tailr/plugin";

type Audience = "everyone" | "roles";
type Tone = "info" | "success" | "warning";
const TONES: Tone[] = ["info", "success", "warning"];
const MAX_TEXT = 2_000;

/** De mededeling zoals de banner hem gebruikt, samengesteld uit de velden van de instellingenpagina. */
export interface Announcement {
  /** Markdown; Nederlands verplicht, Engels optioneel (anders ziet iedereen het Nederlands) */
  text: { nl: string; en?: string };
  /** Laatste dag waarop hij te zien is (JJJJ-MM-DD, tijdzone van de server), of null: geen einde */
  until: string | null;
  /** everyone: iedereen; roles: alleen de rollen hieronder, dus niemand als er geen meer over is */
  audience: Audience;
  roles: string[];
  tone: Tone;
  /** Mag iemand hem wegklikken */
  dismissible: boolean;
  /** Elke wijziging een nieuwe versie: wie de vorige wegklikte, ziet de nieuwe weer */
  version: string;
  at: string;
  by: string;
}

/** Wie de mededeling het laatst wijzigde, en de versie voor het wegklikken (sleutel "meta"). */
interface Meta {
  version: string;
  at: string;
  by: string;
}

const TEXTS_NL: Record<string, string> = {
  "Only users can dismiss the announcement.": "Alleen gebruikers kunnen de mededeling sluiten.",
  "This announcement cannot be dismissed.": "Deze mededeling kun je niet sluiten.",
  "Announcement": "Mededeling",
  "A short announcement at the top of every page, for everyone or for certain roles.": "Een korte mededeling bovenaan elke pagina, voor iedereen of voor bepaalde rollen.",
  "Loading…": "Laden…",
  "Preview": "Voorbeeld",
  "There is no announcement right now.": "Er staat nu geen mededeling.",
  "Visible to everyone.": "Te zien voor iedereen.",
  "Visible to {n} role(s).": "Te zien voor {n} rol(len).",
  "No role is selected, for example because the role was deleted: nobody sees the announcement. Choose a role or Everyone on the Settings tab.": "Er is geen rol gekozen, bijvoorbeeld omdat de rol is verwijderd: niemand ziet de mededeling. Kies een rol of Iedereen op het tabblad Instellingen.",
  "Up to and including {date}.": "Tot en met {date}.",
  "Expired on {date}: nobody sees it anymore.": "Verlopen op {date}: niemand ziet hem nog.",
  "The end date {date} is not valid: nobody sees the announcement. Use YYYY-MM-DD, e.g. 2026-12-31.": "De einddatum {date} klopt niet: niemand ziet de mededeling. Gebruik JJJJ-MM-DD, bijv. 2026-12-31.",
  "Dismissed {n} times.": "{n} keer weggeklikt.",
  "Message from {name}, {date}": "Bericht van {name}, {date}",
};

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
/** Een echte dag als JJJJ-MM-DD (dus geen 31 februari). */
const isDate = (s: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};
/** De einddatum als JJJJ-MM-DD; ook DD-MM-JJJJ (zoals je hem in het Nederlands typt). Leeg: null; ongeldig: undefined. */
const normaliseDate = (raw: unknown): string | null | undefined => {
  if (raw === undefined || raw === null || (typeof raw === "string" && !raw.trim())) return null;
  if (typeof raw !== "string") return undefined;
  const s = raw.trim();
  const dmy = /^(\d{1,2})-(\d{1,2})-(\d{4})$/.exec(s);
  const iso = dmy ? `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}` : s;
  return isDate(iso) ? iso : undefined;
};
const day = (iso: string, locale: string) => new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString(locale === "nl" ? "nl-NL" : "en-GB", { day: "numeric", month: "long", year: "numeric" });

export function register(api: PluginApi) {
  api.migrate([
    `CREATE TABLE tp_mededeling_dismissed (
      user_id TEXT NOT NULL,
      version TEXT NOT NULL,
      at TEXT NOT NULL,
      PRIMARY KEY (user_id, version)
    )`,
  ]);

  // Van 1.1.x: het object "announcement" eenmalig naar de losse sleutels (als die nog leeg zijn)
  // en "meta". Vóór define, want daarna geeft get voor een leeg veld de standaard.
  const legacy = api.settings.get<Announcement>("announcement");
  if (legacy && typeof legacy === "object") {
    const values: Record<string, unknown> = {
      textNl: typeof legacy.text?.nl === "string" ? legacy.text.nl : undefined,
      textEn: typeof legacy.text?.en === "string" ? legacy.text.en : undefined,
      until: typeof legacy.until === "string" ? legacy.until : undefined,
      roles: Array.isArray(legacy.roles) ? legacy.roles.filter((r) => typeof r === "string") : undefined,
      tone: TONES.includes(legacy.tone) ? legacy.tone : undefined,
      dismissible: typeof legacy.dismissible === "boolean" ? legacy.dismissible : undefined,
    };
    const moved = Object.keys(values).filter((key) => values[key] !== undefined && api.settings.get(key) === undefined);
    for (const key of moved) api.settings.set(key, values[key]);
    if (!api.settings.get("meta") && legacy.version) api.settings.set("meta", { version: legacy.version, at: legacy.at, by: legacy.by } satisfies Meta);
    api.settings.remove("announcement");
    api.log.info(`announcement moved to the settings page of Tailr Core: ${moved.join(", ") || "nothing"}`);
  }

  // Van vóór 1.3.0: "Voor wie" bestond nog niet. Altijd opslaan, zodat onChange alleen een echte keuze als wijziging ziet.
  const storedRoles = () => {
    const roles = api.settings.get<unknown>("roles");
    return Array.isArray(roles) ? roles.map(String) : [];
  };
  if (api.settings.get("audience") === undefined) api.settings.set("audience", storedRoles().length ? "roles" : "everyone");

  api.settings.define({
    fields: [
      {
        name: "textNl",
        type: "markdown",
        label: { en: "Text (Dutch)", nl: "Tekst (Nederlands)" },
        description: { en: "Markdown: **bold**, *italic*, [text](https://…) and lists. HTML is not executed. Empty: no announcement.", nl: "Markdown: **vet**, *cursief*, [tekst](https://…) en lijsten. HTML wordt niet uitgevoerd. Leeg: geen mededeling." },
        maxLength: MAX_TEXT,
      },
      {
        name: "textEn",
        type: "markdown",
        label: { en: "Text (English)", nl: "Tekst (Engels)" },
        description: { en: "Empty: people who use English see the Dutch text.", nl: "Leeg: wie Engels gebruikt, ziet de Nederlandse tekst." },
        maxLength: MAX_TEXT,
      },
      {
        name: "until",
        type: "text",
        label: { en: "End date", nl: "Einddatum" },
        description: { en: "Up to and including this day, as YYYY-MM-DD (or DD-MM-YYYY). Empty: until you remove the text.", nl: "Tot en met deze dag, als JJJJ-MM-DD (of DD-MM-JJJJ). Leeg: tot je de tekst weghaalt." },
        placeholder: "2026-12-31",
        maxLength: 10,
      },
      {
        name: "audience",
        type: "select",
        label: { en: "For whom", nl: "Voor wie" },
        options: [
          { value: "everyone", label: { en: "Everyone", nl: "Iedereen" } },
          { value: "roles", label: { en: "Only the roles below", nl: "Alleen de rollen hieronder" } },
        ],
        default: "everyone",
      },
      {
        name: "roles",
        type: "roles",
        label: { en: "Roles", nl: "Rollen" },
        description: { en: "Choosing a role limits the announcement to the chosen roles. No role chosen or left: nobody sees it, until you choose a role or Everyone.", nl: "Kies je een rol, dan is de mededeling alleen voor de gekozen rollen. Is er geen rol gekozen of meer over, dan ziet niemand hem, tot je een rol of Iedereen kiest." },
      },
      {
        name: "tone",
        type: "select",
        label: { en: "Colour", nl: "Kleur" },
        options: [
          { value: "info", label: { en: "Information", nl: "Informatie" } },
          { value: "success", label: { en: "Good news", nl: "Goed nieuws" } },
          { value: "warning", label: { en: "Warning", nl: "Waarschuwing" } },
        ],
        default: "info",
      },
      {
        name: "dismissible",
        type: "boolean",
        label: { en: "Allow dismissing", nl: "Wegklikken toestaan" },
        description: { en: "Someone who dismisses it only sees it again when you change the announcement.", nl: "Iemand die hem wegklikt, ziet hem pas weer als je de mededeling wijzigt." },
        default: true,
      },
    ],
    // Elke wijziging is een nieuwe versie: wie de vorige wegklikte, ziet hem weer; oude wegklikken vervallen
    onChange: (values, changed, ctx) => {
      // Voor wie en de rollen op elkaar afstemmen. Zonder rollen blijft "roles" staan (een verwijderde rol valt bij
      // het opslaan weg, en telt dan als wijziging): iedereen is altijd een eigen keuze, en die gaat voor.
      if (storedRoles().length) {
        if (changed.includes("audience") && values.audience === "everyone") api.settings.set("roles", []);
        else api.settings.set("audience", "roles");
      }
      const meta: Meta = { version: randomBytes(6).toString("hex"), at: new Date().toISOString(), by: ctx.principal.name };
      api.settings.set("meta", meta);
      api.db.run("DELETE FROM tp_mededeling_dismissed WHERE version <> ?", meta.version);
      const m = current();
      if (!m) api.log.info(`${ctx.principal.name} removed the announcement`);
      else api.log.info(`${ctx.principal.name} changed the announcement (${changed.join(", ")})${m.audience === "roles" ? ` for ${m.roles.length} role(s)` : " for everyone"}${m.until ? ` up to and including ${m.until}` : ""}`);
      if (typeof values.until === "string" && values.until.trim() && normaliseDate(values.until) === undefined) api.log.warn(`The end date "${values.until}" is not valid; nobody sees the announcement until you change it (YYYY-MM-DD).`);
    },
  });

  /** De mededeling uit de velden; null als er geen Nederlandse tekst is. */
  function current(): (Announcement & { badDate?: string }) | null {
    const v = api.settings.values();
    const nl = typeof v.textNl === "string" ? v.textNl.trim() : "";
    if (!nl) return null;
    const en = typeof v.textEn === "string" ? v.textEn.trim() : "";
    const until = normaliseDate(v.until);
    const meta = api.settings.get<Meta>("meta");
    return {
      text: { nl, ...(en ? { en } : {}) },
      until: until ?? null,
      ...(until === undefined ? { badDate: String(v.until) } : {}),
      audience: v.audience === "roles" || (Array.isArray(v.roles) && v.roles.length) ? "roles" : "everyone",
      roles: Array.isArray(v.roles) ? v.roles : [],
      tone: TONES.includes(v.tone as Tone) ? (v.tone as Tone) : "info",
      dismissible: v.dismissible !== false,
      version: meta?.version ?? "1",
      at: meta?.at ?? new Date(0).toISOString(),
      by: meta?.by ?? "",
    };
  }
  /** Verlopen, of een einddatum die niet klopt: niet tonen */
  const expired = (m: Announcement & { badDate?: string }) => Boolean(m.badDate) || Boolean(m.until && today() > m.until);
  /** Wie hem nu ziet: niet verlopen, en voor iedereen of met een van de rollen */
  const visibleTo = (m: Announcement & { badDate?: string }, roleIds: string[]) => !expired(m) && (m.audience === "everyone" || m.roles.some((r) => roleIds.includes(r)));
  const dismissedCount = (m: Announcement) => api.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM tp_mededeling_dismissed WHERE version = ?", m.version)?.n ?? 0;

  /** Het blok voor de banner: de tekst met wie hem schreef, wegklikken en (voor beheerders) aanpassen. */
  function block(m: Announcement, opts: { isAdmin: boolean; dismiss: boolean }): SlotContent {
    const footer = (l: "nl" | "en") => (!m.by ? "" : l === "nl" ? `\n\n_Bericht van ${m.by}, ${day(m.at, "nl")}_` : `\n\n_Message from ${m.by}, ${day(m.at, "en")}_`);
    return {
      id: "announcement",
      tone: m.tone,
      text: { nl: `${m.text.nl}${footer("nl")}`, ...(m.text.en ? { en: `${m.text.en}${footer("en")}` } : {}) },
      actions: [
        ...(opts.dismiss ? [{ id: "dismiss", label: { en: "Dismiss", nl: "Sluiten" }, post: "dismiss" }] : []),
        ...(opts.isAdmin ? [{ id: "edit", label: { en: "Edit", nl: "Aanpassen" }, href: "/plugins/mededeling" }] : []),
      ],
    };
  }

  api.slots.register("banner", (user) => {
    const m = current();
    if (!m || !visibleTo(m, user.roleIds)) return null;
    if (m.dismissible && api.db.get("SELECT 1 FROM tp_mededeling_dismissed WHERE user_id = ? AND version = ?", user.id, m.version)) return null;
    return block(m, { isAdmin: user.isAdmin, dismiss: m.dismissible });
  });

  api.routes((r) => {
    // Wegklikken: alleen deze versie, alleen voor deze gebruiker
    r.post("/dismiss", (c) => {
      const p = c.get("principal");
      if (p.type !== "user") return c.json({ error: "Only users can dismiss the announcement." }, 403);
      const m = current();
      // Niet (meer) te zien voor deze gebruiker: er valt niets weg te klikken
      if (!m || !visibleTo(m, p.roleIds)) return c.json({ ok: true });
      if (!m.dismissible) return c.json({ error: "This announcement cannot be dismissed." }, 409);
      api.db.run("INSERT OR IGNORE INTO tp_mededeling_dismissed (user_id, version, at) VALUES (?, ?, ?)", p.id, m.version, new Date().toISOString());
      return c.json({ ok: true });
    });
  });

  api.adminRoutes((r) => {
    // Voor het scherm: hoe de mededeling er nu voor staat, met het voorbeeld in de taal van de
    // beheerder (dezelfde omzetter als de banner). Wijzigen gebeurt op de instellingenpagina van de kern.
    r.get("/status", (c) => {
      const m = current();
      // Een verwijderde rol staat nog in de instelling tot de volgende keer opslaan, maar telt hier niet mee
      if (m) {
        const existing = new Set(api.db.all<{ id: string }>("SELECT id FROM tc_roles").map((x) => x.id));
        m.roles = m.roles.filter((id) => existing.has(id));
      }
      const locale = c.req.query("locale") === "en" ? "en" : "nl";
      const text = m ? (locale === "en" && m.text.en) || m.text.nl : "";
      return c.json({ announcement: m, expired: m ? expired(m) : false, dismissed: m ? dismissedCount(m) : 0, today: today(), html: text ? api.markdown.render(text) : "" });
    });
  });

  api.texts("nl", TEXTS_NL);
  api.nav({ label: { en: "Announcement", nl: "Mededeling" }, path: "", adminOnly: true });
}
