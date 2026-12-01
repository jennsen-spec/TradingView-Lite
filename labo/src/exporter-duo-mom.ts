// Exporteur MOM.SYNTH (#77, ex-DUO.MOM) — courbe d'équité mensuelle base 100 du duo de PRODUCTION.
//
// Reproduit à l'identique l'univers du rapport (cycleCalc.ts) : pan-canadien assaini,
// restreint aux secteurs Industrials + Technology, CDR selon etat.json, jeu de règles
// de production (etat.regles.jeu = c-duo-plaf5-p1-seance). Backtest honnête (univers
// market = titres radiés inclus, pas de biais du survivant), net de frais, interrupteur
// séance entière appliqué. LOCAL — non validé. Aucune cartouche consommée.

import { writeFileSync } from "node:fs";
import { chargerMarket, chargerReferences, chargerDividendes } from "./data.ts";
import { actionsCanadiennes, assainir } from "./qualite.ts";
import { definirReferenceRS } from "./indicateurs.ts";
import { chargerSecteurs, definirSecteurs, secteurDe } from "./secteurs.ts";
import { chargerEtfSectoriels, definirPortes } from "./etfSectoriels.ts";
import { chargerJeu } from "./regles.ts";
import { lancer, type MoisResultat } from "./moteur.ts";
import type { Serie } from "./data.ts";
import { lireEtat, calculerCycle } from "./cycleCalc.ts";

const SORTIE = "frontend/src/data/duo-mom.json";
const etat = lireEtat();

const refs = await chargerReferences();
definirReferenceRS(refs.get("XIU.TO")!);
await chargerDividendes();
const u = assainir(actionsCanadiennes(await chargerMarket()).univers).univers;
definirSecteurs(await chargerSecteurs(u.series.map((s) => s.ticker)));
definirPortes(await chargerEtfSectoriels());

const DUO = new Set(["Industrials", "Technology"]);
const CDR = new Set<string>(etat.regles.exclure_cdr ? etat.regles.cdr : []);
const duo = u.series.filter((s) => DUO.has(secteurDe(s.ticker)) && !CDR.has(s.ticker));

const regles = chargerJeu(etat.regles.jeu);
const tous = lancer({ ...u, series: duo }, regles, refs).mois;
// Fenêtre documentée (#52) : 2004-02 → aujourd'hui. Avant 2004, l'univers pan-canadien
// est trop mince (médiane ~13 titres éligibles) → courbe quasi plate, non représentative.
const DEBUT = "2004-02";
const mois = tous.filter((m: { next: string }) => m.next >= DEBUT);
if (mois.length === 0) { console.error("Aucun mois mesurable — abandon."); process.exit(1); }

// Courbe QUOTIDIENNE (base 100). Chaque jour, le panier détenu ce mois-là (retenus,
// équipondéré depuis le cours d'entrée) est valorisé. Les CLÔTURES MENSUELLES restent
// autoritatives (rendement net du moteur, frais + exécution à l'ouverture suivante =
// ×42,9 etc.) : on ancre la fin de chaque mois sur `net` en étalant l'écart frais/exec
// proportionnellement sur les jours (facteur f = net/brut). En liquidités : mois plat.
const R = new Map<string, Serie>(duo.map((s) => [s.ticker, s]));
const r4 = (x: number) => Number((x * 100).toFixed(4));

// Calendrier de bourse = union des dates de l'univers duo (pour densifier les mois cash).
const calSet = new Set<string>();
for (const s of duo) for (const d of s.dates) calSet.add(d);
const calendrier = [...calSet].sort();

const points: { time: string; open: number; high: number; low: number; close: number; volume: number }[] = [];
let equite = 1; // base 1, = dernière clôture quotidienne émise
for (const m of mois as MoisResultat[]) {
  const startE = equite;
  const jours = calendrier.filter((d) => d > m.reb && d <= m.next);
  if (m.investi && m.retenus.length) {
    const paniers: { s: Serie; entree: number }[] = [];
    for (const t of m.retenus) {
      const s = R.get(t); if (!s) continue;
      const ie = s.idx.get(m.reb); if (ie === undefined || !(s.close[ie] > 0)) continue;
      paniers.push({ s, entree: s.close[ie] });
    }
    const pathAt = (d: string) => { // indice brut du panier (1 à l'entrée)
      let somme = 0, n = 0;
      for (const { s, entree } of paniers) { const i = s.idx.get(d); if (i === undefined) continue; somme += s.close[i] / entree; n++; }
      return n ? somme / n : 1;
    };
    // Volume (#102) : dollars échangés ce jour-là sur les titres du panier (Σ clôture × volume).
    // Volume du MARCHÉ sur les titres détenus — pas le montant échangé par la stratégie.
    const volAt = (d: string) => {
      let v = 0;
      for (const { s } of paniers) { const i = s.idx.get(d); if (i !== undefined) v += s.close[i] * s.volume[i]; }
      return Math.round(v);
    };
    // Correction MULTIPLICATIVE (stable) : ratio c ≈ 1 qui ramène la fin du mois sur `net`
    // (frais + exécution à l'ouverture suivante), étalé en rampe sur les jours du mois.
    const c = (1 + m.net) / pathAt(m.next);
    const nd = jours.length;
    jours.forEach((d, k) => {
      const open = equite;
      const corr = 1 + (c - 1) * ((k + 1) / nd);
      const eq = startE * pathAt(d) * corr;
      points.push({ time: d, open: r4(open), high: r4(Math.max(open, eq)), low: r4(Math.min(open, eq)), close: r4(eq), volume: volAt(d) });
      equite = eq;
    });
  } else {
    // Mois en liquidités : plat (net = 0), un point par jour de bourse pour la densité.
    for (const d of jours) {
      points.push({ time: d, open: r4(equite), high: r4(equite), low: r4(equite), close: r4(equite), volume: 0 });
    }
  }
  equite = startE * (1 + m.net); // clôture mensuelle autoritative (corrige l'arrondi quotidien)
}

// Paniers EN COURS (#106) : le frontend les valorise EN DIRECT et les enchaîne, pour
// prolonger la courbe jusqu'à aujourd'hui. Le moteur ne clôt un mois qu'avec la séance
// d'exécution suivante, absente le soir du signal : le mois qui vient de finir y est
// encore « en cours ». D'où une SUITE : panier du dernier mois simulé (jusqu'au signal),
// puis panier du nouveau signal. L'export suivant remplace le premier par le net du moteur.
const lastNext = (mois[mois.length - 1] as MoisResultat).next;
const cycles = [await calculerCycle({ signal: lastNext })];
const recent = await calculerCycle();
if (recent.signal > lastNext) cycles.push(recent);
const paniers = cycles.map((cy, k) => ({
  debut: cy.signal,                          // valorisé à partir de la séance suivante
  fin: cycles[k + 1]?.signal ?? null,        // incluse ; null = jusqu'à aujourd'hui
  investi: cy.marche.investi,
  tickers: cy.detenus,                       // vide en liquidités
}));
const valeurDebut = r4(equite); // équité base 100 au dernier point figé

// Sanity-check affiché (à comparer aux documents : duo ~×40-53, pire baisse < 40 %).
let maxDD = 0, ddDate = "", sommet = 0;
for (const p of points) { const e = p.close / 100; if (e > sommet) sommet = e; const dd = e / sommet - 1; if (dd < maxDD) { maxDD = dd; ddDate = p.time; } }
const multiple = points[points.length - 1].close / 100;
const invest = mois.filter((m: MoisResultat) => m.investi).length;

writeFileSync(
  SORTIE,
  JSON.stringify(
    {
      _note: `Courbe d'équité QUOTIDIENNE base 100 du duo de production (${etat.regles.jeu}), univers pan-canadien assaini restreint à Industrials+Technology, dividendes inclus, net de frais (clôtures mensuelles autoritatives), interrupteur séance entière. Historique figé jusqu'au dernier point ; la suite est valorisée EN DIRECT par le frontend depuis 'paniers'. LOCAL — non validé, aucune cartouche.`,
      strategie: etat.regles.jeu,
      univers: "market-assaini · Industrials+Technology",
      base: 100,
      valeurDebut,
      paniers,
      points,
    },
    null,
    2,
  ) + "\n",
);

console.log(`OK — ${points.length} points quotidiens · ${points[0].time} → ${points[points.length - 1].time}`);
console.log(`   univers duo : ${duo.length} titres · multiple ×${multiple.toFixed(1)} · pire baisse ${(maxDD*100).toFixed(1)}% @ ${ddDate} · investi ${invest}/${mois.length}`);
for (const p of paniers) console.log(`   panier ${p.debut} → ${p.fin ?? "en cours"} : ${p.investi ? p.tickers.join(", ") : "LIQUIDITÉS"}`);
