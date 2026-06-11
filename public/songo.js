/* ================================================
   SONGO — Logique complète + mode en ligne AJAX
   Backend : serveur Node.js local (/api/games)
   ================================================ */
"use strict";

// ── Constantes ──────────────────────────────────────
const PITS       = 7;
const INIT_SEEDS = 5;
const WIN_THRESH = 40;
const END_THRESH = 10;
const PLAYER     = { NORD: 0, SUD: 1 };

// ── État global ──────────────────────────────────────
let state    = {};
let vsAI     = false;
let animLock = false;

// ── État en ligne ────────────────────────────────────
const online = {
  active:    false,
  gameId:    "",         // ID court de la partie (ex : "AB12CD")
  myRole:    null,       // PLAYER.NORD ou PLAYER.SUD
  myName:    "",
  oppName:   "",
  pollTimer: null,
  lastSeq:   -1,
  POLL_MS:   2000,
};

// ════════════════════════════════════════════════════
//  AJAX — helpers vers le serveur Node.js
// ════════════════════════════════════════════════════

/** POST /api/games  → crée une partie, retourne { gameId } */
async function apiCreateGame(sudName) {
  const res = await fetch("/api/games", {
    method:  "POST",
    headers: { "Content-Type": "application/json" },
    body:    JSON.stringify({ sudName }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `Erreur HTTP ${res.status}`);
  }
  return res.json(); // { gameId }
}

/** GET /api/games/:id  → lit l'état courant */
async function apiReadGame(gameId) {
  const res = await fetch(`/api/games/${gameId}`);
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `Erreur HTTP ${res.status}`);
  }
  return res.json(); // record complet
}

/** PATCH /api/games/:id/join  → enregistre nordName, retourne le record */
async function apiJoinGame(gameId, nordName) {
  const res = await fetch(`/api/games/${gameId}/join`, {
    method:  "PATCH",
    headers: { "Content-Type": "application/json" },
    body:    JSON.stringify({ nordName }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `Erreur HTTP ${res.status}`);
  }
  return res.json(); // record complet
}

/** PUT /api/games/:id  → pousse le nouvel état après un coup */
async function apiUpdateGame(gameId, payload) {
  const res = await fetch(`/api/games/${gameId}`, {
    method:  "PUT",
    headers: { "Content-Type": "application/json" },
    body:    JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `Erreur HTTP ${res.status}`);
  }
  return res.json(); // { seq }
}

// ════════════════════════════════════════════════════
//  NAVIGATION
// ════════════════════════════════════════════════════
function showScreen(id) {
  document.querySelectorAll(".screen").forEach(s => s.classList.remove("active"));
  document.getElementById(id).classList.add("active");
}

document.getElementById("btn-vs-ai").addEventListener("click", () => {
  vsAI = true; online.active = false; startGame();
});
document.getElementById("btn-vs-human").addEventListener("click", () => {
  vsAI = false; online.active = false; startGame();
});
document.getElementById("btn-vs-online").addEventListener("click", () => {
  stopPolling();
  showScreen("screen-online");
});
document.getElementById("btn-back-online").addEventListener("click",  () => showScreen("screen-title"));
document.getElementById("btn-rules-title").addEventListener("click",  () => showScreen("screen-rules"));
document.getElementById("btn-back-rules").addEventListener("click",   () => showScreen("screen-title"));
document.getElementById("btn-rules-game").addEventListener("click",   () => showScreen("screen-rules"));
document.getElementById("btn-menu").addEventListener("click", () => {
  stopPolling();
  showScreen("screen-title");
});
document.getElementById("btn-play-again").addEventListener("click", () => {
  hideOverlay();
  if (online.active) {
    stopPolling();
    showScreen("screen-online");
  } else {
    startGame();
  }
});
document.getElementById("btn-go-menu").addEventListener("click", () => {
  hideOverlay();
  stopPolling();
  showScreen("screen-title");
});
document.getElementById("btn-new-game").addEventListener("click", () => startGame());

// ── Tabs lobby ───────────────────────────────────────
document.getElementById("tab-create").addEventListener("click", () => {
  document.getElementById("tab-create").classList.add("active");
  document.getElementById("tab-join").classList.remove("active");
  document.getElementById("panel-create").classList.remove("hidden");
  document.getElementById("panel-join").classList.add("hidden");
});
document.getElementById("tab-join").addEventListener("click", () => {
  document.getElementById("tab-join").classList.add("active");
  document.getElementById("tab-create").classList.remove("active");
  document.getElementById("panel-join").classList.remove("hidden");
  document.getElementById("panel-create").classList.add("hidden");
});

document.getElementById("btn-copy-code").addEventListener("click", () => {
  const code = document.getElementById("share-code").textContent;
  navigator.clipboard.writeText(code).then(() => {
    document.getElementById("btn-copy-code").textContent = "✓ Copié !";
    setTimeout(() => { document.getElementById("btn-copy-code").textContent = "Copier"; }, 2000);
  });
});

// ════════════════════════════════════════════════════
//  LOBBY — Créer une partie
// ════════════════════════════════════════════════════
document.getElementById("btn-create-game").addEventListener("click", async () => {
  const name = document.getElementById("create-name").value.trim() || "Joueur 1";

  showLobbyStatus("create", "Création de la partie en cours…", "loading");
  document.getElementById("btn-create-game").disabled = true;

  try {
    const { gameId } = await apiCreateGame(name);

    online.gameId = gameId;
    online.myRole = PLAYER.SUD;
    online.myName = name;

    document.getElementById("share-code").textContent = gameId;
    document.getElementById("create-code-box").classList.remove("hidden");
    showLobbyStatus("create", "Partie créée ! Partagez le code avec votre adversaire.", "ok");

    // Polling : attendre que NORD rejoigne
    startPollingLobby();

  } catch (e) {
    showLobbyStatus("create", "Erreur : " + e.message, "error");
    document.getElementById("btn-create-game").disabled = false;
  }
});

// ── Polling lobby (attente adversaire) ──────────────
function startPollingLobby() {
  stopPolling();
  online.pollTimer = setInterval(async () => {
    try {
      const record = await apiReadGame(online.gameId);
      if (record.nordName) {
        stopPolling();
        online.oppName = record.nordName;
        document.getElementById("waiting-msg").textContent =
          `✓ ${record.nordName} a rejoint la partie !`;
        state = recordToState(record);
        online.active = true;
        launchOnlineGame();
      }
    } catch (_) { /* silencieux */ }
  }, online.POLL_MS);
}

// ════════════════════════════════════════════════════
//  LOBBY — Rejoindre une partie
// ════════════════════════════════════════════════════
document.getElementById("btn-join-game").addEventListener("click", async () => {
  const code = document.getElementById("join-code").value.trim().toUpperCase();
  const name = document.getElementById("join-name").value.trim() || "Joueur 2";

  if (!code) {
    showLobbyStatus("join", "Veuillez coller le code de partie.", "error"); return;
  }

  showLobbyStatus("join", "Connexion à la partie…", "loading");
  document.getElementById("btn-join-game").disabled = true;

  try {
    const record = await apiJoinGame(code, name);

    online.gameId  = code;
    online.myRole  = PLAYER.NORD;
    online.myName  = name;
    online.oppName = record.sudName;
    online.active  = true;

    state = recordToState(record);
    showLobbyStatus("join", `Connecté ! Bienvenue ${name}. En attente du premier coup de ${record.sudName}…`, "ok");
    setTimeout(launchOnlineGame, 800);

  } catch (e) {
    showLobbyStatus("join", "Erreur : " + e.message, "error");
    document.getElementById("btn-join-game").disabled = false;
  }
});

// ════════════════════════════════════════════════════
//  SÉRIALISATION état ↔ record serveur
// ════════════════════════════════════════════════════
function recordToState(rec) {
  return {
    board:  [ [...rec.boardNord], [...rec.boardSud] ],
    store:  [ rec.storeNord, rec.storeSud ],
    turn:   rec.turn,
    over:   rec.over,
    winner: rec.winner,
  };
}

function stateToPayload() {
  return {
    boardNord: [...state.board[PLAYER.NORD]],
    boardSud:  [...state.board[PLAYER.SUD]],
    storeNord: state.store[PLAYER.NORD],
    storeSud:  state.store[PLAYER.SUD],
    turn:      state.turn,
    over:      state.over,
    winner:    state.winner,
  };
}

// ════════════════════════════════════════════════════
//  LANCEMENT PARTIE EN LIGNE
// ════════════════════════════════════════════════════
function launchOnlineGame() {
  buildBoard();
  updateUI();
  showScreen("screen-game");
  document.getElementById("online-badge").classList.remove("hidden");
  document.getElementById("online-badge-text").textContent =
    `🌐 ${online.myName} (${online.myRole === PLAYER.SUD ? "SUD" : "NORD"}) vs ${online.oppName}`;

  // Réinitialiser le lobby pour la prochaine utilisation
  document.getElementById("create-code-box").classList.add("hidden");
  document.getElementById("btn-create-game").disabled = false;
  document.getElementById("btn-join-game").disabled   = false;
  hideLobbyStatus("create");
  hideLobbyStatus("join");

  startPollingGame();

  if (isMyTurn()) {
    setMessage("C'est votre tour. Choisissez une case.");
  } else {
    setMessage(`En attente du coup de ${online.oppName}…`);
  }
}

function isMyTurn() {
  return online.active && state.turn === online.myRole;
}

// ── Polling jeu ──────────────────────────────────────
function startPollingGame() {
  stopPolling();
  online.lastSeq = -1;
  online.pollTimer = setInterval(pollGameState, online.POLL_MS);
}

async function pollGameState() {
  if (!online.active || !online.gameId) return;
  try {
    const record = await apiReadGame(online.gameId);
    setPingStatus(true);

    if (record.seq === online.lastSeq) return; // rien de nouveau
    online.lastSeq = record.seq;

    // Mettre à jour uniquement si ce sont des données adverses
    if (!animLock && (state.turn !== online.myRole || record.turn === online.myRole)) {
      state = recordToState(record);
      online.oppName = online.myRole === PLAYER.SUD ? record.nordName : record.sudName;
      updateUI();

      if (state.over) {
        handleOnlineEnd(record);
      } else if (isMyTurn()) {
        setMessage("C'est votre tour. Choisissez une case.");
      } else {
        setMessage(`En attente du coup de ${online.oppName}…`);
      }
    }

    if (record.over && !state.over) {
      state.over   = record.over;
      state.winner = record.winner;
      handleOnlineEnd(record);
    }

  } catch (_) {
    setPingStatus(false);
  }
}

function handleOnlineEnd(record) {
  stopPolling();
  state.over   = record.over;
  state.winner = record.winner;
  state.store  = [record.storeNord, record.storeSud];
  updateUI();
  setTimeout(() => endGame(state.winner), 600);
}

function stopPolling() {
  if (online.pollTimer) { clearInterval(online.pollTimer); online.pollTimer = null; }
}

function setPingStatus(ok) {
  const dot = document.getElementById("online-ping");
  if (!dot) return;
  dot.classList.toggle("offline", !ok);
}

// ════════════════════════════════════════════════════
//  PUSH D'UN COUP VIA AJAX
// ════════════════════════════════════════════════════
async function pushMoveOnline() {
  try {
    const { seq } = await apiUpdateGame(online.gameId, stateToPayload());
    online.lastSeq = seq;
    setPingStatus(true);
  } catch (e) {
    setMessage("⚠ Erreur de sync : " + e.message, "warning");
    setPingStatus(false);
  }
}

// ════════════════════════════════════════════════════
//  LOGIQUE DE JEU (identique à la version locale)
// ════════════════════════════════════════════════════

function initState() {
  return {
    board:  [ Array(PITS).fill(INIT_SEEDS), Array(PITS).fill(INIT_SEEDS) ],
    store:  [0, 0],
    turn:   PLAYER.SUD,
    over:   false,
    winner: null,
  };
}

function startGame() {
  state    = initState();
  animLock = false;
  online.active = false;
  document.getElementById("online-badge").classList.add("hidden");
  document.getElementById("btn-new-game").style.display = "none";
  buildBoard();
  updateUI();
  showScreen("screen-game");
  if (vsAI && state.turn === PLAYER.NORD) setTimeout(aiPlay, 700);
}

// ── DOM plateau ──────────────────────────────────────
function buildBoard() {
  const rowNord = document.getElementById("row-nord");
  const rowSud  = document.getElementById("row-sud");
  rowNord.innerHTML = "";
  rowSud.innerHTML  = "";
  for (let i = 0; i < PITS; i++) rowNord.appendChild(createPit(PLAYER.NORD, i));
  for (let i = PITS - 1; i >= 0; i--) rowSud.appendChild(createPit(PLAYER.SUD, i));
}

function createPit(player, idx) {
  const el = document.createElement("div");
  el.classList.add("pit");
  el.dataset.player = player;
  el.dataset.idx    = idx;

  const label = document.createElement("span");
  label.classList.add("pit-label");
  label.textContent = idx + 1;

  const count = document.createElement("span");
  count.classList.add("pit-count");

  const seeds = document.createElement("div");
  seeds.classList.add("seeds-visual");

  el.append(label, count, seeds);
  el.addEventListener("click", () => onPitClick(player, idx));
  return el;
}

// ── UI ───────────────────────────────────────────────
function updateUI() {
  document.getElementById("score-val-nord").textContent = state.store[PLAYER.NORD];
  document.getElementById("score-val-sud").textContent  = state.store[PLAYER.SUD];

  let nordLabel = vsAI ? "IA" : "NORD";
  let sudLabel  = "SUD";
  if (online.active) {
    nordLabel = online.myRole === PLAYER.NORD ? online.myName  : online.oppName;
    sudLabel  = online.myRole === PLAYER.SUD  ? online.myName  : online.oppName;
  }

  document.getElementById("name-nord").textContent     = nordLabel;
  document.getElementById("name-sud").textContent      = sudLabel;
  document.getElementById("end-name-nord").textContent = nordLabel;
  document.getElementById("end-name-sud").textContent  = sudLabel;

  const turnPlayer = state.turn === PLAYER.SUD ? sudLabel : nordLabel;
  document.getElementById("turn-indicator").textContent =
    state.over ? "Partie terminée" : `Tour de ${turnPlayer}`;

  document.getElementById("score-north").classList.toggle("active-turn", state.turn === PLAYER.NORD);
  document.getElementById("score-south").classList.toggle("active-turn", state.turn === PLAYER.SUD);

  for (let p = 0; p < 2; p++) {
    for (let i = 0; i < PITS; i++) refreshPit(p, i);
  }
}

function refreshPit(p, i) {
  const pit = getPitEl(p, i);
  if (!pit) return;
  const n = state.board[p][i];

  pit.querySelector(".pit-count").textContent = n;
  pit.classList.toggle("empty", n === 0);

  const sv = pit.querySelector(".seeds-visual");
  sv.innerHTML = "";
  const show = Math.min(n, 12);
  for (let k = 0; k < show; k++) {
    const dot = document.createElement("div");
    dot.classList.add("seed-dot");
    sv.appendChild(dot);
  }

  pit.classList.remove("clickable", "not-clickable");

  const myTurn = online.active ? isMyTurn() : (p === state.turn);
  if (!state.over && myTurn && p === state.turn && !animLock && n > 0 && isLegalMove(p, i, state)) {
    pit.classList.add("clickable");
  } else {
    pit.classList.add("not-clickable");
  }
}

function getPitEl(player, idx) {
  return document.querySelector(`.pit[data-player="${player}"][data-idx="${idx}"]`);
}

// ── Ordre de distribution ────────────────────────────
function buildOrder(player, startIdx) {
  const opp = 1 - player;
  const seq = [];
  for (let i = startIdx - 1; i >= 0; i--)    seq.push({ p: player, i });
  for (let i = 0; i < PITS; i++)              seq.push({ p: opp, i });
  for (let i = PITS - 1; i > startIdx; i--)  seq.push({ p: player, i });
  return seq;
}

// ── Légalité ─────────────────────────────────────────
function isLegalMove(player, idx, st) {
  if (st.board[player][idx] === 0) return false;
  const opp      = 1 - player;
  const oppEmpty = st.board[opp].every(v => v === 0);

  if (oppEmpty) {
    if (canAnySend7(player, st)) {
      return countSentToOpp(player, idx, st) >= 7;
    }
    const maxSent = maxSendable(player, st);
    return countSentToOpp(player, idx, st) === maxSent;
  }

  if (idx === PITS - 1) {
    const sent = countSentToOpp(player, idx, st);
    if (sent === 1 || sent === 2) return false;
  }
  return true;
}

function countSentToOpp(player, idx, st) {
  const opp   = 1 - player;
  const seeds = st.board[player][idx];
  const order = buildOrder(player, idx);
  const tmp   = st.board.map(r => [...r]);
  tmp[player][idx] = 0;
  for (let s = 0; s < seeds; s++) {
    const pos = order[s % order.length];
    tmp[pos.p][pos.i]++;
  }
  const orig = st.board[opp].reduce((a, b) => a + b, 0);
  const nw   = tmp[opp].reduce((a, b) => a + b, 0);
  return nw - orig;
}

function canAnySend7(player, st) {
  for (let i = 0; i < PITS; i++) {
    if (st.board[player][i] > 0 && countSentToOpp(player, i, st) >= 7) return true;
  }
  return false;
}

function maxSendable(player, st) {
  let max = 0;
  for (let i = 0; i < PITS; i++) {
    if (st.board[player][i] > 0) max = Math.max(max, countSentToOpp(player, i, st));
  }
  return max;
}

// ── Clic ─────────────────────────────────────────────
function onPitClick(player, idx) {
  if (animLock || state.over) return;
  if (player !== state.turn) return;
  if (online.active && player !== online.myRole) return;
  if (vsAI && player === PLAYER.NORD) return;
  if (state.board[player][idx] === 0) return;
  if (!isLegalMove(player, idx, state)) {
    setMessage("Ce coup n'est pas autorisé.", "warning"); return;
  }
  playMove(player, idx);
}

// ── Exécution coup ───────────────────────────────────
async function playMove(player, idx) {
  animLock = true;
  updateUI();

  const opp   = 1 - player;
  const seeds = state.board[player][idx];
  state.board[player][idx] = 0;
  const order = buildOrder(player, idx);

  setMessage(`Distribution de ${seeds} graine${seeds > 1 ? "s" : ""}…`);

  let lastPos = null;
  for (let s = 0; s < seeds; s++) {
    let pos = order[s % order.length];
    if (seeds > 13 && pos.p === player && pos.i === idx) {
      s++;
      pos = order[s % order.length];
    }
    state.board[pos.p][pos.i]++;
    lastPos = pos;
    const el = getPitEl(pos.p, pos.i);
    if (el) {
      el.querySelector(".pit-count").textContent = state.board[pos.p][pos.i];
      el.classList.add("just-seeded");
      setTimeout(() => el.classList.remove("just-seeded"), 260);
    }
    await sleep(60);
  }

  // Captures
  let captured = 0;
  if (lastPos && lastPos.p === opp) captured = doCaptures(player, lastPos, opp);

  if (captured > 0) {
    setMessage(`✓ ${captured} graine${captured > 1 ? "s" : ""} récoltée${captured > 1 ? "s" : ""} !`, "info");
  } else {
    setMessage("");
  }

  const ended = checkEnd();

  if (!ended) {
    state.turn = opp;

    if (online.active) {
      setMessage("Envoi du coup…");
      await pushMoveOnline();
      setMessage(`En attente du coup de ${online.oppName}…`);
      animLock = false;
      updateUI();
      return;
    }

    updateUI();

    if (vsAI && state.turn === PLAYER.NORD) {
      animLock = false;
      setTimeout(aiPlay, 600);
      return;
    }
  } else if (online.active) {
    await pushMoveOnline();
  }

  animLock = false;
  updateUI();
}

// ── Captures ─────────────────────────────────────────
function doCaptures(player, lastPos, opp) {
  let total    = 0;
  let captures = [];
  let cur      = { ...lastPos };

  while (cur.p === opp) {
    const n = state.board[cur.p][cur.i];
    if (n >= 2 && n <= 4 && cur.i !== 0) {
      captures.push({ ...cur, n });
      total += n;
      if (cur.i === 0) break;
      cur = { p: opp, i: cur.i - 1 };
    } else break;
  }

  if (captures.length === 0) return 0;
  const oppTotal = state.board[opp].reduce((a, b) => a + b, 0);
  if (oppTotal - total === 0) return 0;

  for (const cap of captures) {
    state.board[cap.p][cap.i] = 0;
    state.store[player] += cap.n;
    const el = getPitEl(cap.p, cap.i);
    if (el) {
      el.classList.add("captured");
      setTimeout(() => el.classList.remove("captured"), 600);
    }
  }
  return total;
}

// ── Fin de partie ─────────────────────────────────────
function checkEnd() {
  for (let p = 0; p < 2; p++) {
    if (state.store[p] >= WIN_THRESH) { endGame(p); return true; }
  }

  const total = state.board[0].concat(state.board[1]).reduce((a, b) => a + b, 0);
  if (total < END_THRESH) {
    for (let p = 0; p < 2; p++) {
      state.store[p] += state.board[p].reduce((a, b) => a + b, 0);
      state.board[p].fill(0);
    }
    endGame(state.store[0] > state.store[1] ? 0 : state.store[1] > state.store[0] ? 1 : null);
    return true;
  }

  const opp  = 1 - state.turn;
  if (state.board[opp].every(v => v === 0)) {
    const canReach = state.board[state.turn].some((n, i) =>
      n > 0 && countSentToOpp(state.turn, i, state) > 0
    );
    if (!canReach) {
      for (let p = 0; p < 2; p++) {
        state.store[p] += state.board[p].reduce((a, b) => a + b, 0);
        state.board[p].fill(0);
      }
      endGame(state.store[0] > state.store[1] ? 0 : state.store[1] > state.store[0] ? 1 : null);
      return true;
    }
  }
  return false;
}

function endGame(winner) {
  state.over   = true;
  state.winner = winner;
  stopPolling();
  updateUI();

  document.getElementById("end-score-nord").textContent = state.store[PLAYER.NORD];
  document.getElementById("end-score-sud").textContent  = state.store[PLAYER.SUD];

  let nordLabel = vsAI ? "IA" : "NORD";
  let sudLabel  = "SUD";
  if (online.active) {
    nordLabel = online.myRole === PLAYER.NORD ? online.myName : online.oppName;
    sudLabel  = online.myRole === PLAYER.SUD  ? online.myName : online.oppName;
  }

  if (winner === null) {
    document.getElementById("end-icon").textContent  = "🤝";
    document.getElementById("end-title").textContent = "Égalité !";
    document.getElementById("end-desc").textContent  = "Aucun joueur n'a atteint 40 graines.";
  } else {
    const wLabel = winner === PLAYER.NORD ? nordLabel : sudLabel;
    document.getElementById("end-icon").textContent  =
      online.active && winner === online.myRole ? "🏆" : (online.active ? "😔" : "🏆");
    document.getElementById("end-title").textContent = `${wLabel} gagne !`;
    document.getElementById("end-desc").textContent  =
      `${wLabel} a récolté ${state.store[winner]} graines.`;
  }

  setTimeout(showOverlay, 900);
}

function showOverlay() { document.getElementById("overlay-end").classList.remove("hidden"); }
function hideOverlay()  { document.getElementById("overlay-end").classList.add("hidden"); }

// ── IA ────────────────────────────────────────────────
function aiPlay() {
  if (state.over || state.turn !== PLAYER.NORD) return;
  const best = aiFindBest(PLAYER.NORD);
  if (best === -1) { checkEnd(); animLock = false; updateUI(); return; }
  animLock = false;
  playMove(PLAYER.NORD, best);
}

function getLegalMoves(player) {
  return Array.from({ length: PITS }, (_, i) => i)
    .filter(i => state.board[player][i] > 0 && isLegalMove(player, i, state));
}

function aiFindBest(player) {
  const moves = getLegalMoves(player);
  if (moves.length === 0) return -1;
  let best = moves[0], bestScore = -Infinity;
  for (const idx of moves) {
    const score = evalMove(player, idx);
    if (score > bestScore) { bestScore = score; best = idx; }
  }
  return best;
}

function evalMove(player, idx) {
  const opp   = 1 - player;
  const board = state.board.map(r => [...r]);
  const seeds = board[player][idx];
  board[player][idx] = 0;
  const order = buildOrder(player, idx);
  let lastPos = null;
  for (let s = 0; s < seeds; s++) {
    const pos = order[s % order.length];
    board[pos.p][pos.i]++;
    lastPos = pos;
  }
  let captured = 0;
  if (lastPos && lastPos.p === opp) {
    let cur = { ...lastPos };
    while (cur.p === opp) {
      const n = board[cur.p][cur.i];
      if (n >= 2 && n <= 4 && cur.i !== 0) {
        captured += n;
        if (cur.i === 0) break;
        cur = { p: opp, i: cur.i - 1 };
      } else break;
    }
  }
  return captured * 4 + board[player].reduce((a, b) => a + b, 0) * 0.1
       - board[opp].reduce((a, b) => a + b, 0) * 0.05;
}

// ── Helpers lobby ────────────────────────────────────
function showLobbyStatus(panel, msg, type) {
  const el = document.getElementById(`${panel}-status`);
  el.textContent = msg;
  el.className   = `lobby-status ${type}`;
}
function hideLobbyStatus(panel) {
  const el = document.getElementById(`${panel}-status`);
  el.className = "lobby-status hidden";
}

// ── Utilitaires ──────────────────────────────────────
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
function setMessage(msg, cls = "") {
  const el = document.getElementById("game-message");
  el.textContent = msg;
  el.className   = "game-message" + (cls ? ` ${cls}` : "");
}

// ── Démarrage ─────────────────────────────────────────
showScreen("screen-title");
