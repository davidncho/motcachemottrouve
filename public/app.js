// Mot Caché, Mot Trouvé — client navigateur. Le mot secret n'arrive jamais ici avant le bilan :
// seulement la lettre offerte et les indices que CE joueur a demandés.
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const R = window.Regles;
  const ECRANS = ['accueil', 'rejoindre', 'salon', 'jeu', 'bilan'];
  const E = (window.__mc = { ws: null, code: null, id: null, s: null, ecran: 'accueil', essais: 0, perdu: false, attenteIndice: null, attenteValid: null, numeroVu: 0, casesAvant: null, goJusqua: 0 });

  // ---------- outils ----------
  const esc = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const d10 = (n) => (n / 10).toFixed(1).replace('.', ',');
  const sec = (ms) => (ms / 1000).toFixed(1).replace('.', ',') + ' s';
  function afficher(nom) { if (E.ecran !== nom) window.scrollTo(0, 0); E.ecran = nom; for (const e of ECRANS) $(e).classList.toggle('cache', e !== nom); }
  let tm = 0; function toast(m, ms = 2800) { const t = $('toast'); t.textContent = m; t.classList.remove('cache'); clearTimeout(tm); tm = setTimeout(() => t.classList.add('cache'), ms); }
  function bandeau(m) { const b = $('bandeau'); if (m) { b.textContent = m; b.classList.remove('cache'); } else b.classList.add('cache'); }
  const st = {
    get: (k) => { try { return sessionStorage.getItem(k) || localStorage.getItem(k); } catch (e) { return null; } },
    sess: (k) => { try { return sessionStorage.getItem(k); } catch (e) { return null; } },
    set: (k, v) => { try { sessionStorage.setItem(k, v); localStorage.setItem(k, v); } catch (e) {} },
    del: (k) => { try { sessionStorage.removeItem(k); localStorage.removeItem(k); } catch (e) {} },
  };
  const nom = (id) => { const j = E.s && E.s.joueurs.find((x) => x.id === id); return j ? j.pseudo : 'Ancien joueur'; };

  // ---------- connexion ----------
  const urlWs = () => (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws';
  function envoyer(m) { if (E.ws && E.ws.readyState === 1) { E.ws.send(JSON.stringify(m)); return true; } toast('Connexion en cours…'); return false; }
  function connecter(apres) {
    const ws = new WebSocket(urlWs()); E.ws = ws;
    ws.onopen = () => {
      E.essais = 0; if (E.perdu) { E.perdu = false; bandeau(null); toast('Reconnecté !'); }
      if (apres) apres();
      else if (E.code) { const js = st.sess('mc_' + E.code); envoyer({ t: 'rejoindre', code: E.code, jeton: js || st.get('mc_' + E.code), forcer: !!js }); }
    };
    ws.onmessage = (e) => recevoir(JSON.parse(e.data));
    ws.onclose = (e) => {
      if (E.ws !== ws) return;
      if (e.code === 4001) return bandeau('Ce salon est maintenant ouvert dans un autre onglet.');
      if (!E.code || !E.id) return;
      E.perdu = true; bandeau('Connexion perdue — reconnexion en cours…');
      setTimeout(() => connecter(), Math.min(5000, 500 * 2 ** E.essais++));
    };
  }
  function recevoir(m) {
    switch (m.t) {
      case 'bienvenue':
        E.code = m.code; E.id = m.id; st.set('mc_' + m.code, m.jeton); st.set('mc_pseudo', m.pseudo);
        if (new URLSearchParams(location.search).get('salon') !== m.code) history.replaceState(null, '', location.pathname + '?salon=' + m.code);
        break;
      case 'pseudo-requis':
        afficher('rejoindre'); $('codeRejoindre').textContent = m.code; $('formRejoindre').classList.remove('cache');
        $('nbRejoindre').textContent = m.nb ? `${m.nb} joueur${m.nb > 1 ? 's' : ''} déjà présent${m.nb > 1 ? 's' : ''}` : 'Salon vide';
        $('pseudoRejoindre').value ||= st.get('mc_pseudo') || ''; break;
      case 'etat': m.recu = Date.now(); majEtat(m); break;
      case 'retour': retour(m); break;
      case 'info': toast(m.message); break;
      case 'erreur': erreur(m); break;
    }
  }
  function erreur(m) {
    if (m.code === 'introuvable') { st.del('mc_' + E.code); E.code = null; E.id = null; history.replaceState(null, '', location.pathname); afficher('accueil'); $('erreurAccueil').textContent = m.message; return; }
    if (m.code === 'deja-ouvert') { afficher('rejoindre'); $('codeRejoindre').textContent = E.code; $('formRejoindre').classList.remove('cache'); $('erreurRejoindre').textContent = m.message + ' Pour jouer aussi ici, choisis un autre pseudo.'; return; }
    if (E.ecran === 'rejoindre') $('erreurRejoindre').textContent = m.message;
    else if (E.ecran === 'accueil') $('erreurAccueil').textContent = m.message;
    else { toast(m.message, 4000); if (E.ecran === 'salon') $('aideLancer').textContent = m.message; }
  }

  // ---------- état ----------
  function majEtat(s) {
    E.s = s; E.attenteIndice = null;
    if (E.attenteValid !== null && (!s.partie || !s.partie.moi || s.partie.moi.tentatives !== E.attenteValid)) E.attenteValid = null;
    if (s.etat === 'attente' || !s.partie) { $('decompte').classList.add('cache'); majSalon(s); afficher('salon'); return; }
    if (s.etat === 'decompte') { decompte(); return; }
    if (s.etat === 'manche') { majManche(s); return; }
    $('decompte').classList.add('cache'); majBilan(s);
  }

  function majSalon(s) {
    const hote = s.hote === E.id;
    $('codeSalon').textContent = s.code; $('nbJoueurs').textContent = `${s.joueurs.length}/8 joueurs`;
    const lien = location.origin + location.pathname + '?salon=' + s.code; $('lienInvitation').value = lien;
    $('btnWhatsapp').href = 'https://wa.me/?text=' + encodeURIComponent(`Viens jouer à Mot Caché, Mot Trouvé avec moi ! Salon ${s.code} : ${lien}`);
    $('listeJoueurs').innerHTML = s.joueurs.map((j) => `<li class="${j.id === E.id ? 'moi' : ''} ${j.connecte ? '' : 'absent'}"><span class="initiale">${esc(j.pseudo[0].toUpperCase())}</span><span class="nom">${esc(j.pseudo)}</span><span class="role">${j.id === s.hote ? 'Organisateur' : !j.connecte ? 'Reconnexion…' : j.id === E.id ? 'Toi' : ''}</span></li>`).join('');
    $('reglagesHote').classList.toggle('cache', !hote); $('attenteInvite').classList.toggle('cache', hote);
    const r = s.reglages;
    const opt = (liste, val, cle) => liste.map(([k, lib]) => { const n = s.dispo[cle(k)]; return `<option value="${k}" ${k === val ? 'selected' : ''} ${n >= s.manches ? '' : 'disabled'}>${esc(lib)} (${n.toLocaleString('fr-FR')})</option>`; }).join('');
    $('selTheme').innerHTML = opt([['tous', 'Tous les thèmes'], ...Object.entries(s.themes).sort((a, b) => a[1].localeCompare(b[1], 'fr'))], r.theme, (k) => k + '|' + r.difficulte);
    $('selDiff').innerHTML = opt([['toutes', 'Tous les niveaux'], ...Object.entries(s.difficultes)], r.difficulte, (k) => r.theme + '|' + k);
    const n = s.dispo[r.theme + '|' + r.difficulte];
    $('infoReglages').textContent = `${n.toLocaleString('fr-FR')} mots possibles · 5 manches de 60 secondes · 20 points par manche.`;
    const co = s.joueurs.filter((j) => j.connecte).length;
    $('btnLancer').disabled = co < 2 || n < s.manches;
    $('aideLancer').textContent = n < s.manches ? 'Ces réglages ne permettent pas 5 mots différents.' : co < 2 ? 'Il faut au moins 2 joueurs connectés : partage le lien.' : `${co} joueurs prêts.`;
    $('resumeReglages').textContent = `${r.theme === 'tous' ? 'Tous les thèmes' : s.themes[r.theme]} · ${r.difficulte === 'toutes' ? 'Tous les niveaux' : s.difficultes[r.difficulte]}`;
  }

  // ---------- décompte commun « 3, 2, 1… À vous ! » ----------
  function decompte() {
    const s = E.s; afficher('jeu');
    $('decompte').classList.remove('cache'); $('decompteManche').textContent = `Manche ${s.partie.numero} sur ${s.partie.totalManches}`;
    $('saisie').value = ''; $('retour').textContent = ''; $('motCache').innerHTML = ''; $('infoCategorie').textContent = ''; $('enigme').textContent = ''; $('chrono').textContent = '';
  }
  function tickDecompte() {
    const s = E.s; if (!s) return;
    const el = $('decompteChiffre');
    if (s.etat === 'decompte') {
      const r = Math.max(0, s.partie.resteDecompte - (Date.now() - s.recu)); const n = Math.max(1, Math.ceil(r / 1000));
      const txt = n + (n === 1 ? '…' : ''); if (el.textContent !== txt) { el.textContent = txt; el.className = 'chiffre'; void el.offsetWidth; el.style.animation = 'none'; void el.offsetWidth; el.style.animation = ''; }
    } else $('decompte').classList.add('cache');
  }
  setInterval(tickDecompte, 80);

  // ---------- manche ----------
  function cle() { return `mc_saisie_${E.code}_${E.s.partie.numero}`; }
  function majManche(s) {
    const p = s.partie, moi = p.moi;
    const nouvelle = E.numeroVu !== p.numero || E.ecran !== 'jeu';
    if (E.numeroVu !== p.numero) {
      E.numeroVu = p.numero; E.casesAvant = null; $('decompte').classList.add('cache');
      setRetour('À vous !', 'ok go'); setTimeout(() => { if ($('retour').textContent === 'À vous !') setRetour('', ''); }, 1500); // le plateau et la saisie sont actifs dès cet instant
      $('saisie').value = (moi && moi.saisie) || st.sess(cle()) || ''; // une actualisation garde le texte déjà écrit
    }
    afficher('jeu');
    $('infoManche').textContent = `Manche ${p.numero}/${p.totalManches}`;
    $('infoCategorie').textContent = `${p.longueur} lettres`;
    $('enigme').textContent = p.enigme || '';
    const nouv = E.casesAvant ? p.cases.map((c, i) => c && !E.casesAvant[i]) : null;
    $('motCache').style.setProperty('--n', Math.max(p.longueur, 7));
    $('motCache').innerHTML = p.cases.map((l, i) => `<span class="case ${l ? '' : 'vide'} ${nouv && nouv[i] ? 'nouvelle indice' : ''}">${l ? esc(l) : ''}</span>`).join('');
    E.casesAvant = p.cases.slice();
    $('listeJeu').innerHTML = s.joueurs.map((j) => `<li class="${j.id === E.id ? 'moi' : ''} ${j.connecte ? '' : 'absent'}"><span class="initiale">${esc(j.pseudo[0].toUpperCase())}</span><span class="nom">${esc(j.pseudo)}</span><span class="role">${!j.connecte ? 'Reconnexion…' : !p.participants.includes(j.id) ? 'Joue à la prochaine manche' : j.id === E.id ? 'Toi' : 'Cherche…'}</span></li>`).join('');
    majControles();
    if (nouvelle && moi && moi.statut === 'cherche' && matchMedia('(pointer: fine)').matches) $('saisie').focus({ preventScroll: true });
  }
  function majControles() {
    const s = E.s; if (!s || s.etat !== 'manche') return;
    const p = s.partie, moi = p.moi, reste = resteManche();
    if (!moi) { $('btnValider').disabled = true; $('btnIndice').disabled = true; $('saisie').disabled = true; $('compteurs').textContent = ''; $('retour').textContent = 'Tu rejoindras la partie à la prochaine manche.'; return; }
    const cherche = moi.statut === 'cherche' && reste > 0;
    const verrou = Math.max(0, moi.verrouReste - (Date.now() - s.recu));
    $('saisie').disabled = !cherche;
    $('btnValider').disabled = !cherche || verrou > 0 || E.attenteValid !== null;
    const maxi = moi.indices >= moi.indicesMax;
    $('btnIndice').disabled = !cherche || maxi || E.attenteIndice !== null;
    $('btnIndice').textContent = maxi
      ? (p.D <= 1 ? 'Une seule lettre à trouver : pas d’indice' : 'Plus d’indice : il reste une lettre à trouver')
      : `Révéler une lettre · autonomie ${R.pts(R.autonomie(moi.indices, p.D))} → ${R.pts(R.autonomie(moi.indices + 1, p.D))}`;
    $('compteurs').textContent = `Indices : ${moi.indices} · Tentatives : ${moi.tentatives}/2`;
    if (moi.statut === 'trouve') setRetour(`Mot trouvé ! (${sec(moi.temps)}) Les autres cherchent encore…`, 'ok');
    else if (moi.statut === 'elimine') setRetour('Deux erreurs : ta manche est terminée, 0 point.', 'ko');
    else if (verrou > 0) setRetour(`Mot incorrect. Il te reste une tentative. Nouvelle validation dans ${Math.ceil(verrou / 1000)} s.`, 'ko');
    else if (moi.tentatives === 1) setRetour('Mot incorrect. Il te reste une tentative.', 'ko');
  }
  function setRetour(t, c) { const el = $('retour'); if (el.textContent !== t) el.textContent = t; el.className = 'retour ' + (c || ''); }
  function retour(m) {
    E.attenteValid = null;
    if (m.type === 'trouve') { setRetour('Mot trouvé !', 'ok'); try { sessionStorage.removeItem(cle()); } catch (e) {} }
    else if (m.type === 'erreur' || m.type === 'elimine' || m.type === 'tard' || m.type === 'verrou') setRetour(m.message, 'ko');
    majControles();
  }
  function resteManche() { const s = E.s; if (!s || s.etat !== 'manche') return 0; return Math.max(0, s.partie.resteManche - (Date.now() - s.recu)); }
  function tickChrono() {
    if (!E.s || E.s.etat !== 'manche') return;
    const r = resteManche(), urgent = r <= 10000;
    $('chrono').textContent = Math.ceil(r / 1000) + ' s'; $('chrono').classList.toggle('urgent', urgent);
    $('chronoBarre').style.transform = `scaleX(${r / E.s.partie.duree})`; $('chronoBarre').parentElement.classList.toggle('urgent', urgent);
    majControles();
  }
  setInterval(tickChrono, 100);

  // indice : un seul envoi par demande, même en cas de double appui
  $('btnIndice').onclick = () => {
    const p = E.s && E.s.partie; if (!p || !p.moi || E.attenteIndice !== null || $('btnIndice').disabled) return;
    E.attenteIndice = p.moi.indices; $('btnIndice').disabled = true;
    envoyer({ t: 'indice', deja: p.moi.indices });
    $('saisie').focus({ preventScroll: true });
  };
  $('formMot').onsubmit = (ev) => {
    ev.preventDefault();
    const p = E.s && E.s.partie; if (!p || !p.moi || E.attenteValid !== null || $('btnValider').disabled) return;
    const mot = $('saisie').value; if (!R.normaliser(mot)) { setRetour('Écris un mot avant de valider.', 'ko'); return; }
    E.attenteValid = p.moi.tentatives; $('btnValider').disabled = true;
    envoyer({ t: 'valider', mot, essai: p.moi.tentatives });
  };
  let tSaisie = 0;
  $('saisie').addEventListener('input', () => {
    if (!E.s || !E.s.partie) return; try { sessionStorage.setItem(cle(), $('saisie').value); } catch (e) {}
    clearTimeout(tSaisie); tSaisie = setTimeout(() => envoyer({ t: 'saisie', mot: $('saisie').value }), 400);
  });

  // ---------- bilan et classement final ----------
  const RES = { trouve: 'Trouvé', 'deux-erreurs': 'Deux erreurs', temps: 'Temps écoulé' };
  function majBilan(s) {
    const p = s.partie, b = p.bilan, final = s.etat === 'final';
    afficher('bilan');
    $('bilanMot').style.setProperty('--n', Math.max(b.mot.length, 7));
    $('bilanMot').innerHTML = [...b.mot].map((l) => `<span class="case">${esc(l)}</span>`).join('');
    $('bilanDefinition').innerHTML = `${esc(b.mot.charAt(0) + b.mot.slice(1).toLowerCase())} — ${esc(b.definition)}<br><span class="rappel">Énigme : « ${esc(b.enigme)} »</span>`;
    if (!final) {
      $('bilanEtape').textContent = `Bilan de la manche ${b.manche} sur ${p.totalManches} · ${b.categorie}`;
      const t = b.lignes.filter((l) => l.resultat === 'trouve').length;
      $('bilanTitre').textContent = t ? `${t} joueur${t > 1 ? 's ont' : ' a'} trouvé le mot` : 'Personne n’a trouvé le mot';
      const th = ['Joueur', 'Résultat', 'Temps', 'Tentatives', 'Indices', 'Autonomie', 'Rapidité', 'Manche', 'Total'];
      $('bilanTable').innerHTML = `<table class="res"><thead><tr>${th.map((h, i) => `<th class="${i < 2 ? 'g' : ''}">${h}</th>`).join('')}</tr></thead><tbody>${b.lignes.map((l, i) => `<tr class="${i === 0 ? 'premier' : ''}" data-id="${l.id}"><td>${esc(nom(l.id))}${l.id === E.id ? ' (toi)' : ''}</td><td class="g">${RES[l.resultat]}</td><td>${l.temps != null ? sec(l.temps) : '—'}</td><td>${l.tentatives}/2</td><td>${l.indices}/${b.D}</td><td>${R.dec(l.autonomie)}</td><td>${R.dec(l.rapidite)}</td><td class="fort">${d10(l.score10)}</td><td class="fort">${d10(l.cumul10)}</td></tr>`).join('')}</tbody></table>`;
      $('bilanListe').innerHTML = b.lignes.map((l, i) => `<details class="${i === 0 ? 'premier' : ''}" data-id="${l.id}"><summary><span class="rang">${i + 1}.</span><span class="nom">${esc(nom(l.id))}${l.id === E.id ? ' (toi)' : ''}</span><span class="sc">${d10(l.score10)}</span><span class="tot">· total ${d10(l.cumul10)}</span></summary><dl><dt>Résultat</dt><dd>${RES[l.resultat]}</dd><dt>Temps de validation</dt><dd>${l.temps != null ? sec(l.temps) : '—'}</dd><dt>Tentatives utilisées</dt><dd>${l.tentatives}/2</dd><dt>Indices</dt><dd>${l.indices}/${b.D}</dd><dt>Mot trouvé</dt><dd>${l.motTrouve}</dd><dt>Autonomie</dt><dd>${R.dec(l.autonomie)}</dd><dt>Rapidité</dt><dd>${R.dec(l.rapidite)}</dd><dt>Score de la manche</dt><dd>${d10(l.score10)}</dd><dt>Total cumulé</dt><dd>${d10(l.cumul10)}</dd></dl></details>`).join('');
      $('btnPret').textContent = p.prets.includes(E.id) ? 'Prêt ✓' : 'Prêt';
      $('btnPret').disabled = p.prets.includes(E.id);
      const co = s.joueurs.filter((j) => j.connecte).length;
      $('bilanAide').textContent = `${p.prets.length}/${co} prêt${p.prets.length > 1 ? 's' : ''} · la manche suivante démarre dès que tout le monde est prêt.`;
    } else {
      const F = p.final, g = F.gagnants;
      $('bilanEtape').textContent = `Partie terminée · manche ${b.manche} : ${b.mot}`;
      $('bilanTitre').innerHTML = g.length > 1 ? `🤝 Ex æquo : ${g.map((id) => esc(nom(id))).join(' et ')} avec ${d10(F.classement[0].total10)} / 100` : `🏆 ${g[0] === E.id ? 'Tu remportes' : esc(nom(g[0])) + ' remporte'} la partie avec ${d10(F.classement[0].total10)} / 100`;
      const rang = (i) => F.classement.findIndex((c) => c.total10 === F.classement[i].total10) + 1; // ex æquo : même rang
      const m5 = (c) => [0, 1, 2, 3, 4].map((k) => (c.manches[k] == null ? '—' : d10(c.manches[k])));
      $('bilanTable').innerHTML = `<table class="res"><thead><tr><th>#</th><th class="g">Joueur</th><th>Total / 100</th>${[1, 2, 3, 4, 5].map((k) => `<th>M${k}</th>`).join('')}<th>Mots trouvés</th><th>Indices</th><th>Temps moyen</th></tr></thead><tbody>${F.classement.map((c, i) => `<tr class="${g.includes(c.id) ? 'premier' : ''}" data-id="${c.id}"><td>${rang(i)}</td><td class="g">${g.includes(c.id) ? '🏆 ' : ''}${esc(nom(c.id))}${c.id === E.id ? ' (toi)' : ''}</td><td class="fort">${d10(c.total10)}</td>${m5(c).map((x) => `<td>${x}</td>`).join('')}<td>${c.trouves}/5</td><td>${c.indices}</td><td>${c.tempsMoyen != null ? sec(c.tempsMoyen) : '—'}</td></tr>`).join('')}</tbody></table>`;
      $('bilanListe').innerHTML = F.classement.map((c, i) => `<details class="${g.includes(c.id) ? 'premier' : ''}" data-id="${c.id}" ${i === 0 ? 'open' : ''}><summary><span class="rang">${rang(i)}.</span><span class="nom">${g.includes(c.id) ? '🏆 ' : ''}${esc(nom(c.id))}${c.id === E.id ? ' (toi)' : ''}</span><span class="sc">${d10(c.total10)}</span><span class="tot">/ 100</span></summary><dl>${m5(c).map((x, k) => `<dt>Manche ${k + 1}</dt><dd>${x}</dd>`).join('')}<dt>Mots trouvés</dt><dd>${c.trouves}/5</dd><dt>Indices utilisés</dt><dd>${c.indices}</dd><dt>Temps moyen (bonnes réponses)</dt><dd>${c.tempsMoyen != null ? sec(c.tempsMoyen) : '—'}</dd></dl></details>`).join('');
      $('bilanDecompte').textContent = '';
      $('btnPret').textContent = 'Revanche'; $('btnPret').disabled = s.joueurs.filter((j) => j.connecte).length < 2;
      $('bilanAide').textContent = 'Cinq nouvelles manches dans ce salon, scores remis à zéro.';
    }
  }
  setInterval(() => {
    const s = E.s; if (!s || s.etat !== 'bilan') return;
    const r = Math.max(0, s.partie.resteBilan - (Date.now() - s.recu));
    $('bilanDecompte').textContent = `Prochaine manche dans ${Math.ceil(r / 1000)} s`;
  }, 200);
  $('btnPret').onclick = () => {
    if (!E.s) return; $('btnPret').disabled = true;
    if (E.s.etat === 'final') { envoyer({ t: 'revanche' }); setTimeout(() => { if (E.s && E.s.etat === 'final') $('btnPret').disabled = false; }, 1500); }
    else envoyer({ t: 'pret' });
  };

  // ---------- accueil / salon ----------
  $('btnCreer').onclick = () => {
    const pseudo = $('pseudoAccueil').value.trim(); $('erreurAccueil').textContent = '';
    if (pseudo.length < 2) { $('erreurAccueil').textContent = 'Choisis un pseudo de 2 à 16 caractères.'; return; }
    st.set('mc_pseudo', pseudo);
    const go = () => envoyer({ t: 'creer', pseudo });
    if (E.ws && E.ws.readyState === 1) go(); else connecter(go);
  };
  $('pseudoAccueil').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btnCreer').click(); });
  $('btnRejoindre').onclick = () => {
    const pseudo = $('pseudoRejoindre').value.trim(); $('erreurRejoindre').textContent = '';
    if (pseudo.length < 2) { $('erreurRejoindre').textContent = 'Choisis un pseudo de 2 à 16 caractères.'; return; }
    const go = () => envoyer({ t: 'rejoindre', code: E.code, pseudo });
    if (E.ws && E.ws.readyState === 1) go(); else connecter(go);
  };
  $('pseudoRejoindre').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btnRejoindre').click(); });
  $('btnCopier').onclick = async () => { const v = $('lienInvitation').value; try { await navigator.clipboard.writeText(v); } catch (e) { $('lienInvitation').select(); document.execCommand('copy'); } toast('Lien copié !'); };
  $('selTheme').onchange = () => envoyer({ t: 'reglages', theme: $('selTheme').value });
  $('selDiff').onchange = () => envoyer({ t: 'reglages', difficulte: $('selDiff').value });
  $('btnLancer').onclick = () => { $('btnLancer').disabled = true; envoyer({ t: 'lancer' }); };
  $('btnQuitter').onclick = () => { if (!confirm('Quitter ce salon ?')) return; envoyer({ t: 'quitter' }); st.del('mc_' + E.code); E.code = null; E.id = null; location.href = location.pathname; };

  // ---------- démarrage ----------
  $('pseudoAccueil').value = st.get('mc_pseudo') || '';
  const code = (new URLSearchParams(location.search).get('salon') || '').toUpperCase();
  if (code) { E.code = code; afficher('rejoindre'); $('codeRejoindre').textContent = code; $('formRejoindre').classList.add('cache'); connecter(); }
  else afficher('accueil');
})();
