// Mot Caché, Mot Trouvé — serveur de jeu (HTTP + WebSocket).
// Le serveur garde le mot secret, synchronise les manches, distribue les indices à chaque joueur séparément
// et calcule les scores. Chaque appareil ne reçoit que son propre plateau.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const { normaliser, scoreManche } = require('./lib/regles');

const PORT = process.env.PORT || 8080;
const PUBLIC = path.join(__dirname, 'public');
const TEST = process.env.MCMT_TEST === '1';
const DUREE_MANCHE = Number(process.env.DUREE_MANCHE || 60000);
const DECOMPTE = Number(process.env.DECOMPTE || 3000);
const DUREE_BILAN = Number(process.env.DUREE_BILAN || 12000);
const VERROU = 3000; // attente après une première erreur
const MANCHES = 5, MAX_JOUEURS = 8;

// banque : uniquement des mots ayant au moins deux lettres distinctes une fois normalisés
const MOTS = JSON.parse(fs.readFileSync(path.join(__dirname, 'banque', 'mots.json'), 'utf8')).filter((m) => new Set(normaliser(m.mot)).size >= 2 && m.enigme); // chaque mot jouable a son énigme
const THEMES = {}; for (const m of MOTS) THEMES[m.theme] = m.categorie;
const DIFFS = { 1: 'Facile', 2: 'Moyen', 3: 'Difficile' };
const DISPO = {};
for (const t of ['tous', ...Object.keys(THEMES)]) for (const d of ['toutes', '1', '2', '3']) DISPO[t + '|' + d] = MOTS.filter((m) => (t === 'tous' || m.theme === t) && (d === 'toutes' || String(m.difficulte) === d)).length;
console.log(`Banque : ${MOTS.length} mots jouables.`);

// ---------- salons ----------
const salons = new Map();
const LETTRES_CODE = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const maintenant = () => Date.now();
function nouveauCode() { let c; do c = Array.from({ length: 5 }, () => LETTRES_CODE[crypto.randomInt(LETTRES_CODE.length)]).join(''); while (salons.has(c)); return c; }
function envoyer(ws, m) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); }
const connectes = (s) => [...s.joueurs.values()].filter((j) => j.connecte);
function melanger(a) { for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }

function creerSalon() {
  const s = { code: nouveauCode(), joueurs: new Map(), hote: null, etat: 'attente', reglages: { theme: 'tous', difficulte: 'toutes' },
    partie: null, dejaJoues: new Set(), videDepuis: 0, forces: null };
  salons.set(s.code, s); return s;
}
function nouveauJoueur(s, pseudo) {
  const j = { id: crypto.randomBytes(6).toString('hex'), jeton: crypto.randomBytes(16).toString('hex'), pseudo, ws: null, connecte: false, partiA: 0 };
  s.joueurs.set(j.id, j); if (!s.hote) s.hote = j.id; return j;
}
function validerPseudo(s, p) {
  p = String(p || '').replace(/\s+/g, ' ').trim();
  if (p.length < 2 || p.length > 16) return { erreur: 'Choisis un pseudo de 2 à 16 caractères.' };
  for (const j of s.joueurs.values()) if (j.pseudo.toLowerCase() === p.toLowerCase()) return { erreur: 'Ce pseudo est déjà pris dans ce salon.' };
  return { pseudo: p };
}
const pool = (s) => MOTS.filter((m) => (s.reglages.theme === 'tous' || m.theme === s.reglages.theme) && (s.reglages.difficulte === 'toutes' || String(m.difficulte) === s.reglages.difficulte));

// ---------- partie et manches ----------
function nouvellePartie(s) {
  const presents = connectes(s).map((j) => j.id);
  if (presents.length < 2) return 'Il faut au moins 2 joueurs connectés.';
  if (pool(s).length < MANCHES) return `Ces réglages ne proposent pas ${MANCHES} mots différents. Choisis un thème ou un niveau plus large.`;
  s.partie = { numero: 0, scores: {}, bilans: [], m: null, final: null, prets: new Set(), finBilan: 0 };
  return preparerManche(s);
}

function tirerMot(s, dejaPartie) {
  const f = TEST && s.forces && s.forces.mots.length ? s.forces.mots.shift() : null;
  if (f) { const m = MOTS.find((x) => x.forme === normaliser(f)); if (m) return m; }
  const p = pool(s).filter((m) => !dejaPartie.has(m.id));
  const neufs = p.filter((m) => !s.dejaJoues.has(m.id));
  const choix = neufs.length ? neufs : p; // un mot ne revient dans le salon que quand tous les mots compatibles ont été vus
  return choix[crypto.randomInt(choix.length)];
}

function preparerManche(s) {
  const P = s.partie;
  const participants = connectes(s).map((j) => j.id);
  if (participants.length < 2) { s.etat = 'attente'; s.partie = null; publier(s); return 'Il faut au moins 2 joueurs connectés.'; }
  const dejaPartie = new Set(P.bilans.map((b) => b.motId));
  const mot = tirerMot(s, dejaPartie); s.dejaJoues.add(mot.id);
  const forme = normaliser(mot.mot), distinctes = [...new Set(forme)];
  let offerte = TEST && s.forces && s.forces.offertes.length ? normaliser(s.forces.offertes.shift()) : null;
  if (!offerte || !distinctes.includes(offerte)) offerte = distinctes[crypto.randomInt(distinctes.length)];
  let ordreIndices = melanger(distinctes.filter((l) => l !== offerte)); // même ordre d'indices pour tous les joueurs
  if (TEST && s.forces && s.forces.indices.length) { const o = s.forces.indices.shift().split('').map(normaliser); if (o.every((l) => ordreIndices.includes(l))) ordreIndices = [...o, ...ordreIndices.filter((l) => !o.includes(l))]; }
  P.numero++;
  for (const id of participants) if (!P.scores[id]) P.scores[id] = { total10: 0, manches: Array(P.numero - 1).fill(null) };
  const joueurs = {};
  for (const id of participants) joueurs[id] = { indices: 0, tentatives: 0, statut: 'cherche', verrou: 0, t: null, saisie: '' };
  const debut = maintenant() + DECOMPTE;
  P.m = { mot, lettres: [...mot.mot], forme, offerte, D: ordreIndices.length, ordreIndices, joueurs, debut, fin: debut + DUREE_MANCHE };
  P.prets = new Set();
  s.etat = 'decompte';
  publier(s);
  return null;
}

// lettres visibles pour un joueur : la lettre offerte + ses indices personnels
function visibles(M, J) { return new Set([M.offerte, ...M.ordreIndices.slice(0, J.indices)]); }

function terminerManche(s) {
  const P = s.partie, M = P.m;
  const lignes = Object.entries(M.joueurs).map(([id, J]) => {
    const trouve = J.statut === 'trouve';
    const sc = trouve ? scoreManche({ indices: J.indices, D: M.D, t: J.t / 1000, duree: DUREE_MANCHE / 1000 }) : { mot: 0, autonomie: 0, rapidite: 0, total10: 0 };
    const S = P.scores[id]; S.manches.push({ total10: sc.total10, trouve, indices: J.indices, t: J.t }); S.total10 += sc.total10;
    return { id, resultat: trouve ? 'trouve' : J.statut === 'elimine' ? 'deux-erreurs' : 'temps', temps: trouve ? J.t : null, tentatives: J.tentatives, indices: J.indices,
      motTrouve: sc.mot, autonomie: sc.autonomie, rapidite: sc.rapidite, score10: sc.total10, cumul10: S.total10 };
  }).sort((a, b) => b.cumul10 - a.cumul10 || b.score10 - a.score10);
  P.bilans.push({ manche: P.numero, mot: M.mot.mot, motId: M.mot.id, definition: M.mot.definition, categorie: M.mot.categorie, enigme: M.mot.enigme, D: M.D, offerte: M.offerte, lignes });
  if (P.numero >= MANCHES) {
    const classement = Object.entries(P.scores).filter(([id]) => s.joueurs.has(id)).map(([id, S]) => {
      const bons = S.manches.filter((x) => x && x.trouve);
      return { id, total10: S.total10, manches: S.manches.map((x) => (x ? x.total10 : null)), trouves: bons.length,
        indices: S.manches.reduce((a, x) => a + (x ? x.indices : 0), 0), tempsMoyen: bons.length ? bons.reduce((a, x) => a + x.t, 0) / bons.length : null };
    }).sort((a, b) => b.total10 - a.total10);
    const best = classement.length ? classement[0].total10 : 0;
    P.final = { classement, gagnants: classement.filter((c) => c.total10 === best).map((c) => c.id) }; // égalité au meilleur total : ex æquo
    s.etat = 'final';
  } else { s.etat = 'bilan'; P.finBilan = maintenant() + DUREE_BILAN; P.prets = new Set(); }
  publier(s);
}

function tousTermines(M) { return Object.values(M.joueurs).every((J) => J.statut !== 'cherche'); }

// ---------- actions des joueurs (traitées une par une, dans l'ordre d'arrivée au serveur) ----------
function etatJoueur(s, j) {
  const P = s.partie; if (!P || s.etat !== 'manche') return null;
  const J = P.m.joueurs[j.id]; return J || null;
}
function indice(s, j, m) {
  const J = etatJoueur(s, j); if (!J || J.statut !== 'cherche') return;
  const M = s.partie.m;
  if (maintenant() > M.fin) return;
  if (m.deja !== J.indices) return; // double appui : la même demande n'est comptée qu'une fois
  if (J.indices >= M.D - 1) return envoyer(j.ws, { t: 'info', message: 'Il reste une seule lettre à trouver : plus d’indice possible.' });
  J.indices++;
  envoyer(j.ws, vue(s, j.id)); // seul ce joueur reçoit sa nouvelle lettre
}
function valider(s, j, m) {
  const J = etatJoueur(s, j); if (!J || J.statut !== 'cherche') return;
  const M = s.partie.m, t = maintenant();
  if (m.essai !== J.tentatives) return; // double appui ou message en double
  if (t > M.fin) return envoyer(j.ws, { t: 'retour', type: 'tard', message: 'Temps écoulé : ta réponse est arrivée trop tard.' });
  if (t < J.verrou) return envoyer(j.ws, { t: 'retour', type: 'verrou', message: 'Patiente encore un instant avant de valider.' });
  const essai = normaliser(m.mot); if (!essai) return;
  J.saisie = String(m.mot || '').slice(0, 30);
  J.tentatives++;
  if (essai === M.forme) {
    J.statut = 'trouve'; J.t = t - M.debut;
    envoyer(j.ws, { t: 'retour', type: 'trouve', message: 'Mot trouvé !' });
  } else if (J.tentatives === 1) {
    J.verrou = t + VERROU;
    envoyer(j.ws, { t: 'retour', type: 'erreur', message: 'Mot incorrect. Il te reste une tentative.' });
  } else {
    J.statut = 'elimine';
    envoyer(j.ws, { t: 'retour', type: 'elimine', message: 'Mot incorrect. Ta manche est terminée : 0 point.' });
  }
  if (tousTermines(M)) return terminerManche(s);
  envoyer(j.ws, vue(s, j.id));
}

// ---------- vue personnelle ----------
function vue(s, pourId) {
  const P = s.partie, t = maintenant();
  const base = { t: 'etat', code: s.code, vous: pourId, hote: s.hote, etat: s.etat, reglages: s.reglages, themes: THEMES, difficultes: DIFFS, dispo: DISPO, manches: MANCHES,
    joueurs: [...s.joueurs.values()].map((j) => ({ id: j.id, pseudo: j.pseudo, connecte: j.connecte })) };
  if (!P) return base;
  const M = P.m, J = M && M.joueurs[pourId];
  base.partie = { numero: P.numero, totalManches: MANCHES, duree: DUREE_MANCHE, verrouDuree: VERROU, participants: M ? Object.keys(M.joueurs) : [] };
  if (M && (s.etat === 'decompte' || s.etat === 'manche')) {
    const vis = J ? visibles(M, J) : new Set([M.offerte]), visible = s.etat === 'manche'; // le plateau n'apparaît qu'après le décompte
    Object.assign(base.partie, {
      enigme: visible ? M.mot.enigme : null, longueur: visible ? M.mot.longueur : null, D: visible ? M.D : null,
      cases: visible ? M.lettres.map((l, i) => (vis.has(M.forme[i]) ? l : null)) : null,
      resteDecompte: Math.max(0, M.debut - t), resteManche: Math.max(0, Math.min(DUREE_MANCHE, M.fin - t)),
      moi: J ? { indices: J.indices, indicesMax: M.D - 1, tentatives: J.tentatives, statut: J.statut, verrouReste: Math.max(0, J.verrou - t), temps: J.t, saisie: J.saisie } : null,
    });
  }
  if (P.bilans.length && (s.etat === 'bilan' || s.etat === 'final')) {
    base.partie.bilan = P.bilans[P.bilans.length - 1];
    base.partie.resteBilan = s.etat === 'bilan' ? Math.max(0, P.finBilan - t) : null;
    base.partie.prets = [...P.prets];
    base.partie.historique = P.bilans.map((b) => ({ manche: b.manche, mot: b.mot, scores: Object.fromEntries(b.lignes.map((l) => [l.id, l.score10])) }));
  }
  if (s.etat === 'final') base.partie.final = P.final;
  return base;
}
function publier(s) { for (const j of s.joueurs.values()) envoyer(j.ws, vue(s, j.id)); }

// ---------- horloge du serveur ----------
setInterval(() => {
  const t = maintenant();
  for (const s of salons.values()) {
    const P = s.partie; if (!P) continue;
    if (s.etat === 'decompte' && t >= P.m.debut) { s.etat = 'manche'; publier(s); }
    else if (s.etat === 'manche' && t > P.m.fin) terminerManche(s);
    else if (s.etat === 'bilan' && t >= P.finBilan) preparerManche(s);
  }
}, 50);

setInterval(() => {
  const t = maintenant();
  for (const s of salons.values()) {
    if (!connectes(s).length) { if (!s.videDepuis) s.videDepuis = t; if (t - s.videDepuis > 30 * 60000) salons.delete(s.code); continue; }
    s.videDepuis = 0;
    const h = s.joueurs.get(s.hote);
    if (h && !h.connecte && h.partiA && t - h.partiA > 15000) { const c = connectes(s)[0]; if (c) { s.hote = c.id; publier(s); } }
    if (s.etat === 'attente') for (const j of s.joueurs.values()) if (!j.connecte && j.partiA && t - j.partiA > 60000) { s.joueurs.delete(j.id); publier(s); }
  }
}, 1000);

function rattacher(s, j, ws) {
  if (j.ws && j.ws !== ws) { try { j.ws.close(4001, 'remplace'); } catch (e) {} }
  j.ws = ws; j.connecte = true; j.partiA = 0; ws.salon = s; ws.joueur = j;
  envoyer(ws, { t: 'bienvenue', code: s.code, id: j.id, jeton: j.jeton, pseudo: j.pseudo });
  publier(s);
}

// ---------- HTTP ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };
function json(res, c, o) { res.writeHead(c, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(o)); }
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x'); const p = url.pathname;
  if (p === '/sante') return json(res, 200, { ok: true, mots: MOTS.length });
  if (p === '/lib/regles.js') { res.writeHead(200, { 'content-type': MIME['.js'], 'cache-control': 'no-cache' }); return res.end(fs.readFileSync(path.join(__dirname, 'lib', 'regles.js'))); }
  if (TEST && p.startsWith('/api/test/')) {
    const s = salons.get(url.searchParams.get('code')); if (!s) return json(res, 404, {});
    const q = (k) => (url.searchParams.get(k) ? url.searchParams.get(k).split(',') : []);
    if (p === '/api/test/forcer') { s.forces = { mots: q('mots'), offertes: q('offertes'), indices: q('indices') }; return json(res, 200, { ok: true }); }
    if (p === '/api/test/avancer' && s.partie && s.partie.m) { // simule le temps écoulé depuis le début de la manche
      const M = s.partie.m, cible = Number(url.searchParams.get('ecoule')); const d = M.debut - (maintenant() - cible); M.debut -= d; M.fin -= d; publier(s); return json(res, 200, { ok: true }); }
    return json(res, 400, {});
  }
  const f = p === '/' ? '/index.html' : p;
  let fichier; try { fichier = path.normalize(path.join(PUBLIC, decodeURIComponent(f))); } catch (e) { res.writeHead(400); return res.end(); }
  if (!fichier.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(fichier, (err, data) => { if (err) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); return res.end('Page introuvable'); } res.writeHead(200, { 'content-type': MIME[path.extname(fichier)] || 'application/octet-stream', 'cache-control': 'no-cache' }); res.end(data); });
});

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });
wss.on('connection', (ws) => {
  ws.vivant = true; ws.on('pong', () => (ws.vivant = true));
  ws.on('message', (brut) => {
    let m; try { m = JSON.parse(brut); } catch (e) { return; }
    const s = ws.salon, j = ws.joueur;
    if (m.t === 'creer') { if (s) return; const n = creerSalon(); const v = validerPseudo(n, m.pseudo); if (v.erreur) { salons.delete(n.code); return envoyer(ws, { t: 'erreur', code: 'pseudo', message: v.erreur }); } return rattacher(n, nouveauJoueur(n, v.pseudo), ws); }
    if (m.t === 'rejoindre') {
      if (s) return;
      const c = salons.get(String(m.code || '').toUpperCase());
      if (!c) return envoyer(ws, { t: 'erreur', code: 'introuvable', message: "Ce salon n'existe pas ou a expiré. Demande un nouveau lien." });
      if (m.jeton) { const k = [...c.joueurs.values()].find((x) => x.jeton === m.jeton); if (k && (!k.connecte || m.forcer)) return rattacher(c, k, ws); if (k) return envoyer(ws, { t: 'erreur', code: 'deja-ouvert', message: 'Tu es déjà connecté à ce salon dans un autre onglet.' }); }
      if (!m.pseudo) return envoyer(ws, { t: 'pseudo-requis', code: c.code, nb: c.joueurs.size });
      if (c.joueurs.size >= MAX_JOUEURS) return envoyer(ws, { t: 'erreur', code: 'complet', message: `Ce salon est complet (${MAX_JOUEURS} joueurs au maximum).` });
      const v = validerPseudo(c, m.pseudo); if (v.erreur) return envoyer(ws, { t: 'erreur', code: 'pseudo', message: v.erreur });
      return rattacher(c, nouveauJoueur(c, v.pseudo), ws);
    }
    if (!s || !j) return;
    switch (m.t) {
      case 'reglages': if (s.hote !== j.id || s.etat !== 'attente') return; if (m.theme === 'tous' || THEMES[m.theme]) s.reglages.theme = m.theme; if (m.difficulte === 'toutes' || DIFFS[m.difficulte]) s.reglages.difficulte = String(m.difficulte); return publier(s);
      case 'lancer': { if (s.hote !== j.id || s.etat !== 'attente') return; const e = nouvellePartie(s); if (e) envoyer(ws, { t: 'erreur', code: 'lancer', message: e }); return; }
      case 'pret': {
        if (s.etat !== 'bilan') return; s.partie.prets.add(j.id);
        if (connectes(s).every((x) => s.partie.prets.has(x.id))) preparerManche(s); else publier(s); return;
      }
      case 'revanche': { if (s.etat !== 'final') return; const e = nouvellePartie(s); if (e) envoyer(ws, { t: 'erreur', code: 'lancer', message: e }); return; }
      case 'saisie': { const J = etatJoueur(s, j); if (J && J.statut === 'cherche') J.saisie = String(m.mot || '').slice(0, 30); return; } // conservée pour une actualisation
      case 'indice': return indice(s, j, m);
      case 'valider': return valider(s, j, m);
      case 'quitter':
        s.joueurs.delete(j.id);
        if (s.partie && s.partie.m && s.etat === 'manche') { delete s.partie.m.joueurs[j.id]; if (tousTermines(s.partie.m) && Object.keys(s.partie.m.joueurs).length) terminerManche(s); }
        if (s.hote === j.id) { const c = connectes(s)[0]; s.hote = c ? c.id : null; }
        ws.salon = null; ws.joueur = null; return publier(s);
    }
  });
  ws.on('close', () => { const s = ws.salon, j = ws.joueur; if (!s || !j || j.ws !== ws) return; j.connecte = false; j.ws = null; j.partiA = maintenant(); publier(s); });
});
setInterval(() => { for (const ws of wss.clients) { if (!ws.vivant) { ws.terminate(); continue; } ws.vivant = false; ws.ping(); } }, 10000);
server.listen(PORT, () => console.log(`Mot Caché, Mot Trouvé sur http://localhost:${PORT}`));
