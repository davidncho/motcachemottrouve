// Vérifie le barème sur l'exemple de référence BASKETBALL (A offert → D = 6).
const { scoreManche, dec, normaliser, pts, autonomie } = require('../lib/regles');
let ko = 0; const ok = (n, c, d = '') => { console.log((c ? 'OK    ' : 'ÉCHEC ') + n + (d ? `  [${d}]` : '')); if (!c) ko++; };
const forme = normaliser('BASKETBALL'); const D = new Set(forme).size - 1;
ok('BASKETBALL, A offert : D = 6 (B S K E T L)', D === 6);
const david = scoreManche({ indices: 1, D, t: 12 }), aicha = scoreManche({ indices: 0, D, t: 36 });
ok('David : 1 indice, 12 s → 5 + 8,3 + 4,0 = 17,3', dec(david.autonomie) === '8,3' && dec(david.rapidite) === '4,0' && david.total10 === 173, `${dec(david.autonomie)} ${dec(david.rapidite)} ${david.total10 / 10}`);
ok('Aïcha : 0 indice, 36 s → 5 + 10,0 + 2,0 = 17,0', dec(aicha.autonomie) === '10,0' && dec(aicha.rapidite) === '2,0' && aicha.total10 === 170);
ok('Arrondi unique après addition (1 indice, 12,04 s → 17,3)', scoreManche({ indices: 1, D, t: 12.04 }).total10 === 173);
ok('Libellé du coût : autonomie 10 → 8,3', `${pts(autonomie(0, D))} → ${pts(autonomie(1, D))}` === '10 → 8,3');
ok('É, È, Ê, Ë → E et Ç → C', normaliser('ÉÈÊËç') === 'EEEEC' && normaliser('écureuil') === 'ECUREUIL');
ok('PAPA, A offert : D = 1 (indice désactivé, autonomie 10)', new Set(normaliser('PAPA')).size - 1 === 1 && scoreManche({ indices: 0, D: 1, t: 30 }).autonomie === 10);
process.exit(ko ? 1 : 0);
