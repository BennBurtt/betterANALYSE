# betterANALYSE

Analyseur stéréo pour le mixage : panorama par fréquence (vue « nebula »), spectre L/R et M/S, spectrogramme, vectorscope, corrélation globale et par tiers d'octave, loudness BS.1770-4 / EBU R128 avec true peak et normes de livraison (EBU, ATSC, Netflix, Disney+, Prime Video, musique). Disposition libre des panneaux.

## Compiler l'appli sur Mac (Apple Silicon)

Il faut Node.js (une seule fois) : `brew install node`, ou l'installeur de https://nodejs.org.

```sh
git clone https://github.com/BennBurtt/betteranalyse.git
cd betteranalyse
npm install
npm run build
npm run install-app
open /Applications/betterANALYSE.app
```

Au premier lancement, macOS demande l'accès au micro : accepte, c'est ce qui permet de lire BlackHole.

Mettre à jour plus tard : `git pull && npm install && npm run build && npm run install-app`

Tester sans compiler : `npm start`

## Brancher la DAW

1. Installe BlackHole 2ch (Existential Audio).
2. Dans Configuration audio et MIDI, crée un périphérique à sorties multiples (tes écoutes + BlackHole) et choisis-le comme sortie de la DAW.
3. Dans betterANALYSE : Entrée live, puis BlackHole 2ch dans la liste.

## Organisation

- `app/index.html` : l'appli complète (une seule page, s'ouvre aussi dans Chrome).
- `src/` : les sources de cette page. `engine.js` (FFT, loudness, true peak), `ui.js` (affichage), `page.html` (mise en page). Après une modification : `npm run page` reconstruit `app/index.html`, `npm test` vérifie les mesures sur les signaux de référence EBU Tech 3341 et 3342.
- `main.js` : la fenêtre de l'appli (Electron).

Limite connue : le loudness intégré porte sur tout le programme. Netflix, Disney+ et Prime Video mesurent le dialogue seul (porte Dialogue Intelligence) ; pour une livraison, confirmer avec Insight 2 (cible Netflix) ou NUGEN VisLM.
