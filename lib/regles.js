// Règles partagées par le serveur et le navigateur : normalisation des lettres et barème officiel.
(function (racine, f) { if (typeof module === 'object' && module.exports) module.exports = f(); else racine.Regles = f(); })(this, function () {
  'use strict';
  // majuscules sans accents : É È Ê Ë → E, Ç → C… (mêmes familles pour la saisie, les indices et le calcul de D)
  const normaliser = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z]/g, '');
  const autonomie = (I, D) => 10 * (1 - I / D);
  const rapidite = (t, duree) => 5 * Math.max(0, duree - t) / duree;
  // bonne réponse : 5 + 10 × (1 − I/D) + 5 × (60 − t)/60, calculé au temps précis, arrondi une seule fois à une décimale
  function scoreManche({ indices, D, t, duree = 60 }) {
    const a = autonomie(indices, D), r = rapidite(t, duree);
    return { mot: 5, autonomie: a, rapidite: r, total10: Math.round((5 + a + r) * 10) }; // total10 = score × 10 (entier, sans erreur d'arrondi)
  }
  const dec = (x) => (Math.round(x * 10) / 10).toFixed(1).replace('.', ',');
  const pts = (x) => (Math.abs(x - Math.round(x)) < 1e-9 ? String(Math.round(x)) : dec(x)); // « 10 », « 8,3 »
  return { normaliser, autonomie, rapidite, scoreManche, dec, pts };
});
