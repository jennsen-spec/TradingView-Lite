# #106 — Interrupteur coupé : tout vendre, partout

**Statut** : ✅ Fait (UAT validée par Jean le 01/12/2026) · **Points** : 8 · **Catégorie** : 💼 Portefeuille · **Taille** : L · ⭐ urgent

## Objectif
Le 27/11/2026, l'interrupteur a coupé pour la première fois en réel. Le rapport a dit « 0 vente, 10 reconduits »,
`etat.json` a gardé 10 titres détenus et MOM.SYNTH a continué de bouger. Le rapport est aussi parti une séance trop tôt.
Rapport, état, libellés et courbe doivent dire la même chose que le moteur : **tout vendu, liquidités**.

## Critères d'acceptation
**A. Ventes**
- [x] Interrupteur coupé : tous les titres du cycle précédent sont des ventes, y compris ceux encore dans le top 10 ; 0 achat, 0 reconduit.
- [x] Le rapport affiche le **tableau des ventes** (quantité, produit, résultat). Le bandeau dit « tout vendre », plus « aucun achat ». Idem pré-rapport et `npm run cycle`.
- [x] Déjà en liquidités le mois précédent : « rien à vendre, on reste en liquidités ».
- [x] Libellés : titres vendus **rouges** (pas archive) ; dérogations 🟣 et sections de Jean intouchées.

**B. État**
- [x] Cycle coupé inscrit avec `detenus: []` et `prescrit: []`. Au retour de l'interrupteur, les 10 lignes sortent en « acheter ».
- [x] Le contrôle de conformité moteur ↔ rapport passe sur un mois coupé.
- [x] Le cycle erroné du 27/11 ne sert plus de portefeuille précédent ; les cycles antérieurs et leurs `execute` sont identiques octet pour octet.

**C. Date du signal**
- [x] Un mois n'est complet que si son **dernier jour de semaine** a une barre, ou si un mois postérieur en a une. Date lue à Toronto, plus en UTC.
- [x] Dimanche 29/11 à 21 h 51 (barre du 27) → aucun signal. Lundi 30/11 au soir → signal du 30. Mois finissant un samedi (31/10) → signal du vendredi 30.
- [x] Un passage retardé après minuit (01/12 à 5 h 05, dernière barre le 30/11) **publie** le signal du 30 ; un passage avant le rafraîchissement du jour J ne publie rien.

**D. MOM.SYNTH**
- [x] Dès la publication, le panier en cours est celui du **nouveau** signal : panier d'octobre valorisé jusqu'au 30/11 inclus, puis **plat dès le 01/12**, un point par séance, volume 0.
- [x] Mois investi : le nouveau panier prend le relais le lendemain du signal, sans saut à la jointure.
- [x] Les points historiques déjà figés, le multiple et la pire baisse sont inchangés.

## Décisions
- **La règle ne change pas** : jeu `c-duo-plaf5-p1-seance` et moteur intouchés. On aligne ce qui l'entoure.
- **Une seule source** : la correction des ventes est dans `cycleCalc.ts`, rapport, pré-rapport, `cycle` et libellés en héritent.
- **Hors ticket** : division d'actions dans le journal (AMD.TO 7:1), à traiter à part.

## Questions ouvertes
Tranchées par Jean le 2026-12-01 (« oui » aux trois propositions) :
1. **Cycle du 27/11** : le remplacer par celui du 30/11 (même verdict, vraie date), avec une trace dans le message de commit. Si le rapport du 30/11 est déjà sorti, corriger aussi son cycle.
2. **Rapport en ligne** : republier le 30/11 corrigé, **avec** notification.
3. **Quantités à vendre** : sans exécution rapportée depuis le 01/09, elles viennent de la prescription d'octobre. L'afficher en clair, ou Jean rapporte d'abord ses exécutions réelles.

## Plan technique
1. `labo/src/cycleCalc.ts` : si coupé, `ordres = []`, `detenus = []`, `sortants = precedent`. Le top 10 reste dans `candidats`. → vérif : signal du 30/11 = 10 ventes, 0 ordre ; 31/08, 30/09 et 30/10 identiques avant/après.
2. `page.ts`, `cycle.ts` : textes et tableau des ventes en mode coupé ; `collection.ts` à vérifier en `--sec`. → vérif : rapport en `--sortie`, 10 rouges.
3. Fins de mois (`cycleCalc.ts`) : règle du dernier jour de semaine, date de Toronto ; retirer la tolérance de 4 jours. Adapter `TVLITE_AUJOURDHUI` (répétitions), qui s'appuie dessus. → vérif : les cas du bloc C.
4. `rapport.yml` : fraîcheur = barre de la dernière séance **terminée** (avant 17 h à Toronto : jour de semaine précédent), au lieu de « barre d'aujourd'hui ». → vérif : cas du 01/12 à 5 h 05.
5. `exporter-duo-mom.ts` + `duoTail` (`frontend/src/lib/portfolios.ts`) : `basketCourant` devient une **suite de paniers** (début, fin, investi, titres) enchaînés par le frontend. En liquidités, les dates viennent d'une série de référence, car il n'y a plus de titres à lire. → vérif : bloc D, contrôle visuel en 1j.
6. Réparer `etat.json`, régénérer, republier selon les réponses ci-dessus.
7. Répétition GitHub réelle. → vérif : lien du run dans le ticket.

## Notes / risques
- **Pourquoi le retard de MOM.SYNTH** : le moteur ne clôt un mois qu'avec la séance d'exécution suivante, absente le soir du signal. D'où la suite de paniers ; l'export suivant remplace le mois provisoire par le net du moteur.
- **D'ici la livraison**, tout rapport publié en mode coupé répète l'erreur. Calcul rejoué le 01/12 sur le signal du 30/11 : 0 vente, 10 « conserver ».
- **#104** touche l'exporteur et `duoTail` : sprinter le #106 **avant**. Il lève le risque « panier périmé » noté au #104.
- Jour férié un dernier jour de semaine : le signal attend la première barre du mois suivant, donc un jour de retard, jamais un signal faux.
- Preuves : [run du 29/11 au soir](https://github.com/jennsen-spec/TradingView-Lite/actions/runs/46343454600) (signal trop tôt), [run du 01/12](https://github.com/jennsen-spec/TradingView-Lite/actions/runs/46623067813) (rattrapage sauté).

## Recette du sprint (2026-12-01)
- **Run GitHub réel** : [46774268775](https://github.com/jennsen-spec/TradingView-Lite/actions/runs/46774268775), signal 27/11 → 30/11, rapport republié, 3 notifications, 10 libellés modifiés (rouges).
- **A** : signal du 30/11 = 10 ventes, 0 ordre. « Déjà en liquidités » et pré-rapport coupé générés à part.
- **B** : cycle du 30/11 à 0 détenu ; 31/08, 30/09 et 30/10 inchangés. Après un mois coupé : 10 achats, 0 reconduit. Interrupteur comparé au moteur sur 82 mois depuis 2020, dont 19 coupés : 0 désaccord.
- **C** : barres tronquées au 29/10, 30/10, 27/11, 30/11, 01/12 → signaux 30/09, 30/10, 30/10, 30/11, 30/11. Règle de fraîcheur rejouée en Python sur 5 cas ; le passage réellement retardé après minuit reste à observer.
- **D** : export du soir du 30/11 simulé = panier d'octobre jusqu'au 30/11, puis plat le 01/12, 0 saut. 5 712 points figés : 0 différence. Le mois provisoire finit à 4 001,4 contre 4 022,9 une fois clos par le moteur (frais, ouverture suivante) : écart attendu.
- La jointure vers un **nouveau panier investi** n'a pas encore été vue en réel (prochain retour de l'interrupteur).
