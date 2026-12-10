# ibetterANALYSE

Analyseur stéréo pour le mixage : panorama par fréquence (vue « nebula »), spectre L/R et M/S, spectrogramme, vectorscope, corrélation globale et par tiers d'octave, loudness BS.1770-4 / EBU R128 avec true peak et normes de livraison (EBU, ATSC, Netflix, Disney+, Prime Video, musique). Disposition libre des panneaux.

## Compiler l'appli sur Mac (Apple Silicon)

Il faut (une seule fois) Node.js (`brew install node`) et les outils de compilation d'Apple (`xcode-select --install`), qui servent à compiler le petit module natif lisant toutes les voies de la carte son (Chromium s'arrête à deux voies).

```sh
git clone https://github.com/BennBurtt/betteranalyse.git
cd betteranalyse
npm install
npm run build
npm run install-app
open /Applications/ibetterANALYSE.app
```

Au premier lancement, macOS demande l'accès au micro : accepte, c'est ce qui permet de lire BlackHole.

Mettre à jour plus tard : `git pull && npm install && npm run build && npm run install-app`

Tester sans compiler : `npm start`

## Versions Intel et Universal

- Sur le Mac : `npm run build-intel` (Mac Intel) ou `npm run build-universal` (Intel + Apple Silicon dans une seule app), résultat dans `dist/`.
- Sur GitHub, sans rien installer : onglet **Actions** > **Build macOS apps** > **Run workflow**. Au bout de quelques minutes, les trois apps zippées (Apple Silicon, Intel, Universal) sont téléchargeables en bas de la page du build. Pousser une étiquette `v1.1.0` crée aussi une Release avec les trois zips.

## Brancher la DAW

1. Installe BlackHole 2ch (Existential Audio).
2. Dans Configuration audio et MIDI, crée un périphérique à sorties multiples (tes écoutes + BlackHole) et choisis-le comme sortie de la DAW.
3. ibetterANALYSE écoute l'entrée dès l'ouverture : choisis BlackHole 2ch dans la liste en haut (le choix est retenu).

## Organisation

- `app/index.html` : l'appli complète (une seule page, s'ouvre aussi dans Chrome).
- `src/` : les sources de cette page. `engine.js` (FFT, loudness, true peak), `ui.js` (affichage), `page.html` (mise en page). Après une modification : `npm run page` reconstruit `app/index.html`.
- `main.js` : la fenêtre de l'appli (Electron) ; `preload.js` : le pont vers le module natif.
- `native/capture.swift` : module natif Core Audio, lit toutes les voies d'une entrée (jusqu'à 64), compilé par `npm run helper`.

## Formats et sources des calculs

- Formats 2.0 à 9.1.6, ordre ITU-R / SMPTE par défaut (ordre de sortie du renderer Dolby Atmos), Film / Pro Tools ou DTS.
- Downmix L/R (panorama, sources « L/R downmix ») : Lo = L + 0,707·C + 0,707·Ls, Ro = R + 0,707·C + 0,707·Rs (ITU-R BS.775, Lo/Ro Dolby), LFE exclu ; les formats au-delà du 5.1 sont d'abord ramenés en 5.1.
- Repli en 5.1 : Ls = Lss + Lrs, Rs = Rss + Rrs (downmix « standard » Dolby 7.1 → 5.1). Larges et hauteurs : approximation (−3 dB vers la voie de même côté), le renderer Dolby faisant un re-rendu spatial sans matrice publiée.
- Loudness : BS.1770-4, L/R/C ×1,0, surrounds ×1,41, LFE exclu ; au-delà du 5.1, mesure (et true peak) sur le repli 5.1, comme la mesure Atmos sur re-rendu 5.1.

Limite connue : le loudness intégré porte sur tout le programme. Netflix, Disney+ et Prime Video mesurent le dialogue seul (porte Dialogue Intelligence) ; pour une livraison, confirmer avec Insight 2 (cible Netflix) ou NUGEN VisLM.
