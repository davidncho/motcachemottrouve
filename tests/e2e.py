"""Test de bout en bout de Mot Caché, Mot Trouvé : trois sessions de navigateur indépendantes
(Aïcha sur ordinateur, David sur téléphone Pixel 7 émulé, Joël sur ordinateur) qui rejoignent le même lien
et jouent une partie complète de 5 manches, puis une revanche.
Serveur :  MCMT_TEST=1 PORT=8097 node server.js        (durées réelles : 60 s, décompte 3 s, bilan 12 s)
Test :     python3 tests/e2e.py http://localhost:8097
L'adresse de test /api/test/avancer simule le temps écoulé dans la manche (12 s, 36 s, 59,5 s…) sans attendre."""
import sys, time, json, os, urllib.request, urllib.parse
from playwright.sync_api import sync_playwright
BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8097'
OUT = os.path.join(os.path.dirname(__file__), 'captures'); os.makedirs(OUT, exist_ok=True)
res = []
def ok(n, c, d=''):
    res.append((n, bool(c), str(d))); print(('OK    ' if c else 'ÉCHEC ') + n + (f'  [{d}]' if d != '' else ''), flush=True); return c
def api(chemin, **kw):
    with urllib.request.urlopen(BASE + chemin + '?' + urllib.parse.urlencode(kw)) as r: return json.loads(r.read())
def attendre(f, t=10, pas=.05):
    t0 = time.time()
    while time.time() - t0 < t:
        try: v = f()
        except Exception: v = None
        if v: return v
        time.sleep(pas)
    return None
def S(pg): return pg.evaluate('() => window.__mc.s')
def P(pg): return S(pg)['partie']
def moi(pg): return P(pg)['moi']
def cases(pg): return pg.evaluate('() => [...document.querySelectorAll("#motCache .case")].map(c => c.textContent || "_").join(" ")')
def etat(pg, e, n=None): return attendre(lambda: S(pg)['etat'] == e and (n is None or P(pg)['numero'] == n), 20)
def ids(pg): return {j['pseudo']: j['id'] for j in S(pg)['joueurs']}
def d10(x): return f'{x / 10:.1f}'.replace('.', ',')

with sync_playwright() as p:
    exe = '/usr/bin/google-chrome'
    nav = [p.chromium.launch(executable_path=exe, args=['--no-sandbox']) for _ in range(3)]
    A = nav[0].new_context(viewport={'width': 1280, 'height': 860}, locale='fr-FR').new_page()
    B = nav[1].new_context(**p.devices['Pixel 7'], locale='fr-FR').new_page()
    C = nav[2].new_context(viewport={'width': 1100, 'height': 860}, locale='fr-FR').new_page()
    errs, trames = [], {'A': [], 'B': [], 'C': []}
    for pg, n in ((A, 'A'), (B, 'B'), (C, 'C')):
        pg.on('pageerror', lambda e, n=n: errs.append(f'{n}: {e}'))
        pg.on('websocket', lambda ws, n=n: ws.on('framereceived', lambda f, n=n: trames[n].append(f if isinstance(f, str) else str(f))))
    def valider_brut(pg, mot): pg.evaluate('(m) => window.__mc.ws.send(JSON.stringify({t: "valider", mot: m, essai: window.__mc.s.partie.moi.tentatives}))', mot)
    bilans = []
    def lire_bilan(pg):
        b = P(pg)['bilan']; bilans.append(b); return {x['id']: x for x in b['lignes']}

    # ================= Salon =================
    A.goto(BASE); A.fill('#pseudoAccueil', 'Aïcha'); A.click('text=Créer un salon')
    A.wait_for_selector('#salon:not(.cache)'); A.wait_for_function("document.getElementById('lienInvitation').value.includes('?salon=')")
    lien = A.input_value('#lienInvitation'); code = lien.split('=')[-1]
    ok('« Créer un salon » donne un lien d’invitation', '?salon=' in lien, lien)
    B.goto(lien); B.wait_for_selector('#formRejoindre:not(.cache)'); B.fill('#pseudoRejoindre', 'David'); B.tap('#btnRejoindre')
    C.goto(lien); C.wait_for_selector('#formRejoindre:not(.cache)'); C.fill('#pseudoRejoindre', 'Joël'); C.click('#btnRejoindre')
    ok('David (téléphone) et Joël rejoignent le même lien, sans compte', attendre(lambda: '3/8' in A.inner_text('#nbJoueurs')))
    ok('Réglages par défaut « Tous les thèmes » / « Tous les niveaux »', A.input_value('#selTheme') == 'tous' and A.input_value('#selDiff') == 'toutes' and 'Tous les niveaux' in A.inner_text('#selDiff'))
    I = ids(A)
    api('/api/test/forcer', code=code, mots='BASKETBALL,PAPA,ECUREUIL,CROCODILE,BANANE', offertes='A,A,U,O,B', indices='LBSKET,,EC,CRDILE,ANE')

    # ================= Manche 1 : BASKETBALL, exemple de référence =================
    A.click('#btnLancer')
    ok('Décompte commun « 3, 2, 1… » chez les trois joueurs', attendre(lambda: all(pg.is_visible('#decompte') for pg in (A, B, C)), 3) and 'Manche 1 sur 5' in B.inner_text('#decompteManche'), B.inner_text('#decompteChiffre'))
    ok('Pendant le décompte, ni plateau ni énigme ne sont envoyés', S(B)['etat'] == 'decompte' and P(B).get('cases') is None and P(B).get('enigme') is None)
    B.screenshot(path=f'{OUT}/01_decompte_mobile.png')
    etat(A, 'manche', 1); etat(B, 'manche', 1); etat(C, 'manche', 1); time.sleep(.2)
    ok('Même énigme, même longueur, même lettre offerte : _ A _ _ _ _ _ A _ _', cases(A) == cases(B) == cases(C) == '_ A _ _ _ _ _ A _ _' and B.inner_text('#infoCategorie') == '10 lettres' and A.inner_text('#enigme') == B.inner_text('#enigme') == C.inner_text('#enigme') and 'Michael Jordan' in B.inner_text('#enigme'), B.inner_text('#enigme'))
    ok('L’énigme remplace le thème : la catégorie n’est plus affichée', 'Sports' not in B.inner_text('#jeu') and P(B).get('categorie') is None)
    ok('Chrono de 60 s lancé quand le plateau apparaît, saisie autorisée', 58 <= int(B.inner_text('#chrono')[:-2]) <= 60 and B.is_enabled('#saisie') and not B.is_visible('#decompte'), B.inner_text('#chrono'))
    ok('D = 6 et coût affiché « Révéler une lettre · autonomie 10 → 8,3 »', P(A)['D'] == 6 and A.inner_text('#btnIndice') == 'Révéler une lettre · autonomie 10 → 8,3', A.inner_text('#btnIndice'))
    B.set_viewport_size({'width': 412, 'height': 430})  # clavier du téléphone ouvert
    vis = B.evaluate('() => ["enigme","motCache","saisie","btnValider","btnIndice","chrono"].map(id => { const r = document.getElementById(id).getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })')
    ok('Téléphone, clavier ouvert : énigme, mot, saisie, « J’ai trouvé ! », indice et chrono visibles', all(vis), vis)
    B.screenshot(path=f'{OUT}/02_clavier_ouvert_mobile.png'); B.set_viewport_size({'width': 412, 'height': 839})
    # Joël écrit, puis demande des indices (double clic sur le premier)
    C.fill('#saisie', 'BAS'); C.dblclick('#btnIndice'); attendre(lambda: moi(C)['indices'] == 1); time.sleep(.4)
    ok('Double clic sur l’indice : un seul indice compté', moi(C)['indices'] == 1)
    ok('Lettre répétée : L révélé à ses 2 positions pour 1 seul indice', cases(C) == '_ A _ _ _ _ _ A L L', cases(C))
    ok('Le texte déjà saisi est conservé après un indice', C.input_value('#saisie') == 'BAS')
    C.click('#btnIndice'); attendre(lambda: moi(C)['indices'] == 2); C.click('#btnIndice'); attendre(lambda: moi(C)['indices'] == 3); time.sleep(.2)
    ok('Joël, 3 indices (L, B, S) : B A S _ _ _ B A L L et coût « 5 → 3,3 »', cases(C) == 'B A S _ _ _ B A L L' and 'autonomie 5 → 3,3' in C.inner_text('#btnIndice'), C.inner_text('#btnIndice'))
    ok('Confidentialité : le plateau d’Aïcha et de David reste _ A _ _ _ _ _ A _ _', cases(A) == cases(B) == '_ A _ _ _ _ _ A _ _' and not any('"L"' in f or '"S"' in f for f in trames['A'] + trames['B']))
    B.tap('#btnIndice'); attendre(lambda: moi(B)['indices'] == 1); time.sleep(.2)
    ok('Même ordre d’indices pour tous : le 1er indice de David est aussi L', cases(B) == '_ A _ _ _ _ _ A L L' and 'autonomie 8,3 → 6,7' in B.inner_text('#btnIndice'), cases(B))
    ok('Le mot secret n’a jamais été transmis', not any('BASKETBALL' in f for f in trames['A'] + trames['B'] + trames['C']))
    # Aïcha se trompe une première fois
    A.fill('#saisie', 'baseball'); A.press('#saisie', 'Enter'); attendre(lambda: moi(A)['tentatives'] == 1); time.sleep(.2)
    ok('Première erreur : « Mot incorrect. Il te reste une tentative. »', 'Mot incorrect. Il te reste une tentative.' in A.inner_text('#retour') and A.is_disabled('#btnValider'), A.inner_text('#retour'))
    valider_brut(A, 'BASKETBALL'); time.sleep(.3)
    ok('Pendant les 3 s d’attente, une validation est refusée par le serveur', moi(A)['tentatives'] == 1 and moi(A)['statut'] == 'cherche')
    # David trouve à 12 s
    B.fill('#saisie', 'basketball'); api('/api/test/avancer', code=code, ecoule=12000); B.tap('#btnValider')
    attendre(lambda: moi(B)['statut'] == 'trouve')
    ok('David : « Mot trouvé ! » ; les autres continuent', 'Mot trouvé' in B.inner_text('#retour') and S(A)['etat'] == 'manche' and moi(A)['statut'] == 'cherche', B.inner_text('#retour'))
    time.sleep(3.0)
    A.fill('#saisie', 'BASKETBALL'); api('/api/test/avancer', code=code, ecoule=36000); A.press('#saisie', 'Enter')
    attendre(lambda: moi(A)['statut'] == 'trouve')
    ok('Aïcha valide après l’attente de 3 s (2e tentative)', moi(A)['tentatives'] == 2)
    # Joël valide juste APRÈS l'expiration
    api('/api/test/avancer', code=code, ecoule=59850); time.sleep(.3)
    C.evaluate('() => window.__mc.ws.send(JSON.stringify({t: "valider", mot: "BASKETBALL", essai: 0}))')
    etat(A, 'bilan', 1); etat(C, 'bilan', 1); time.sleep(.3)
    L = lire_bilan(A)
    ok('Validation arrivée après les 60 s : refusée (Joël, temps écoulé, 0 point)', L[I['Joël']]['resultat'] == 'temps' and L[I['Joël']]['score10'] == 0 and L[I['Joël']]['indices'] == 3)
    dv, ai = L[I['David']], L[I['Aïcha']]
    ok('BASKETBALL — David : 1/6, 12 s → 5 + 8,3 + 4,0 = 17,3', (dv['motTrouve'], round(dv['autonomie'], 1), round(dv['rapidite'], 1), dv['score10']) == (5, 8.3, 4.0, 173), f"t={dv['temps']} ms")
    ok('BASKETBALL — Aïcha : 0/6, 36 s → 5 + 10,0 + 2,0 = 17,0', (ai['motTrouve'], round(ai['autonomie'], 1), round(ai['rapidite'], 1), ai['score10']) == (5, 10.0, 2.0, 170), f"t={ai['temps']} ms")
    ok('BASKETBALL — Joël : temps écoulé, 3/6 → 0,0', L[I['Joël']]['autonomie'] == 0 and L[I['Joël']]['rapidite'] == 0)
    txt = A.inner_text('#bilanTable')
    ok('Bilan (ordinateur) : mot, définition, rappel de l’énigme, tableau complet', 'Sport où deux équipes' in A.inner_text('#bilanDefinition') and 'Énigme' in A.inner_text('#bilanDefinition') and all(x in txt for x in ['17,3', '17,0', '8,3', '4,0', '1/6', '3/6', 'Temps écoulé', '2/2', '12,1 s']), txt.replace('\n', ' | ').replace('\t', ' '))
    ok('Bilan (téléphone) : lignes dépliables', B.is_visible('#bilanListe') and not B.is_visible('#bilanTable') and B.locator('#bilanListe details').count() == 3)
    B.tap('#bilanListe details:first-child summary'); time.sleep(.2)
    ok('« Prochaine manche dans… » et bouton « Prêt »', 'Prochaine manche dans' in A.inner_text('#bilanDecompte') and A.is_visible('#btnPret'), A.inner_text('#bilanDecompte'))
    A.screenshot(path=f'{OUT}/03_bilan_basketball.png'); B.screenshot(path=f'{OUT}/04_bilan_basketball_mobile.png')
    t0 = time.time(); A.click('#btnPret'); B.tap('#btnPret')
    ok('« Prêt » : tant que tout le monde n’est pas prêt, on attend', S(C)['etat'] == 'bilan' and '2/3 prêts' in C.inner_text('#bilanAide'), C.inner_text('#bilanAide'))
    C.click('#btnPret'); etat(A, 'decompte', 2)
    ok('Tous prêts : la manche suivante démarre avant la fin des 12 s', time.time() - t0 < 4, f'{time.time() - t0:.1f} s')

    # ================= Manche 2 : PAPA (mot court) =================
    etat(A, 'manche', 2); etat(B, 'manche', 2); etat(C, 'manche', 2); time.sleep(.2)
    ok('PAPA, A offert : _ A _ A, D = 1, bouton d’indice désactivé, énigme affichée', 'premier mot de bébé' in A.inner_text('#enigme') and cases(A) == '_ A _ A' and P(A)['D'] == 1 and A.is_disabled('#btnIndice') and 'pas d’indice' in A.inner_text('#btnIndice'), A.inner_text('#btnIndice'))
    B.fill('#saisie', 'papa'); B.tap('#btnValider'); attendre(lambda: moi(B)['statut'] == 'trouve')
    A.fill('#saisie', 'PAPI'); A.press('#saisie', 'Enter'); attendre(lambda: moi(A)['tentatives'] == 1); time.sleep(3.1)
    A.fill('#saisie', 'PIPA'); A.press('#saisie', 'Enter'); attendre(lambda: moi(A)['statut'] == 'elimine')
    ok('Deuxième erreur : manche terminée pour Aïcha, 0 point', moi(A)['statut'] == 'elimine' and A.is_disabled('#saisie') and '0 point' in A.inner_text('#retour'), A.inner_text('#retour'))
    # Joël valide juste AVANT l'expiration
    C.fill('#saisie', 'Papa'); api('/api/test/avancer', code=code, ecoule=59600); C.press('#saisie', 'Enter')
    etat(A, 'bilan', 2); L = lire_bilan(A)
    ok('Validation à 59,6 s : acceptée (Joël, autonomie complète 10)', L[I['Joël']]['resultat'] == 'trouve' and L[I['Joël']]['autonomie'] == 10 and L[I['Joël']]['score10'] == 150, f"t={L[I['Joël']]['temps']} ms, score {d10(L[I['Joël']]['score10'])}")
    ok('Manche terminée dès que chacun a trouvé ou épuisé ses tentatives', S(A)['etat'] == 'bilan' and L[I['Aïcha']]['resultat'] == 'deux-erreurs')
    t0 = time.time(); etat(A, 'decompte', 3)
    ok('Sans « Prêt », la manche suivante démarre après 12 s de bilan', 10.5 < time.time() - t0 < 13.5, f'{time.time() - t0:.1f} s')

    # ================= Manche 3 : ÉCUREUIL (accents, reconnexion) =================
    etat(A, 'manche', 3); etat(B, 'manche', 3); time.sleep(.2)
    ok('ÉCUREUIL, U offert : _ _ U _ _ U _ _', cases(A) == '_ _ U _ _ U _ _', cases(A))
    A.click('#btnIndice'); attendre(lambda: moi(A)['indices'] == 1); time.sleep(.2)
    ok('Indice E : révèle É et E ensemble', cases(A) == 'É _ U _ E U _ _', cases(A))
    B.tap('#btnIndice'); attendre(lambda: moi(B)['indices'] == 1)
    B.fill('#saisie', 'ECUREUIX'); B.tap('#btnValider'); attendre(lambda: moi(B)['tentatives'] == 1)
    B.fill('#saisie', 'ecu'); B.dispatch_event('#saisie', 'input'); time.sleep(.6)
    B.reload(); etat(B, 'manche', 3); time.sleep(.4)
    ra = A.evaluate('() => { const s = window.__mc.s; return s.partie.resteManche - (Date.now() - s.recu); }'); rb = B.evaluate('() => { const s = window.__mc.s; return s.partie.resteManche - (Date.now() - s.recu); }')
    ok('Actualisation : plateau personnel, indices, tentatives, texte et temps commun retrouvés', cases(B) == 'É _ U _ E U _ _' and moi(B)['indices'] == 1 and moi(B)['tentatives'] == 1 and B.input_value('#saisie') == 'ecu' and abs(ra - rb) < 800 and S(B)['vous'] == I['David'], f'temps A={ra:.0f} B={rb:.0f} ms')
    A.fill('#saisie', 'ecureuil'); A.press('#saisie', 'Enter'); attendre(lambda: moi(A)['statut'] == 'trouve')
    ok('« ecureuil » sans accent accepté pour ÉCUREUIL', moi(A)['statut'] == 'trouve')
    time.sleep(2.6); B.fill('#saisie', 'écureuil'); B.tap('#btnValider'); C.fill('#saisie', 'ÉCUREUIL'); C.press('#saisie', 'Enter')
    etat(A, 'bilan', 3); L = lire_bilan(A)
    ok('Les trois ont trouvé (avec ou sans accents)', all(x['resultat'] == 'trouve' for x in L.values()))
    A.click('#btnPret'); B.tap('#btnPret'); C.click('#btnPret')

    # ================= Manche 4 : CROCODILE (indices au maximum, double validation) =================
    etat(A, 'manche', 4); etat(C, 'manche', 4); time.sleep(.2)
    ok('CROCODILE, O offert : _ _ O _ O _ _ _ _, D = 6', cases(C) == '_ _ O _ O _ _ _ _' and P(C)['D'] == 6, cases(C))
    for k in range(5): C.click('#btnIndice'); attendre(lambda k=k: moi(C)['indices'] == k + 1)
    time.sleep(.2)
    ok('Il reste toujours une lettre à deviner : après 5 indices, bouton désactivé', cases(C) == 'C R O C O D I L _' and C.is_disabled('#btnIndice') and moi(C)['indices'] == 5, cases(C))
    B.tap('#btnIndice'); attendre(lambda: moi(B)['indices'] == 1); B.tap('#btnIndice'); attendre(lambda: moi(B)['indices'] == 2)
    A.fill('#saisie', 'crocodile'); A.dblclick('#btnValider'); attendre(lambda: moi(A)['statut'] == 'trouve'); time.sleep(.2)
    ok('Double clic sur « J’ai trouvé ! » : une seule tentative comptée', moi(A)['tentatives'] == 1)
    B.fill('#saisie', 'CROCODILE'); B.tap('#btnValider'); C.fill('#saisie', 'crocodile'); C.click('#btnValider')
    etat(A, 'bilan', 4); L = lire_bilan(A)
    ok('Autonomie selon les indices : 10,0 / 6,7 / 1,7', [round(L[I[x]]['autonomie'], 1) for x in ('Aïcha', 'David', 'Joël')] == [10.0, 6.7, 1.7])
    A.click('#btnPret'); B.tap('#btnPret'); C.click('#btnPret')

    # ================= Manche 5 : BANANE =================
    etat(A, 'manche', 5); etat(B, 'manche', 5); etat(C, 'manche', 5); time.sleep(.2)
    ok('Manche 5 sur 5, B offert : B _ _ _ _ _', A.inner_text('#infoManche') == 'Manche 5/5' and cases(A) == 'B _ _ _ _ _')
    B.tap('#btnIndice'); attendre(lambda: moi(B)['indices'] == 1); time.sleep(.2)
    ok('Indice A sur BANANE : 2 cases, 1 indice', cases(B) == 'B A _ A _ _' and moi(B)['indices'] == 1, cases(B))
    A.fill('#saisie', 'banane'); A.press('#saisie', 'Enter'); B.fill('#saisie', 'BANANE'); B.tap('#btnValider')
    C.fill('#saisie', 'BAGNOLE'); C.press('#saisie', 'Enter'); attendre(lambda: moi(C)['tentatives'] == 1); time.sleep(3.1)
    C.fill('#saisie', 'BALANCE'); C.press('#saisie', 'Enter')
    etat(A, 'final'); etat(B, 'final'); etat(C, 'final'); time.sleep(.3)
    lire_bilan(A)

    # ================= Classement final =================
    F = P(A)['final']; cl = {c['id']: c for c in F['classement']}
    ok('Cinq bilans affichés (un par manche)', [b['manche'] for b in bilans] == [1, 2, 3, 4, 5])
    sommes = {pid: sum(next(l['score10'] for l in b['lignes'] if l['id'] == pid) for b in bilans) for pid in I.values()}
    ok('Classement final = somme exacte des 5 scores annoncés', all(cl[pid]['total10'] == sommes[pid] and cl[pid]['manches'] == [next(l['score10'] for l in b['lignes'] if l['id'] == pid) for b in bilans] for pid in I.values()), {k: d10(sommes[v]) for k, v in I.items()})
    trouves = {pid: sum(1 for b in bilans for l in b['lignes'] if l['id'] == pid and l['resultat'] == 'trouve') for pid in I.values()}
    ind = {pid: sum(l['indices'] for b in bilans for l in b['lignes'] if l['id'] == pid) for pid in I.values()}
    moy = {pid: (lambda ts: sum(ts) / len(ts) if ts else None)([l['temps'] for b in bilans for l in b['lignes'] if l['id'] == pid and l['resultat'] == 'trouve']) for pid in I.values()}
    ok('Mots trouvés, total des indices et temps moyen (bonnes réponses) exacts', all(cl[pid]['trouves'] == trouves[pid] and cl[pid]['indices'] == ind[pid] and abs((cl[pid]['tempsMoyen'] or 0) - (moy[pid] or 0)) < 1 for pid in I.values()), {k: (trouves[v], ind[v]) for k, v in I.items()})
    best = max(sommes.values()); g = [pid for pid in I.values() if sommes[pid] == best]
    ok('Vainqueur = meilleur total sur 100', F['gagnants'] == g and all(x <= 1000 for x in sommes.values()) and '/ 100' in A.inner_text('#bilanTitre'), A.inner_text('#bilanTitre'))
    txt = A.inner_text('#bilanTable').upper()
    ok('Tableau final : 5 manches, mots trouvés, indices, temps moyen', all(x in txt for x in ['M1', 'M5', 'MOTS TROUVÉS', 'INDICES', 'TEMPS MOYEN']) and B.is_visible('#bilanListe'))
    A.screenshot(path=f'{OUT}/05_classement_final.png'); B.screenshot(path=f'{OUT}/06_classement_final_mobile.png')

    # ================= Revanche =================
    B.tap('#btnPret'); etat(A, 'decompte', 1)
    ok('« Revanche » : 5 nouvelles manches dans le même salon, scores remis à zéro', S(A)['code'] == code and P(A)['numero'] == 1 and not P(A).get('bilan'))
    etat(A, 'manche', 1); time.sleep(.2)
    ok('Revanche : un nouveau mot, différent des 5 déjà joués', all(b['mot'] not in A.inner_text('#motCache') for b in bilans) and len(P(A)['cases']) >= 4, A.inner_text('#infoCategorie'))
    A.screenshot(path=f'{OUT}/07_revanche.png')

    ok('Aucune erreur JavaScript', not errs, errs)
    for n in nav: n.close()

nok = sum(1 for r in res if r[1]); print(f'\n{nok}/{len(res)} vérifications réussies')
json.dump([{'test': n, 'ok': c, 'detail': d} for n, c, d in res], open(os.path.join(OUT, 'resultats.json'), 'w'), ensure_ascii=False, indent=1)
sys.exit(0 if nok == len(res) else 1)
