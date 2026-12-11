# Déroulé du jeudi 10/12 (jonction à trois, J02)

Pour le PC de MaxX-J (`noeud-b`). Les étapes suivent la spec commune, 10.3. Commandes à lancer dans PowerShell, depuis le dossier du projet.

## La veille au soir

1. La PR du filtre et de l'IA (101) est relue par withRen et fusionnée.
2. Le dossier revient sur `main` à jour :

   ```powershell
   git switch main
   git pull --ff-only
   ```

3. Le nœud est relancé sur ce code (le filtre est lu au démarrage) :

   ```powershell
   powershell -ExecutionPolicy Bypass -File infra\demarrage-auto.ps1 -Arreter
   Start-ScheduledTask -TaskName 'SAE noeud-b'
   ```

4. Dans `.env` : `CHAINE=essai`, `OPENROUTER_API_KEY` et `NODE_SEED_REELLE` remplis. Ne jamais afficher ces valeurs.

## Sur la chaîne d'essai

1. **Les trois nœuds répondent**, avec le bloc zéro d'essai `9af1db54…652b08` :

   ```powershell
   foreach ($n in 'noeud-a', 'noeud-b', 'noeud-c') { try { $s = Invoke-RestMethod "http://${n}:8080/api/v1/status" -TimeoutSec 15; "$n  hauteur $($s.height)  tête $($s.tip_hash.Substring(0,8))  zéro $($s.genesis_hash.Substring(0,8))" } catch { "$n  ne répond pas" } }
   ```

   Le 09/12, `noeud-c` ne répondait pas sur le port 8080 (nœud arrêté ou pare-feu).

2. **Horloges** : à faire au début de chaque séance. Plus d'1 s d'écart avec la référence : régler l'heure de Windows à la main, puis relancer le nœud. Au-delà de 2 s avec les deux pairs, le nœud ne produit plus et l'application refuse d'écrire (503). Le 08/12 au soir, c'est arrivé plusieurs fois.

   ```powershell
   npm run horloge
   ```

3. **Cas de test** : rejouer ceux du dépôt commun. Ils tournent sur un nœud à part (127.0.0.20), sans toucher au nœud en marche. Le 09/12, les 15 cas rejouables passaient. Les scénarios (16, 20 à 22, 24 à 26, 34) se jouent en direct.

   ```powershell
   npm run cas -- <dossier du dépôt commun>\tests\vectors
   ```

4. **Trois messages par binôme**, écrits depuis chaque application. Après une minute, les trois nœuds ont la même tête (commande de l'étape 1).
5. **Coupure** : arrêter notre nœud 2 minutes, le relancer, puis vérifier qu'il rattrape la même tête.

   ```powershell
   powershell -ExecutionPolicy Bypass -File infra\demarrage-auto.ps1 -Arreter
   Start-ScheduledTask -TaskName 'SAE noeud-b'
   ```

6. **Redémarrage des trois en même temps** : même commande, au signal. Après une minute, aucun nœud n'est en `SYNCING` et les têtes sont identiques.

## Ouverture de la chaîne réelle

Pas avant 9 h, heure de Paris : le bloc zéro réel est daté du 10/12 à 08:00 UTC.

7. **Bloc zéro réel** : `npm run chaine-reelle` doit afficher `440b204e6e00fd97d1d06e95c2691a7334cc239f978fb74558c949dfc987b453`, comme chez les deux autres binômes (comparé le 09/12).
8. **Passage au réglage réel** : dans `.env`, `CHAINE=reelle`, puis relancer le nœud (commandes de l'étape 5). La chaîne réelle va dans `data/noeud-b-reelle.sqlite` ; celle d'essai reste dans `data/noeud-b-essai.sqlite`. Vérifier que les trois `genesis_hash` valent `440b204e…` (commande de l'étape 1).
9. **Une heure d'usage réel.** L'IA ne lit que ces messages. Suivre le worker dans l'état de l'application :

   ```powershell
   (Invoke-RestMethod http://127.0.0.1:3000/api/etat).ia
   ```

   Un lot part dès que 10 messages attendent, ou 2 minutes après le plus ancien. 50 requêtes par jour, dont 15 gardées pour l'oral.

## Si ça coince

| Signe | Cause probable | Que faire |
| --- | --- | --- |
| `pair_ignore` et « genesis_hash different » dans `data/noeud.log` | Une clé mal copiée, ou un nœud encore sur l'autre chaîne | Comparer les trois `genesis_hash`, puis le réglage `CHAINE` de chacun |
| « horloge à plus de 2 s » dans `data/noeud.log`, écriture refusée (503) | Heure du poste décalée | `npm run horloge`, régler l'heure, relancer le nœud |
| `ia.actif` faux sur la chaîne réelle | Clé absente ou refusée (pause de 10 min) | Vérifier `OPENROUTER_API_KEY` dans `.env`, sans l'afficher |
| Les résultats de l'IA restent en `timeout` | OpenRouter lent ou saturé | Regarder `data/noeud.log` ; le délai est de 45 s, réflexion coupée |
| Un pair ne répond pas sur le port 8080 | Nœud arrêté ou pare-feu | Le binôme concerné vérifie son nœud et sa règle de pare-feu Tailscale |
| Notre nœud ne répond plus, `data/noeud.log` finit par `^C^C` | Le nœud a reçu un Ctrl+C. Le 09/12, c'est arrivé à l'arrêt d'un serveur de test lancé depuis l'app Claude (cause probable, pas prouvée) | Relancer la tâche (`Start-ScheduledTask -TaskName 'SAE noeud-b'`). Pendant la séance, ne lancer ni arrêter de serveur de test sur ce PC |
