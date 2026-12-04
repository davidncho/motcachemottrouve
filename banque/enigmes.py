"""Ajoute à banque/mots.json l'énigme de chaque mot (fichiers banque/enigmes/<theme>.txt, une ligne « mot:énigme »).
Vérifie que chaque mot a son énigme et qu'aucune énigme ne contient le mot (ou son radical).
Usage : python3 banque/enigmes.py   (à relancer après banque/construire.py)"""
import json, os, re, sys, unicodedata
ICI = os.path.dirname(os.path.abspath(__file__))
def norm(s): return re.sub('[^A-Z]', '', unicodedata.normalize('NFD', s).encode('ascii', 'ignore').decode().upper())
def mots_de(s): return [norm(w) for w in re.split(r"[^\w]+", s) if w]
enigmes, doublons = {}, []
for f in sorted(os.listdir(os.path.join(ICI, 'enigmes'))):
    if not f.endswith('.txt'): continue
    for n, ligne in enumerate(open(os.path.join(ICI, 'enigmes', f), encoding='utf-8'), 1):
        ligne = ligne.strip()
        if not ligne or ligne.startswith('#'): continue
        mot, _, en = ligne.partition(':')
        if norm(mot) in enigmes: doublons.append(mot)
        enigmes[norm(mot)] = en.strip()
chemin = os.path.join(ICI, 'mots.json'); mots = json.load(open(chemin, encoding='utf-8'))
manquants, fuites = [], []
for m in mots:
    e = enigmes.get(m['forme'])
    if not e: manquants.append(m['mot']); m.pop('enigme', None); continue
    rad = m['forme'][:5] if len(m['forme']) >= 5 else m['forme']
    if any(w == m['forme'] or (len(rad) >= 5 and w.startswith(rad)) for w in mots_de(e)): fuites.append(f"{m['mot']} : {e}")
    m['enigme'] = e
json.dump(mots, open(chemin, 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
avec = sum(1 for m in mots if m.get('enigme'))
print(f'Énigmes : {avec} / {len(mots)} mots')
if manquants: print('Sans énigme :', ', '.join(manquants))
if doublons: print('Énigmes en double :', ', '.join(doublons))
if fuites: print(f'Énigmes qui révèlent le mot ({len(fuites)}) :'); print('\n'.join('  ' + x for x in fuites))
inutiles = set(enigmes) - {m['forme'] for m in mots}
if inutiles: print('Énigmes sans mot dans la banque :', ', '.join(sorted(inutiles)))
sys.exit(1 if manquants or fuites else 0)
