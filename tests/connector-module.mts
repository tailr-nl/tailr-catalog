// Het deel van "@tailr/connector" dat de tests nodig hebben. In Tailr Core zit de module in de zandbak.
export const defineWebhook = <T,>(definition: T): T => definition;

/**
 * Het deel van big.js (de Decimal van Tailr Core) dat de code-functies gebruiken, met hele getallen:
 * exact bij plus, min en keer; delen en toFixed ronden half naar boven af, zoals big.js standaard doet.
 */
const SCALE = 30;
const ONE = 10n ** BigInt(SCALE);
const roundDiv = (a: bigint, b: bigint) => {
  const sign = a < 0n !== b < 0n ? -1n : 1n;
  const x = a < 0n ? -a : a, y = b < 0n ? -b : b;
  return sign * ((x * 2n + y) / (y * 2n));
};
type Num = Decimal | number | string;
export class Decimal {
  units: bigint;
  constructor(value: Num) {
    if (value instanceof Decimal) { this.units = value.units; return; }
    const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(String(value));
    if (!m || (m[3] ?? "").length > SCALE) throw new Error("[big.js] Invalid number");
    this.units = BigInt(m[2]! + (m[3] ?? "").padEnd(SCALE, "0")) * (m[1] ? -1n : 1n);
  }
  static of(units: bigint): Decimal { const d = new Decimal(0); d.units = units; return d; }
  plus(v: Num) { return Decimal.of(this.units + new Decimal(v).units); }
  minus(v: Num) { return Decimal.of(this.units - new Decimal(v).units); }
  times(v: Num) { return Decimal.of(roundDiv(this.units * new Decimal(v).units, ONE)); }
  div(v: Num) { return Decimal.of(roundDiv(this.units * ONE, new Decimal(v).units)); }
  neg() { return Decimal.of(-this.units); }
  eq(v: Num) { return this.units === new Decimal(v).units; }
  gt(v: Num) { return this.units > new Decimal(v).units; }
  lte(v: Num) { return this.units <= new Decimal(v).units; }
  lt(v: Num) { return this.units < new Decimal(v).units; }
  toNumber() { return Number(this.toFixed(15)); }
  round(dp = 0) { return new Decimal(this.toFixed(dp)); }
  toFixed(dp?: number): string {
    // Zonder aantal: alle cijfers, zonder nullen achteraan
    if (dp === undefined) return this.toFixed(SCALE).replace(/\.?0+$/, "");
    const n = roundDiv(this.units, 10n ** BigInt(SCALE - dp));
    const s = (n < 0n ? -n : n).toString().padStart(dp + 1, "0");
    return (n < 0n ? "-" : "") + s.slice(0, s.length - dp) + (dp ? "." + s.slice(-dp) : "");
  }
}
