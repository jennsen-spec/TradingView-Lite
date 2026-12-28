// Fusion des collections et dessins (#107). Lancer : npm run test:synchro
import { COLLECTION_DEFAUT, fusionner, mergeById } from "../src/lib/fusion.ts";

const c = (id: string, name: string) => ({ id, name });
const j = (...x: unknown[]) => JSON.stringify(x);
let echecs = 0;
const verifie = (nom: string, obtenu: string, attendu: string) => {
  const ok = obtenu === attendu;
  if (!ok) echecs++;
  console.log(`${ok ? "ok   " : "ÉCHEC"} ${nom}${ok ? "" : `\n      obtenu  ${obtenu}\n      attendu ${attendu}`}`);
};

const vieux = c("a", "MyPortfolios"), home = c("a", "Home"), etf = c("b", "ETF"), neuf = c("n", "Neuf");

verifie("copie en retard, non modifiée : le cloud gagne", fusionner(j(vieux), j(vieux), undefined, j(home), ["a"]), j(home));
verifie("autre collection modifiée : Home survit", fusionner(j(vieux, c("b", "ETF 2")), j(vieux, etf), undefined, j(home, etf), ["a", "b"]), j(home, c("b", "ETF 2")));
verifie("renommage volontaire ici", fusionner(j(c("a", "X")), j(home), undefined, j(home), ["a"]), j(c("a", "X")));
verifie("suppression ici", fusionner(j(home), j(home, etf), undefined, j(home, etf), ["a", "b"]), j(home));
verifie("suppression ailleurs", fusionner(j(c("a", "X"), etf), j(home, etf), undefined, j(home), ["a", "b"]), j(c("a", "X")));
verifie("création ici", fusionner(j(home, neuf), j(home), undefined, j(home), ["a"]), j(home, neuf));
verifie("création ici jamais envoyée", fusionner(j(c("a", "X"), neuf), j(home, neuf), undefined, j(home), ["a"]), j(c("a", "X"), neuf));
verifie("création ailleurs", fusionner(j(c("a", "X")), j(home), undefined, j(home, neuf), ["a"]), j(c("a", "X"), neuf));
verifie("réordonner ici", fusionner(j(etf, home), j(home, etf), undefined, j(home, etf), ["a", "b"]), j(etf, home));
verifie("ordre du cloud conservé sinon", fusionner(j(vieux, c("b", "Y")), j(vieux, etf), undefined, j(etf, home), ["a", "b"]), j(c("b", "Y"), home));
verifie("liste par défaut : ne s'ajoute pas au cloud", fusionner(j(COLLECTION_DEFAUT, neuf), undefined, undefined, j(home), []), j(home, neuf));
verifie("démarrage : liste par défaut écartée", mergeById(j(home), j(COLLECTION_DEFAUT), []), j(home));
verifie("démarrage : entrée locale inconnue gardée", mergeById(j(home), j(neuf), []), j(home, neuf));
verifie("démarrage : suppression ailleurs tient", mergeById(j(home), j(etf), ["b"]), j(home));
verifie("entrée sans id : aucune perte", fusionner(j(home, { name: "?" }), j(home), undefined, j(home), []), j(home, { name: "?" }));

if (echecs) throw new Error(`${echecs} test(s) en échec`);
