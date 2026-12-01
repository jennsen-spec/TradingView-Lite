// Instruments synthétiques du chart.
//
// 1) EQ.SYNTH (#76, ex-DOUDOU/HI.BOU) — la poche 5-ETF de Jean (60 actions / 10 oblig / 30 or), rebasée à 100,
//    calculée en direct depuis les cours réels des 5 ETF. Volume = somme des volumes ETF.
//    Poids NORMALISÉS (data/portefeuille.json) : le bundle public ne révèle que l'allocation.
//
// 2) MOM.SYNTH (#77/#79, ex-DUO.MOM) — courbe d'équité du backtest de la stratégie duo momentum de
//    production (c-duo-plaf5-p1-seance), base 100, MENSUELLE (OHLC), lue depuis
//    data/duo-mom.json. Régénérée chaque mois par l'Action rapport (phase 2). Stratégie
//    NON validée (biais du survivant, pas de stop) — étiquetée comme telle, pas par défaut.

import type { Candle } from "./indicators";
import type { SymbolHit } from "./api";

import portefeuille from "../data/portefeuille.json";

const WEIGHTS = (portefeuille as { weights: Record<string, number> }).weights;

export const ETF_TICKERS = ["ZEQT.TO", "VMO.TO", "HXS.TO", "ZAG.TO", "ZGLD.TO"];

export const SYNTH_SYMBOL = "EQ.SYNTH";
const SYNTH_NAME = "EQ.SYNTH — portefeuille 60 actions / 10 oblig / 30 or (base 100)";

// MOM.SYNTH — série QUOTIDIENNE pré-calculée (data/duo-mom.json) + paniers en cours.
// L'historique est figé jusqu'au dernier point ; la suite (`paniers`, #106) est valorisée
// EN DIRECT (fetch des titres des paniers). Glob vide si le fichier est absent → feature off.
type DuoPoint = { time: string; open: number; high: number; low: number; close: number; volume?: number };
type DuoPanier = { debut: string; fin: string | null; investi: boolean; tickers: string[] };
type DuoData = {
  valeurDebut?: number;
  paniers?: DuoPanier[];
  points: DuoPoint[];
};
const duoGlob = import.meta.glob<{ default: DuoData }>(
  "../data/duo-mom.json",
  { eager: true },
);
const DUO_DATA = Object.values(duoGlob)[0]?.default ?? null;
const DUO_SYMBOL = "MOM.SYNTH";
const DUO_NAME = "MOM.SYNTH — duo secteur momentum (backtest c-duo-plaf5-p1-seance · NON validé)";
const DUO_ENABLED = !!DUO_DATA && (DUO_DATA.points?.length ?? 0) > 0;

export function isSynthetic(sym: string): boolean {
  const s = sym.toUpperCase();
  return s === SYNTH_SYMBOL || (DUO_ENABLED && s === DUO_SYMBOL);
}

export function syntheticHits(query: string): SymbolHit[] {
  const all: SymbolHit[] = [
    { symbol: SYNTH_SYMBOL, name: SYNTH_NAME, exchange: "Synthétique", country: "Canada", type: "Performance", category: "fonds" },
  ];
  if (DUO_ENABLED) {
    all.push({ symbol: DUO_SYMBOL, name: DUO_NAME, exchange: "Synthétique · backtest", country: "Canada", type: "Backtest", category: "fonds" });
  }
  const q = query.trim().toLowerCase();
  if (!q) return all;
  return all.filter((h) => (h.symbol + " " + h.name + " portefeuille duo momentum").toLowerCase().includes(q));
}

// ---------- Fiche détail (remplace les stats Yahoo, vides pour un synthétique) ----------

export interface SyntheticDetail {
  name: string;
  typeLine: string;        // « Portefeuille synthétique · base 100 · CAD »
  descLabel: string;       // « Composition » | « Stratégie »
  descValue: string;
  badge: string | null;    // avertissement (MOM.SYNTH : non validé)
}

export function syntheticDetail(sym: string): SyntheticDetail | null {
  const s = sym.toUpperCase();
  if (s === SYNTH_SYMBOL) {
    return {
      name: SYNTH_NAME,
      typeLine: "Portefeuille synthétique · base 100 · CAD",
      descLabel: "Composition",
      descValue: "60 % actions · 10 % oblig · 30 % or (5 ETF)",
      badge: null,
    };
  }
  if (DUO_ENABLED && s === DUO_SYMBOL) {
    return {
      name: DUO_NAME,
      typeLine: "Backtest de stratégie · base 100 · mensuel · CAD",
      descLabel: "Stratégie",
      descValue: "Duo secteur momentum (Indus. + Tech) · 10 lignes · plafond 5/secteur · interrupteur séance MM150 · volume en $ CA des titres détenus",
      badge: "NON validé — biais du survivant, pas de stop",
    };
  }
  return null;
}

export interface SyntheticMetrics {
  multiple: number;         // valeur actuelle / base 100
  totalReturnPct: number;
  cagrPct: number;
  maxDrawdownPct: number;   // ≤ 0
  from: string;
  to: string;
}

// Métriques calculées depuis la série (base 100). Rien n'est dupliqué : ce sont les
// mêmes bougies que le graphe. CAGR annualisé sur l'écart de dates première→dernière.
export function syntheticMetrics(candles: Candle[]): SyntheticMetrics | null {
  if (candles.length < 2) return null;
  const first = candles[0], last = candles[candles.length - 1];
  const multiple = last.close / 100;
  const t0 = new Date((first.time as string) + "T00:00:00Z").getTime();
  const t1 = new Date((last.time as string) + "T00:00:00Z").getTime();
  const years = Math.max((t1 - t0) / (365.25 * 86400000), 1e-6);
  let peak = -Infinity, maxDD = 0;
  for (const c of candles) { if (c.close > peak) peak = c.close; const dd = c.close / peak - 1; if (dd < maxDD) maxDD = dd; }
  return {
    multiple,
    totalReturnPct: (multiple - 1) * 100,
    cagrPct: (Math.pow(multiple, 1 / years) - 1) * 100,
    maxDrawdownPct: maxDD * 100,
    from: first.time as string,
    to: last.time as string,
  };
}

// ---------- Moteur ----------

type EtfDaily = Record<string, Candle[]>;

function mk(time: string, o: number, h: number, l: number, c: number, v: number): Candle {
  return { time, open: o, high: Math.max(o, h, c), low: Math.min(o, l, c), close: c, volume: v };
}

// EQ.SYNTH : valeur OHLC + volume du panier jour par jour (démarre quand les 5 ETF ont tous des données).
function basketCandles(weights: Record<string, number>, etf: EtfDaily): Candle[] {
  const tickers = Object.keys(weights).filter((t) => (etf[t]?.length ?? 0) > 0 && weights[t] > 0);
  if (tickers.length === 0) return [];
  const startDate = tickers.map((t) => etf[t][0].time as string).reduce((a, b) => (a > b ? a : b));
  const dateSet = new Set<string>();
  for (const t of tickers) for (const c of etf[t]) if ((c.time as string) >= startDate) dateSet.add(c.time as string);
  const timeline = [...dateSet].sort();

  const ptr: Record<string, number> = {};
  const last: Record<string, Candle | null> = {};
  for (const t of tickers) { ptr[t] = 0; last[t] = null; }

  const out: Candle[] = [];
  for (const date of timeline) {
    let o = 0, h = 0, l = 0, c = 0, vol = 0, ok = true;
    for (const t of tickers) {
      const arr = etf[t];
      while (ptr[t] < arr.length && (arr[ptr[t]].time as string) <= date) { last[t] = arr[ptr[t]]; ptr[t]++; }
      const m = last[t];
      if (!m) { ok = false; break; }
      const w = weights[t];
      o += w * m.open; h += w * m.high; l += w * m.low; c += w * m.close;
      vol += m.volume;
    }
    if (ok) out.push(mk(date, o, h, l, c, vol));
  }
  return out;
}

function rebase100(candles: Candle[]): Candle[] {
  if (candles.length === 0) return [];
  const base = candles[0].close;
  if (!(base > 0)) return candles;
  const k = 100 / base;
  return candles.map((c) => mk(c.time as string, c.open * k, c.high * k, c.low * k, c.close * k, c.volume));
}

// MOM.SYNTH — historique QUOTIDIEN figé (base 100), calculé par l'exporteur.
// Volume (#102) = dollars échangés sur les titres du panier (Σ clôture × volume), 0 en liquidités.
function duoHistory(): Candle[] {
  if (!DUO_DATA) return [];
  return DUO_DATA.points.map((p) => mk(p.time, p.open, p.high, p.low, p.close, p.volume ?? 0));
}

// Séances de référence : en liquidités il n'y a plus de titres d'où lire le calendrier (#106).
const DUO_CALENDRIER = "XSP.TO";

// Titres à charger pour valoriser les paniers en cours. Vide si la feature est absente.
export function duoBasketTickers(): string[] {
  const paniers = DUO_ENABLED ? DUO_DATA?.paniers ?? [] : [];
  if (!paniers.length) return [];
  return [...new Set([...paniers.flatMap((p) => p.tickers), DUO_CALENDRIER])];
}

// Un panier valorisé jour par jour sur ]debut, fin], base 100, depuis `depart`.
// En liquidités : un point plat par séance, volume 0.
function segmentPanier(p: DuoPanier, depart: number, stocks: Record<string, Candle[]>): Candle[] {
  const dedans = (d: string) => d > p.debut && (p.fin === null || d <= p.fin);
  if (!p.investi) {
    return (stocks[DUO_CALENDRIER] ?? [])
      .filter((c) => dedans(c.time as string))
      .map((c) => mk(c.time as string, depart, depart, depart, depart, 0));
  }
  // Cours d'entrée par titre (dernière clôture ≤ début) + index date→clôture.
  const entries: Record<string, number> = {};
  const closeAt: Record<string, Map<string, number>> = {};
  const dollarsAt: Record<string, Map<string, number>> = {};
  const daysSet = new Set<string>();
  for (const t of p.tickers) {
    const arr = stocks[t];
    if (!arr?.length) continue;
    let entree = 0;
    const m = new Map<string, number>();
    const v = new Map<string, number>();
    for (const c of arr) {
      const d = c.time as string;
      m.set(d, c.close);
      v.set(d, c.close * c.volume);
      if (d <= p.debut) entree = c.close;
      else if (dedans(d)) daysSet.add(d);
    }
    if (entree > 0) { entries[t] = entree; closeAt[t] = m; dollarsAt[t] = v; }
  }
  const noms = Object.keys(entries);
  const out: Candle[] = [];
  let prev = depart;
  for (const d of [...daysSet].sort()) {
    let somme = 0, n = 0, vol = 0;
    for (const t of noms) { const cl = closeAt[t].get(d); if (cl == null) continue; somme += cl / entries[t]; n++; vol += dollarsAt[t].get(d) ?? 0; }
    if (!n) continue;
    const eq = depart * (somme / n); // base 100
    out.push(mk(d, prev, Math.max(prev, eq), Math.min(prev, eq), eq, Math.round(vol)));
    prev = eq;
  }
  return out;
}

// Suite EN DIRECT : les paniers s'enchaînent, chacun repart de la dernière valeur du précédent.
function duoTail(stocks: Record<string, Candle[]>): Candle[] {
  const out: Candle[] = [];
  let valeur = DUO_DATA?.valeurDebut ?? 0;
  for (const p of DUO_DATA?.paniers ?? []) {
    const seg = segmentPanier(p, valeur, stocks);
    if (seg.length) valeur = seg[seg.length - 1].close;
    out.push(...seg);
  }
  return out;
}

// MOM.SYNTH complet = historique figé + point courant en direct, agrégé à l'intervalle.
export function computeDuoMom(stocks: Record<string, Candle[]>, interval: string): { candles: Candle[]; currency: string; name: string } {
  const daily = [...duoHistory(), ...duoTail(stocks)];
  return { candles: aggregateInterval(daily, interval), currency: "CAD", name: DUO_NAME };
}

// ---------- Agrégation d'intervalle (journalier/mensuel → hebdo/mensuel/…) ----------

function weekKey(t: string): string {
  const d = new Date(t + "T00:00:00Z");
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day + 3);
  const firstThu = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  const week = 1 + Math.round(((d.getTime() - firstThu.getTime()) / 86400000 - 3 + ((firstThu.getUTCDay() + 6) % 7)) / 7);
  return `${d.getUTCFullYear()}-W${week}`;
}

const BUCKET: Record<string, (t: string) => string> = {
  "1w": weekKey,
  "1mo": (t) => t.slice(0, 7),
  "3mo": (t) => { const d = new Date(t + "T00:00:00Z"); return `${d.getUTCFullYear()}-Q${Math.floor(d.getUTCMonth() / 3)}`; },
  "6mo": (t) => { const d = new Date(t + "T00:00:00Z"); return `${d.getUTCFullYear()}-S${d.getUTCMonth() < 6 ? 0 : 1}`; },
  "12mo": (t) => new Date(t + "T00:00:00Z").getUTCFullYear().toString(),
};

function aggregate(daily: Candle[], bucketFn: (t: string) => string): Candle[] {
  const out: Candle[] = [];
  let cur: Candle | null = null;
  let key: string | null = null;
  for (const c of daily) {
    const k = bucketFn(c.time as string);
    if (cur && k === key) {
      cur.high = Math.max(cur.high, c.high);
      cur.low = Math.min(cur.low, c.low);
      cur.close = c.close;
      cur.volume += c.volume;
    } else {
      if (cur) out.push(cur);
      cur = { ...c };
      key = k;
    }
  }
  if (cur) out.push(cur);
  return out;
}

function aggregateInterval(daily: Candle[], interval: string): Candle[] {
  const b = BUCKET[interval];
  return b ? aggregate(daily, b) : daily;
}

// ---------- API du module ----------

export function computeSynthetic(sym: string, etf: EtfDaily, interval: string): { candles: Candle[]; currency: string; name: string } | null {
  // MOM.SYNTH est assemblé par computeDuoMom (historique + point courant live) côté api.ts.
  if (sym.toUpperCase() !== SYNTH_SYMBOL) return null;
  const daily = rebase100(basketCandles(WEIGHTS, etf));
  return { candles: aggregateInterval(daily, interval), currency: "CAD", name: SYNTH_NAME };
}
