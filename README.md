# Songo — Serveur Node.js (mode 2 joueurs distant)

## Prérequis
- Node.js ≥ 18

## Installation & démarrage

```bash
cd songo-server
npm install
npm start
# → Listening on http://localhost:3000
```

Ouvrez **http://localhost:3000** dans deux onglets (ou sur deux machines
du même réseau en remplaçant `localhost` par l'IP de la machine serveur).

---

## Comment jouer en ligne

### Joueur 1 (SUD — commence la partie)
1. Cliquez **🌐 2 Joueurs (en ligne)**
2. Onglet **Créer** → entrez votre pseudo → **Créer la partie**
3. Un code à 6 caractères s'affiche (ex : `AB12CD`). Copiez-le et envoyez-le à votre adversaire.

### Joueur 2 (NORD)
1. Cliquez **🌐 2 Joueurs (en ligne)**
2. Onglet **Rejoindre** → entrez votre pseudo et le code reçu → **Rejoindre**

La partie démarre automatiquement dès que les deux joueurs sont connectés.
L'état est synchronisé toutes les **2 secondes** par polling AJAX.

---

## Architecture

```
songo-server/
├── server.js          ← Serveur Express (API REST)
├── package.json
└── public/            ← Servi statiquement par Express
    ├── index.html
    ├── songo.js       ← Logique + AJAX client
    └── style.css
```

## API REST

| Méthode | Route                     | Description                          |
|---------|---------------------------|--------------------------------------|
| POST    | `/api/games`              | Créer une partie → `{ gameId }`      |
| GET     | `/api/games/:id`          | Lire l'état courant                  |
| PATCH   | `/api/games/:id/join`     | Rejoindre (enregistre nordName)      |
| PUT     | `/api/games/:id`          | Pousser un coup (état complet)       |

Les parties inactives depuis plus de **2 heures** sont supprimées automatiquement.
