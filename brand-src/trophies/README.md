# Trophées 3D de la fiche joueur

Source des images `public/img/trophies/*.webp` : modèles et studio dans `main.js`, rendus par lancer de rayons dans le navigateur.

1. Copier ce dossier hors du dépôt, puis `npm i three@0.170 three-mesh-bvh@0.7.8 three-gpu-pathtracer@0.0.23` et `mkdir out`.
2. `node serve.mjs`, ouvrir `http://localhost:3377/index.html`.
3. Dans la console : `for (const n of names) await shoot(n, 480, 2, 400)` (les PNG arrivent dans `out/`).
4. `python export.py . <dépôt>/public/img/trophies` (demande Pillow).
