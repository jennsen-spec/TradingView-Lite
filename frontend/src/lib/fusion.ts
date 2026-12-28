// Fusion des listes synchronisées (collections, dessins) — logique pure, sans navigateur ni
// réseau, pour pouvoir être testée seule : `npm run test:synchro` (#107).

interface Entree { id: string }

// Collection proposée à un appareil qui n'a encore rien. Ses `id` sont FIXES pour qu'on la
// reconnaisse : intacte, elle ne doit jamais s'ajouter aux vraies collections du cloud.
export const COLLECTION_DEFAUT = {
  id: "wl-defaut",
  name: "Collection",
  favorite: true,
  items: [
    { id: "wl-defaut-0", type: "section" as const, name: "ETF" },
    { id: "wl-defaut-1", type: "symbol" as const, sym: "QQQ" },
    { id: "wl-defaut-2", type: "symbol" as const, sym: "SPY" },
  ],
};
const DEFAUT = JSON.stringify(COLLECTION_DEFAUT);
const estDefaut = (e: unknown): boolean => JSON.stringify(e) === DEFAUT;

// Liste d'entrées, ou null si ce n'en est pas une (une entrée sans `id` ne se fusionne pas :
// on renonce plutôt que de la perdre).
const lire = (json: string | undefined): Entree[] | null => {
  try {
    const a = JSON.parse(json ?? "");
    return Array.isArray(a) && a.every((e) => e && typeof e.id === "string") ? a : null;
  } catch {
    return null;
  }
};
const parId = (json: string | undefined): Map<string, string> => {
  const m = new Map<string, string>();
  for (const e of lire(json) ?? []) m.set(e.id, JSON.stringify(e));
  return m;
};

// Démarrage. `base` est prioritaire ; on n'ajoute de `extra` que les entrées dont l'`id` n'a
// JAMAIS été vu — donc créées ailleurs, et non supprimées. C'est ce qui permet à une
// suppression volontaire de tenir (sinon l'entrée ressusciterait).
export function mergeById(base: string, extra: string, seenIds: string[]): string {
  const b = lire(base), e = lire(extra);
  if (!b || !e) return base;
  const known = new Set<string>(b.map((x) => x.id));
  const seen = new Set<string>(seenIds);
  const added = e.filter((x) => !known.has(x.id) && !seen.has(x.id) && !(b.length > 0 && estDefaut(x)));
  return added.length ? JSON.stringify([...b, ...added]) : base;
}

// Écriture vers le cloud : fusion à trois points, entrée par entrée.
//   local   : ce que l'app vient d'enregistrer
//   base    : ce que l'app avait avant (dernier état synchronisé, ou état au démarrage)
//   envoye  : le dernier résultat de fusion écrit au cloud
//   distant : ce que le cloud contient maintenant
//   vus     : `id` connus de la synchro au démarrage
// Une entrée que l'app n'a PAS modifiée prend la version du cloud. Sans cette règle, un
// appareil en retard remettait ses vieilles collections par-dessus les nouvelles.
export function fusionner(
  local: string, base: string | undefined, envoye: string | undefined, distant: string, vus: string[],
): string {
  const l = lire(local), d = lire(distant);
  if (!l || !d) return local;
  const avant = parId(base), sorti = parId(envoye), loin = parId(distant), ici = parId(local);
  const connus = new Set<string>(vus);

  const choisir = (id: string): string | null => {
    const a = ici.get(id), r = loin.get(id);
    if (a !== undefined) {
      const intacte = a === avant.get(id) || a === sorti.get(id);
      if (r !== undefined) return intacte ? r : a;
      // Absente du cloud : supprimée ailleurs, ou créée ici et pas encore envoyée ?
      if (d.length > 0 && a === DEFAUT) return null;
      return intacte && (connus.has(id) || sorti.has(id)) ? null : a;
    }
    // Absente ici : supprimée ici, ou créée ailleurs ?
    return avant.has(id) || connus.has(id) ? null : r ?? null;
  };

  // Ordre : celui de l'app si elle vient de réordonner, sinon celui du cloud.
  const idsLocal = [...ici.keys()], idsLoin = [...loin.keys()], idsAvant = [...avant.keys()];
  const reordonne = avant.size > 0 &&
    idsLocal.filter((i) => avant.has(i)).join() !== idsAvant.filter((i) => ici.has(i)).join();
  const ordre = reordonne ? [...idsLocal, ...idsLoin] : [...idsLoin, ...idsLocal];
  const sortie = [...new Set<string>(ordre)].map(choisir).filter((x) => x !== null);
  return `[${sortie.join(",")}]`;
}
