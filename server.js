/* ================================================
   SONGO — Serveur Node.js (Express + AJAX)
   Stockage en mémoire (Map) — pas de base de données
   Port : 3000
   ================================================ */
"use strict";

const express = require("express");
const path    = require("path");

const app  = express();
const PORT = process.env.PORT || 3000;

// ── Middleware ──────────────────────────────────────
app.use(express.json());
app.use(express.static(path.join(__dirname, "public"))); // sert index.html + assets

// ── Stockage en mémoire ─────────────────────────────
// Map<gameId, gameRecord>
const games = new Map();

// Génère un ID court aléatoire (6 caractères alphanumériques)
function genId() {
  return Math.random().toString(36).slice(2, 8).toUpperCase();
}

// Nettoie les parties inactives depuis plus de 2h
function pruneOldGames() {
  const TWO_HOURS = 2 * 60 * 60 * 1000;
  const now = Date.now();
  for (const [id, g] of games) {
    if (now - g.updatedAt > TWO_HOURS) games.delete(id);
  }
}
setInterval(pruneOldGames, 10 * 60 * 1000); // toutes les 10 min

// ════════════════════════════════════════════════════
//  ROUTES
// ════════════════════════════════════════════════════

// POST /api/games  → créer une nouvelle partie
app.post("/api/games", (req, res) => {
  const { sudName } = req.body;
  if (!sudName) return res.status(400).json({ error: "sudName requis" });

  const gameId = genId();
  const now    = Date.now();

  const record = {
    gameId,
    sudName,
    nordName:  null,          // sera renseigné quand l'adversaire rejoint
    boardNord: Array(7).fill(5),
    boardSud:  Array(7).fill(5),
    storeNord: 0,
    storeSud:  0,
    turn:      1,             // 0 = NORD, 1 = SUD ; SUD (créateur) commence
    over:      false,
    winner:    null,
    seq:       0,             // incrémenté à chaque coup
    createdAt: now,
    updatedAt: now,
  };

  games.set(gameId, record);
  res.json({ gameId });
});

// GET /api/games/:id  → lire l'état courant
app.get("/api/games/:id", (req, res) => {
  const record = games.get(req.params.id.toUpperCase());
  if (!record) return res.status(404).json({ error: "Partie introuvable" });
  res.json(record);
});

// PATCH /api/games/:id/join  → rejoindre (enregistre nordName)
app.patch("/api/games/:id/join", (req, res) => {
  const record = games.get(req.params.id.toUpperCase());
  if (!record) return res.status(404).json({ error: "Partie introuvable" });

  const { nordName } = req.body;
  if (!nordName) return res.status(400).json({ error: "nordName requis" });
  if (record.nordName) return res.status(409).json({ error: "Partie déjà complète" });

  record.nordName  = nordName;
  record.updatedAt = Date.now();
  games.set(record.gameId, record);
  res.json(record);
});

// PUT /api/games/:id  → pousser un nouvel état (après un coup)
app.put("/api/games/:id", (req, res) => {
  const record = games.get(req.params.id.toUpperCase());
  if (!record) return res.status(404).json({ error: "Partie introuvable" });

  const {
    boardNord, boardSud, storeNord, storeSud,
    turn, over, winner,
  } = req.body;

  // Validation minimale
  if (!Array.isArray(boardNord) || !Array.isArray(boardSud))
    return res.status(400).json({ error: "Plateau invalide" });

  Object.assign(record, {
    boardNord, boardSud, storeNord, storeSud,
    turn, over, winner,
    seq:       record.seq + 1,
    updatedAt: Date.now(),
  });

  games.set(record.gameId, record);
  res.json({ seq: record.seq });
});

// ── Démarrage ─────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`SONGO server listening on http://localhost:${PORT}`);
});
