// Synchronisation cloud des préférences (Supabase, app mono-utilisateur).
// Une ligne par clé localStorage. On hydrate localStorage depuis le cloud AU DÉMARRAGE
// (avant le montage React), puis on miroir chaque sauvegarde vers le cloud (débounce).
// Les composants continuent de lire/écrire localStorage de façon synchrone, sans changement.
//
// #48 — Réconciliation. Trois fuites corrigées :
//   1. `updated_at` était stocké mais jamais lu → aucune notion de « qui est le plus récent ».
//   2. Les effets de montage (`useEffect(() => save(x), [x])`) repoussaient l'état initial
//      vers le cloud à chaque démarrage : une écriture serveur était écrasée par un simple
//      rechargement, ou par un onglet resté ouvert avec un état périmé.
//   3. Les tableaux (collections, dessins) étaient remplacés en bloc → une entrée créée
//      côté serveur disparaissait. On fusionne désormais par `id`.
//
// #107 — Un appareil en retard écrasait le cloud. Si la lecture du démarrage dépassait son
// délai, l'app montait sur sa vieille copie et la renvoyait comme une nouveauté. Désormais :
//   · tant que le cloud n'a pas été lu, rien ne part avant un geste de l'utilisateur ;
//   · une écriture relit toujours le cloud et n'y porte que ce qui a changé ici (`fusion.ts`) ;
//   · une lecture en erreur est une ERREUR, plus jamais « le cloud est vide ».

import { fusionner, mergeById } from "./fusion";

const PREFS_URL = "https://cucshrxmtwwizzzqthcj.supabase.co/functions/v1/tvlite-api/prefs";
const PREFS_KEY = "sb_publishable_mbSe0WzTCQixT5Do_WILRg_U2F6DgTE"; // clé publishable (publique)
const headers = { apikey: PREFS_KEY, "Content-Type": "application/json" };

// Seules les clés TVLite sont synchronisées.
const isSynced = (k: string) => k.startsWith("tvlike:");

// Clés dont la valeur est un tableau d'objets `{id}` → fusionnables entrée par entrée.
const isMergeable = (k: string) => k === "tvlike:collections" || k.startsWith("tvlike:drawings:") || k.startsWith("tvlike:drawsets:");

// Méta locales. Préfixe volontairement HORS `tvlike:` → jamais synchronisées vers le cloud.
const TS_KEY = "tvlite__sync_ts";     // { clé: horodatage de la dernière écriture locale }
const SEEN_KEY = "tvlite__sync_seen"; // { clé: [ids déjà vus] } → distingue « créé ailleurs » de « supprimé ici »

type Remote = { id: string; value: string; updated_at?: string };

const readMap = (k: string): Record<string, string> => {
  try { const r = JSON.parse(localStorage.getItem(k) || "{}"); return r && typeof r === "object" ? r : {}; } catch { return {}; }
};
const writeMap = (k: string, m: unknown) => { try { localStorage.setItem(k, JSON.stringify(m)); } catch { /* quota */ } };

const readSeen = (): Record<string, string[]> => {
  try { const r = JSON.parse(localStorage.getItem(SEEN_KEY) || "{}"); return r && typeof r === "object" ? r : {}; } catch { return {}; }
};

// Dernier état de l'app connu de la synchro, par clé → sert à ne PAS repousser un état
// inchangé, et à savoir ce que l'app a réellement modifié.
const base: Record<string, string> = {};
// Dernière valeur écrite au cloud (peut contenir des entrées venues d'ailleurs).
const envoye: Record<string, string> = {};
// `id` connus au démarrage. Figé : ceux vus en cours de session passent par `base`.
let vusAuDemarrage: Record<string, string[]> = {};

let reconcilie = false; // le cloud a-t-il été lu en entier depuis l'ouverture ?
let geste = false;      // l'utilisateur a-t-il touché à l'app ?
for (const ev of ["pointerdown", "keydown"]) window.addEventListener(ev, () => { geste = true; }, { capture: true });

const idsOf = (json: string): string[] => {
  try { const a = JSON.parse(json); return Array.isArray(a) ? a.map((e) => e?.id).filter((x): x is string => typeof x === "string") : []; } catch { return []; }
};

// Marque une clé comme écrite localement à `iso`, et mémorise les `id` présents.
function stamp(key: string, value: string, iso: string) {
  const ts = readMap(TS_KEY); ts[key] = iso; writeMap(TS_KEY, ts);
  if (isMergeable(key)) { const seen = readSeen(); seen[key] = idsOf(value); writeMap(SEEN_KEY, seen); }
}

async function fetchPrefs(signal?: AbortSignal, id?: string): Promise<Remote[]> {
  const url = `${PREFS_URL}?meta=1${id ? `&id=${encodeURIComponent(id)}` : ""}`;
  const res = await fetch(url, { headers, signal });
  if (!res.ok) throw new Error(`prefs GET : ${res.status}`);
  const body = await res.json();
  if (Array.isArray(body)) return body as Remote[];
  // Repli : ancienne forme {id: value} (fonction pas encore déployée) → pas d'horodatage.
  return Object.entries(body ?? {}).map(([k, v]) => ({ id: k, value: String(v) }));
}

// Démarrage : réconcilie cloud ↔ local. Échec/hors-ligne = on garde le local.
export async function hydrateFromCloud(timeoutMs = 2500): Promise<void> {
  vusAuDemarrage = readSeen();
  // Point de départ si le cloud ne répond pas : ce que l'appareil avait déjà.
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && isSynced(k)) base[k] = localStorage.getItem(k) ?? "";
  }
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    const rows = await fetchPrefs(ctrl.signal);
    clearTimeout(t);

    const ts = readMap(TS_KEY);
    const seen = vusAuDemarrage;

    for (const row of rows) {
      if (!isSynced(row.id) || typeof row.value !== "string") continue;
      const local = localStorage.getItem(row.id);

      // Rien en local → on adopte.
      if (local == null) {
        localStorage.setItem(row.id, row.value);
        stamp(row.id, row.value, row.updated_at ?? new Date().toISOString());
        base[row.id] = row.value;
        continue;
      }

      // Le local a-t-il été écrit après la version distante ?
      const localTs = ts[row.id];
      const localIsNewer = !!localTs && !!row.updated_at && localTs > row.updated_at;

      // Le distant est plus récent → il gagne, mais on ne perd pas les entrées locales :
      // pour les clés fusionnables, on repart du distant et on y remet le local inconnu de lui.
      // Le local est plus récent → il gagne, mais on récupère quand même les entrées
      // créées ailleurs (c'est le cas du pipeline mensuel qui écrit pendant qu'un onglet est ouvert).
      //
      // #91 — `seen` est passé des DEUX côtés. « Absent de l'autre côté » recouvre deux cas
      // opposés : créé ici et pas encore poussé (à garder) ou supprimé là-bas (à ne pas
      // ressusciter). C'est `seen` — les ids déjà connus de la synchro — qui les distingue.
      // Sans lui, l'appareil qui détenait l'ancienne copie annulait toute suppression faite
      // ailleurs, puis la repoussait au cloud : les dessins s'empilaient.
      const next = isMergeable(row.id)
        ? (localIsNewer
            ? mergeById(local, row.value, seen[row.id] ?? [])
            : mergeById(row.value, local, seen[row.id] ?? []))
        : (localIsNewer ? local : row.value);

      if (next !== local) localStorage.setItem(row.id, next);
      stamp(row.id, next, localIsNewer ? (localTs as string) : (row.updated_at ?? new Date().toISOString()));
      base[row.id] = next;
    }
    // Clés que le cloud ne connaît pas : à envoyer dès la première sauvegarde.
    const connues = new Set<string>(rows.map((r) => r.id));
    for (const k of Object.keys(base)) if (!connues.has(k)) delete base[k];
    reconcilie = true;
  } catch {
    /* timeout / hors-ligne → on garde le localStorage local, `reconcilie` reste faux */
  }
}

// Miroir d'une clé vers le cloud (débounce 800 ms par clé, un seul envoi à la fois).
const timers: Record<string, ReturnType<typeof setTimeout>> = {};
const files: Record<string, Promise<void>> = {};
export function syncToCloud(key: string): void {
  if (!isSynced(key)) return;
  // Cloud pas lu et personne n'a touché à l'app : c'est un effet de montage, qui ne porte
  // qu'une vieille copie ou des valeurs par défaut. Point de départ, pas modification.
  if (!reconcilie && !geste) {
    const v = localStorage.getItem(key);
    if (v != null) base[key] = v;
    return;
  }
  clearTimeout(timers[key]);
  timers[key] = setTimeout(() => {
    files[key] = (files[key] ?? Promise.resolve()).then(() => envoyer(key));
  }, 800);
}

async function envoyer(key: string): Promise<void> {
  const value = localStorage.getItem(key);
  if (value == null) return;

  // Rien n'a changé → ne pas repousser (fuite n°2 en tête de fichier).
  if (base[key] === value) return;

  try {
    let out = value;
    let distant: string | undefined;
    if (isMergeable(key)) {
      const [remote] = await fetchPrefs(undefined, key);
      distant = remote?.value;
      if (distant) out = fusionner(value, base[key], envoye[key], distant, vusAuDemarrage[key] ?? []);
    }
    if (out !== distant) {
      const res = await fetch(PREFS_URL, { method: "POST", headers, body: JSON.stringify({ id: key, value: out }) });
      if (!res.ok) throw new Error(`prefs POST : ${res.status}`);
    }
    base[key] = value;
    envoye[key] = out;
    // L'app a pu réécrire la clé pendant l'aller-retour : ne pas effacer sa saisie. Un autre
    // envoi est alors déjà programmé, c'est lui qui conclura.
    if (localStorage.getItem(key) === value) {
      if (out !== value) localStorage.setItem(key, out);
      // `value`, pas `out` : une entrée venue d'ailleurs que l'app n'affiche pas encore ne doit
      // pas passer pour « déjà vue », sinon son absence serait lue comme une suppression.
      stamp(key, value, new Date().toISOString());
    }
  } catch {
    /* hors-ligne : le local fait foi, on repoussera à la prochaine écriture */
  }
}
