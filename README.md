# Pépites

Un fil infini de « cartes de savoir » à faire défiler, façon Deepstash, mais gratuit et personnel.

- **Matière** : Wikipédia (français, et anglais si l'article français est trop court).
- **Écriture des cartes** : l'API Gemini de Google, palier gratuit, sur deux voies en parallèle — Gemini Flash-Lite (puis Gemma 4 en relais) pour les anecdotes, simples et moyennes ; Gemini 4 Hydrogen (puis Gemini Flash en relais) pour les complexes. Réflexion des modèles réglée au minimum pour des réponses rapides.
- **Sans clé ou quota épuisé** : extraits Wikipédia bruts (mode éco), le fil ne s'arrête jamais.
- **Tout reste sur le téléphone** : cartes, réglages et clé API sont stockés dans le navigateur (IndexedDB). Rien n'est envoyé ailleurs qu'à Wikipédia et Google.

## Installer

1. Mets ces fichiers dans un dépôt GitHub public, puis active **Settings › Pages › Deploy from a branch › main / (root)**.
2. Ouvre l'adresse `https://TON-PSEUDO.github.io/NOM-DU-DEPOT/` dans Chrome sur Android, puis menu **⋮ › Ajouter à l'écran d'accueil › Installer**.
3. Crée une clé gratuite sur <https://aistudio.google.com/apikey>, colle-la dans **Réglages › Enregistrer et tester**.

Ne mets jamais ta clé API dans ce dépôt : elle se colle uniquement dans l'appli.

## Mettre à jour

Remplace les fichiers modifiés dans le dépôt et change `VERSION` en haut de `sw.js`. L'appli propose « Mettre à jour » à la prochaine ouverture.

## Adapter les cartes à tes goûts

- **Niveau par thème** (Thèmes › touche un thème › Mon niveau) : débutant, curieux ou expert. En « expert », l'IA ne t'explique jamais les bases du domaine. Opéra & chant est réglé sur « expert » par défaut.
- **Avis sur les cartes** : « Plus de ça » et « Moins » ouvrent une petite fenêtre avec des motifs en un tap (trop facile, jargon pas expliqué…) et un commentaire facultatif. Tes derniers commentaires sur un thème sont glissés dans les consignes de l'IA pour ce thème.
- **Réglages › Mes retours** : copie tes avis (bilan par thème et par niveau, motifs, commentaires) pour les envoyer à Claude, qui pourra retoucher les thèmes, les articles et les consignes.

## Importer des cartes (Qwen, Gemini, autre IA)

Réglages › Données › « Copier les consignes pour une IA » donne le texte à coller dans n'importe quelle IA avec un article. Colle ensuite sa réponse (un tableau JSON) dans « Importer ». Format accepté :

```json
[
  {
    "niveau": "simple",
    "titre": "Le « si magique » : jouer sans mentir",
    "texte": "Premier paragraphe.\n\nSecond paragraphe.",
    "a_retenir": "Une phrase qui condense l'idée.",
    "prudence": "",
    "theme": "theatre",
    "source_title": "Constantin Stanislavski",
    "source_url": "https://fr.wikipedia.org/wiki/Constantin_Stanislavski"
  }
]
```

`niveau` : `anecdote`, `simple`, `moyen` ou `complexe`. Les exports de l'appli (« Tout exporter ») se réimportent aussi tels quels, sans doublons.

## Fichiers

| Fichier | Rôle |
| --- | --- |
| `index.html` | Interface : fil, réserve, thèmes, réglages |
| `engine.js` | Moteur : Wikipédia, API Gemini, quotas, stockage |
| `themes.js` | Thèmes et sous-thèmes de départ (modifiables dans l'appli) |
| `sw.js` | Hors ligne, mises à jour, remplissage en arrière-plan |
| `manifest.webmanifest`, `icon*` | Installation sur l'écran d'accueil |
