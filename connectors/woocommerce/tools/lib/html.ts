/**
 * Controle van HTML die op de shop komt te staan: alleen gewone opmaak, afbeeldingen en links.
 * Weigert in plaats van op te schonen, zodat er nooit iets anders live komt dan de gebruiker zag.
 */
const TAGS = new Set("p br hr h1 h2 h3 h4 h5 h6 ul ol li dl dt dd a img strong b em i u s del ins sub sup small mark blockquote q cite code pre span div figure figcaption table caption thead tbody tfoot tr th td abbr time".split(" "));
const ATTRIBUTES = new Set("href src alt title class id rel target width height loading decoding srcset sizes colspan rowspan scope lang dir start reversed value datetime cite style".split(" "));
const TAG = /^<(\/?)([a-z][a-z0-9]*)((?:\s+[a-z][a-z0-9-]*(?:\s*=\s*(?:"[^"<>]*"|'[^'<>]*'))?)*)\s*\/?>/i;
const ATTRIBUTE = /([a-z][a-z0-9-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/gi;
const COMMENT = /^<!--(?!-?>)[^<>]*-->/;

/** Een gewoon adres: http(s), mailto, tel, of binnen de site. Een verborgen teken in het adres mag niet. */
function safeUrl(value: string): boolean {
  const url = value.trim();
  if (/[\u0000-\u0020\\]/.test(url) || /&(?!amp;|[a-z0-9_.~-]+=)/i.test(url)) return false;
  return /^(?:https?:\/\/|mailto:|tel:)/i.test(url) || !/^[^/?#]*:/.test(url);
}

/** De eerste reden om de HTML te weigeren, of undefined als alles mag. */
export function htmlProblem(html: string): string | undefined {
  for (let at = html.indexOf("<"); at !== -1; at = html.indexOf("<", at)) {
    // Een stuk van beperkte lengte houdt de controle snel; een tag is nooit langer
    const rest = html.slice(at, at + 10_000);
    const skip = COMMENT.exec(rest);
    if (skip) { at += skip[0].length; continue; }
    const tag = TAG.exec(rest);
    if (!tag) return "a < that does not start a normal tag (write &lt; for the character, and put attribute values between quotes)";
    const name = tag[2]!.toLowerCase();
    if (!TAGS.has(name)) return `the element <${name}>`;
    for (const [, rawName, double, single] of (tag[3] ?? "").matchAll(ATTRIBUTE)) {
      const attribute = rawName!.toLowerCase();
      const value = double ?? single ?? "";
      if (!ATTRIBUTES.has(attribute) && !/^(?:aria|data(?!-wp-))-[a-z0-9-]+$/.test(attribute)) return `the attribute ${attribute}`;
      if (["href", "src", "cite"].includes(attribute) && !safeUrl(value)) return `the address in ${attribute}`;
      if (attribute === "srcset" && !value.split(/,\s+/).every((part) => safeUrl(part.trim().split(/\s+/)[0] ?? ""))) return "the address in srcset";
      if (attribute === "style" && /[\\&@]|url\s*\(|expression|javascript|(?:^|;)\s*position/i.test(value)) return "the value of style";
    }
    at += tag[0].length;
  }
  return undefined;
}
