/* =========================================================================
 * Interface du jeu d'échecs : rendu de l'échiquier, interactions
 * (clic, glisser-déposer, clavier), historique et mode « contre l'IA ».
 * ========================================================================= */
(function () {
  "use strict";

  const Engine = window.ChessEngine;
  const PIECE_NAMES = { p: "pion", n: "cavalier", b: "fou", r: "tour", q: "dame", k: "roi" };
  const VALUES = { P: 100, N: 320, B: 330, R: 500, Q: 900 };

  /* Pièces vectorielles (dessin original) : rendu identique sur tous les systèmes. */
  const PIECE_SVG = {
    p: `<g>
        <circle cx="32" cy="17" r="9"/>
        <path d="M25 26h14l5 16H20z"/>
        <rect x="18" y="41" width="28" height="5" rx="2.5"/>
        <rect x="12" y="47" width="40" height="8" rx="4"/>
      </g>`,
    r: `<g>
        <path d="M13 11h9v7h6v-7h8v7h6v-7h9v15H13z"/>
        <path d="M16 26h32v15H16z"/>
        <rect x="13" y="40" width="38" height="6" rx="3"/>
        <rect x="10" y="47" width="44" height="8" rx="4"/>
      </g>`,
    b: `<g>
        <path fill-rule="evenodd" d="M32 6c10 11 13 19 9 25-1.5 2.2-4.5 3.5-9 3.5s-7.5-1.3-9-3.5C19 25 22 17 32 6zM32 15l-4.5 11h9z"/>
        <rect x="21" y="33" width="22" height="5" rx="2.5"/>
        <path d="M23 38h18l6 11H17z"/>
        <rect x="15" y="48" width="34" height="7" rx="3.5"/>
      </g>`,
    n: `<g>
        <path fill-rule="evenodd" d="M20 47c1-9 5-15 10-20 4-4 8-8 8-13 0-2-1-3-2-3 7 1 12 6 13 12 1 7-3 12-7 15-3 2-4 5-4 9zM38 16a2 2 0 1 0 4 0a2 2 0 1 0-4 0z"/>
        <path d="M28 28c-3 3-5 6-6 10" fill="none" stroke="currentColor" stroke-opacity=".45" stroke-width="1.6" stroke-linecap="round"/>
        <rect x="14" y="46" width="36" height="6" rx="3"/>
        <rect x="10" y="52" width="44" height="7" rx="3.5"/>
      </g>`,
    q: `<g>
        <circle cx="12" cy="18" r="3.2"/>
        <circle cx="23" cy="10" r="3.2"/>
        <circle cx="32" cy="6" r="3.6"/>
        <circle cx="41" cy="10" r="3.2"/>
        <circle cx="52" cy="18" r="3.2"/>
        <path d="M12 18L18 28L23 10L27 20L32 6L37 20L41 10L46 28L52 18L46 40H18z"/>
        <rect x="16" y="40" width="32" height="6" rx="3"/>
        <rect x="11" y="47" width="42" height="8" rx="4"/>
      </g>`,
    k: `<g>
        <rect x="30" y="3" width="4" height="12" rx="1"/>
        <rect x="26" y="7" width="12" height="4" rx="1"/>
        <path d="M14 40l4-14 8 7 6-13 6 13 8-7 4 14z"/>
        <rect x="17" y="39" width="30" height="6" rx="3"/>
        <rect x="12" y="46" width="40" height="9" rx="4.5"/>
      </g>`,
  };


  const el = {
    board: document.getElementById("board"),
    status: document.getElementById("status"),
    undo: document.getElementById("undo"),
    redo: document.getElementById("redo"),
    flip: document.getElementById("flip"),
    newGame: document.getElementById("new-game"),
    sound: document.getElementById("sound"),
    playerColor: document.getElementById("player-color"),
    aiLevel: document.getElementById("ai-level"),
    playerColorField: document.getElementById("player-color-field"),
    aiLevelField: document.getElementById("ai-level-field"),
    capturesWhite: document.getElementById("captures-white"),
    capturesBlack: document.getElementById("captures-black"),
    moveList: document.getElementById("move-list"),
    moveListEmpty: document.getElementById("move-list-empty"),
    promotion: document.getElementById("promotion"),
    promotionChoices: document.getElementById("promotion-choices"),
    modeButtons: Array.from(document.querySelectorAll("[data-mode]")),
  };

  const state = {
    position: Engine.start(),
    history: [],
    redo: [],
    selected: null,
    orientation: "w",
    mode: "pvp",
    playerColor: "w",
    aiLevel: 2,
    sound: true,
    lastMove: null,
    gameOver: null,
    pendingPromotion: null,
    thinking: false,
    aiToken: 0,
    cursor: 4,
    cursorActive: false,
    positionKeys: [],
  };

  /* --------------------------------------------------------- utilitaires */

  function pieceGlyph(piece) {
    return PIECE_SVG[piece.toLowerCase()];
  }

  /** Crée l'élément SVG d'une pièce. */
  function createPiece(piece, color) {
    const span = document.createElement("span");
    span.className = `piece piece--${color}`;
    span.innerHTML = `<svg class="piece__svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false">${pieceGlyph(piece)}</svg>`;
    return span;
  }

  function isOwnPiece(index) {
    const piece = state.position.board[index];
    if (!piece) return false;
    return Engine.isWhite(piece) === (state.position.turn === Engine.WHITE);
  }

  function aiColor() {
    return state.playerColor === "w" ? Engine.BLACK : Engine.WHITE;
  }

  function canInteract() {
    if (state.gameOver || state.thinking) return false;
    if (state.mode === "pve" && state.position.turn !== state.playerColor) return false;
    return true;
  }

  function describeSquare(index) {
    const piece = state.position.board[index];
    const name = Engine.squareName(index);
    if (!piece) return `${name}, vide`;
    const color = Engine.isWhite(piece) ? "blanc" : "noir";
    return `${name}, ${PIECE_NAMES[piece.toLowerCase()]} ${color}`;
  }

  /* ----------------------------------------------------------- nouveau jeu */

  function newGame(options = {}) {
    cancelAI();
    state.position = Engine.start();
    state.history = [];
    state.redo = [];
    state.selected = null;
    state.lastMove = null;
    state.gameOver = null;
    state.pendingPromotion = null;
    state.positionKeys = [Engine.positionKey(state.position)];
    if (options.orientation) state.orientation = options.orientation;
    state.cursor = state.orientation === "w" ? 4 : 60;
    el.promotion.hidden = true;
    render();
    maybeTriggerAI();
  }

  /* ------------------------------------------------------------- jouement */

  function attemptMove(from, to) {
    const moves = Engine.legalMoves(state.position).filter((m) => m.from === from && m.to === to);
    if (!moves.length) return false;

    if (moves.length > 1) {
      state.pendingPromotion = { from, to };
      showPromotion(moves);
      return true;
    }

    playMove(moves[0]);
    return true;
  }

  function playMove(move) {
    const position = state.position;
    const before = Engine.clone(position);
    const san = Engine.toSan(position, move);
    const captured = Engine.capturedPiece(position, move);

    state.history.push({ move, san, captured, before });
    state.redo.length = 0;
    state.position = Engine.applyMove(position, move);
    state.positionKeys.push(Engine.positionKey(state.position));
    state.lastMove = { from: move.from, to: move.to };
    state.selected = null;
    state.pendingPromotion = null;
    state.gameOver = detectGameOver();

    if (state.gameOver && state.gameOver.result === "checkmate") playSound("mate");
    else if (captured) playSound("capture");
    else if (Engine.isInCheck(state.position.board, state.position.turn)) playSound("check");
    else playSound("move");

    render();
    if (!state.gameOver) maybeTriggerAI();
  }

  function undo() {
    if (!state.history.length) return;
    cancelAI();

    const steps = state.mode === "pve" && state.history.length >= 2 ? 2 : 1;

    for (let i = 0; i < steps && state.history.length; i++) {
      const entry = state.history.pop();
      state.redo.push(entry);
      state.position = entry.before;
      state.positionKeys.pop();
    }

    const last = state.history[state.history.length - 1];
    state.lastMove = last ? { from: last.move.from, to: last.move.to } : null;
    state.selected = null;
    state.pendingPromotion = null;
    el.promotion.hidden = true;
    state.gameOver = null;
    render();
    maybeTriggerAI();
  }

  function redo() {
    if (!state.redo.length) return;
    cancelAI();

    const entry = state.redo.pop();
    state.history.push(entry);
    state.position = Engine.applyMove(state.position, entry.move);
    state.positionKeys.push(Engine.positionKey(state.position));
    state.lastMove = { from: entry.move.from, to: entry.move.to };
    state.selected = null;
    state.gameOver = detectGameOver();
    render();
    if (!state.gameOver) maybeTriggerAI();
  }

  function detectGameOver() {
    const position = state.position;
    const moves = Engine.legalMoves(position);

    if (!moves.length) {
      if (Engine.isInCheck(position.board, position.turn)) {
        return { result: "checkmate", winner: position.turn === Engine.WHITE ? "Noirs" : "Blancs" };
      }
      return { result: "stalemate" };
    }
    if (Engine.isInsufficientMaterial(position)) return { result: "material" };
    if (position.halfmove >= 100) return { result: "fifty" };

    const key = Engine.positionKey(position);
    if (state.positionKeys.filter((k) => k === key).length >= 3) return { result: "repetition" };

    return null;
  }

  function gameOverText() {
    switch (state.gameOver.result) {
      case "checkmate":
        return `Échec et mat — les ${state.gameOver.winner.toLowerCase()} gagnent !`;
      case "stalemate":
        return "Pat — la partie est nulle.";
      case "material":
        return "Nul — matériel insuffisant.";
      case "fifty":
        return "Nul — règle des cinquante coups.";
      case "repetition":
        return "Nul — triple répétition de la position.";
      default:
        return "Partie terminée.";
    }
  }

  /* ------------------------------------------------------------ promotion */

  function showPromotion(moves) {
    el.promotionChoices.innerHTML = "";
    const white = state.position.turn === Engine.WHITE;

    for (const move of moves) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `promotion__choice promotion__choice--${white ? "white" : "black"}`;
      button.innerHTML = `<svg class="piece__svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false">${pieceGlyph(move.promotion)}</svg>`;
      button.setAttribute("aria-label", `Promouvoir en ${PIECE_NAMES[move.promotion]}`);
      button.addEventListener("click", () => {
        if (!state.pendingPromotion) return;
        el.promotion.hidden = true;
        state.pendingPromotion = null;
        playMove(move);
      });
      el.promotionChoices.appendChild(button);
    }

    el.promotion.hidden = false;
    const first = el.promotionChoices.querySelector("button");
    if (first) first.focus();
  }

  /* ------------------------------------------------------------------ IA */

  function maybeTriggerAI() {
    if (state.mode !== "pve" || state.gameOver || state.thinking) return;
    if (state.position.turn !== aiColor()) return;

    state.thinking = true;
    const token = ++state.aiToken;
    render();

    const settings =
      state.aiLevel === 1 ? { depth: 1, time: 250 } : state.aiLevel === 2 ? { depth: 2, time: 900 } : { depth: 3, time: 1600 };

    // Laisse le navigateur afficher « L'IA réfléchit… » avant le calcul (bloquant).
    requestAnimationFrame(() => {
      setTimeout(() => {
        if (token !== state.aiToken || state.mode !== "pve" || state.gameOver) return;
        let move = null;
        try {
          move = Engine.findBestMove(state.position, { ...settings, history: state.positionKeys });
        } catch (error) {
          console.error("Erreur de l'IA :", error);
        }
        if (token !== state.aiToken) return;
        state.thinking = false;
        if (move) playMove(move);
        else render();
      }, 60);
    });
  }

  /** Interrompt une réflexion en cours (annulation, nouvelle partie, changement de mode…). */
  function cancelAI() {
    state.aiToken += 1;
    state.thinking = false;
  }

  /* ---------------------------------------------------------------- rendu */

  function render() {
    renderBoard();
    renderStatus();
    renderCaptures();
    renderMoveList();
    renderButtons();
  }

  function renderBoard() {
    const position = state.position;
    const board = el.board;
    board.innerHTML = "";

    const legal = Engine.legalMoves(position);
    const targets = new Map();
    if (state.selected !== null) {
      for (const move of legal) {
        if (move.from === state.selected) targets.set(move.to, move.capture || move.enPassant ? "capture" : "target");
      }
    }

    const checkedKing = findCheckedKing();

    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 8; col++) {
        const file = state.orientation === "w" ? col : 7 - col;
        const rank = state.orientation === "w" ? 7 - row : row;
        const index = rank * 8 + file;

        const square = document.createElement("button");
        square.type = "button";
        square.className = `square ${(file + rank) % 2 === 1 ? "square--light" : "square--dark"}`;
        square.dataset.index = String(index);
        square.setAttribute("role", "gridcell");
        square.setAttribute("aria-label", describeSquare(index));

        if (state.lastMove && (state.lastMove.from === index || state.lastMove.to === index)) {
          square.classList.add("square--last");
        }
        if (state.selected === index) square.classList.add("square--selected");
        if (checkedKing === index) square.classList.add("square--check");
        if (state.cursorActive && state.cursor === index) square.classList.add("square--cursor");

        const target = targets.get(index);
        if (target) square.classList.add(`square--${target}`);

        const piece = position.board[index];
        if (piece) {
          const span = createPiece(piece, Engine.isWhite(piece) ? "white" : "black");
          span.draggable = canInteract() && isOwnPiece(index);
          span.dataset.glyph = piece;
          square.appendChild(span);
        }

        if (rank === (state.orientation === "w" ? 0 : 7)) {
          const coord = document.createElement("span");
          coord.className = "coord coord--file";
          coord.textContent = "abcdefgh"[file];
          square.appendChild(coord);
        }
        if (file === (state.orientation === "w" ? 0 : 7)) {
          const coord = document.createElement("span");
          coord.className = "coord coord--rank";
          coord.textContent = String(rank + 1);
          square.appendChild(coord);
        }

        board.appendChild(square);
      }
    }

    if (state.cursorActive) {
      const cursorSquare = board.querySelector(`[data-index="${state.cursor}"]`);
      if (cursorSquare) cursorSquare.focus({ preventScroll: true });
    }
  }

  function findCheckedKing() {
    const position = state.position;
    if (!Engine.isInCheck(position.board, position.turn)) return -1;
    for (let i = 0; i < 64; i++) {
      const piece = position.board[i];
      if (piece && piece.toUpperCase() === "K" && Engine.isWhite(piece) === (position.turn === Engine.WHITE)) return i;
    }
    return -1;
  }

  function renderStatus() {
    const status = el.status;
    status.classList.remove("is-check", "is-over");

    if (state.gameOver) {
      status.classList.add("is-over");
      status.textContent = gameOverText();
      return;
    }

    const turn = state.position.turn;
    const name = turn === Engine.WHITE ? "blancs" : "noirs";
    let text;
    if (state.thinking) {
      text = "L'IA réfléchit…";
    } else if (state.mode === "pve" && turn === state.playerColor) {
      text = `À vous de jouer — au tour des ${name}`;
    } else if (state.mode === "pve") {
      text = `L'IA joue — au tour des ${name}`;
    } else {
      text = `Au tour des ${name}`;
    }

    if (Engine.isInCheck(state.position.board, turn)) {
      text += " — Échec !";
      status.classList.add("is-check");
    }

    status.textContent = text;
  }

  function renderCaptures() {
    const byWhite = [];
    const byBlack = [];

    for (const entry of state.history) {
      if (!entry.captured) continue;
      if (Engine.isWhite(entry.move.piece)) byWhite.push(entry.captured);
      else byBlack.push(entry.captured);
    }

    const order = ["Q", "R", "B", "N", "P"];
    const sort = (pieces) => pieces.sort((a, b) => order.indexOf(b.toUpperCase()) - order.indexOf(a.toUpperCase()));

    el.capturesWhite.innerHTML = "";
    el.capturesBlack.innerHTML = "";

    fillCaptures(el.capturesWhite, sort(byWhite), "white");
    fillCaptures(el.capturesBlack, sort(byBlack), "black");

    const whitePoints = byWhite.reduce((sum, p) => sum + (VALUES[p.toUpperCase()] || 0), 0);
    const blackPoints = byBlack.reduce((sum, p) => sum + (VALUES[p.toUpperCase()] || 0), 0);
    const diff = whitePoints - blackPoints;

    if (diff > 0) addAdvantage(el.capturesWhite, diff);
    else if (diff < 0) addAdvantage(el.capturesBlack, -diff);
  }

  function fillCaptures(container, pieces, color) {
    if (!pieces.length) {
      container.textContent = "—";
      return;
    }
    for (const piece of pieces) {
      const span = document.createElement("span");
      span.className = `piece piece--${color}`;
      span.innerHTML = `<svg class="piece__svg" viewBox="0 0 64 64" aria-hidden="true" focusable="false">${pieceGlyph(piece)}</svg>`;
      container.appendChild(span);
    }
  }

  function addAdvantage(container, value) {
    const span = document.createElement("span");
    span.className = "captures__advantage";
    span.textContent = `+${Math.round(value / 100)}`;
    container.appendChild(span);
  }

  function renderMoveList() {
    el.moveList.innerHTML = "";
    const entries = state.history;
    el.moveListEmpty.hidden = entries.length > 0;

    for (let i = 0; i < entries.length; i += 2) {
      const row = document.createElement("li");
      row.className = "move-list__row";

      const number = document.createElement("span");
      number.className = "move-list__number";
      number.textContent = `${i / 2 + 1}.`;
      row.appendChild(number);

      const white = document.createElement("span");
      white.className = "move-list__move";
      white.textContent = entries[i].san;
      row.appendChild(white);

      const black = document.createElement("span");
      black.className = "move-list__move" + (entries[i + 1] ? "" : " move-list__move--empty");
      black.textContent = entries[i + 1] ? entries[i + 1].san : "…";
      row.appendChild(black);

      el.moveList.appendChild(row);
    }

    el.moveList.scrollTop = el.moveList.scrollHeight;
  }

  function renderButtons() {
    el.undo.disabled = state.history.length === 0;
    el.redo.disabled = state.redo.length === 0;
    el.playerColorField.classList.toggle("is-hidden", state.mode !== "pve");
    el.aiLevelField.classList.toggle("is-hidden", state.mode !== "pve");

    for (const button of el.modeButtons) {
      const active = button.dataset.mode === state.mode;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", String(active));
    }
  }

  /* --------------------------------------------------------- interactions */

  function handleSquare(index) {
    if (!canInteract()) return;

    const piece = state.position.board[index];

    if (state.selected !== null) {
      if (index === state.selected) {
        state.selected = null;
        render();
        return;
      }
      if (piece && Engine.isWhite(piece) === (state.position.turn === Engine.WHITE)) {
        state.selected = index;
        render();
        return;
      }
      if (attemptMove(state.selected, index)) return;
      state.selected = null;
      render();
      return;
    }

    if (piece && Engine.isWhite(piece) === (state.position.turn === Engine.WHITE)) {
      state.selected = index;
      render();
    }
  }

  el.board.addEventListener("click", (event) => {
    const square = event.target.closest(".square");
    if (!square) return;
    state.cursor = Number(square.dataset.index);
    state.cursorActive = false;
    handleSquare(state.cursor);
  });

  el.board.addEventListener("dragstart", (event) => {
    const piece = event.target.closest(".piece");
    if (!piece) return;
    const square = piece.closest(".square");
    const index = Number(square.dataset.index);
    if (!canInteract() || !isOwnPiece(index)) {
      event.preventDefault();
      return;
    }
    state.selected = index;
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", String(index));

    // On met en évidence sans reconstruire l'échiquier : remplacer l'élément
    // en cours de glissement annule l'opération dans certains navigateurs.
    square.classList.add("square--selected");
    for (const move of Engine.legalMoves(state.position)) {
      if (move.from !== index) continue;
      const target = el.board.querySelector(`[data-index="${move.to}"]`);
      if (target) target.classList.add(move.capture || move.enPassant ? "square--capture" : "square--target");
    }
  });

  el.board.addEventListener("dragover", (event) => {
    if (state.selected === null) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
  });

  el.board.addEventListener("drop", (event) => {
    event.preventDefault();
    const square = event.target.closest(".square");
    const raw = event.dataTransfer.getData("text/plain");
    if (!square || raw === "") return;
    attemptMove(Number(raw), Number(square.dataset.index));
  });

  el.board.addEventListener("dragend", () => {
    state.selected = null;
    renderBoard();
  });

  el.undo.addEventListener("click", undo);
  el.redo.addEventListener("click", redo);
  el.flip.addEventListener("click", () => {
    state.orientation = state.orientation === "w" ? "b" : "w";
    state.cursor = state.orientation === "w" ? 4 : 60;
    render();
  });
  el.newGame.addEventListener("click", () => newGame());

  el.sound.addEventListener("click", () => {
    state.sound = !state.sound;
    el.sound.classList.toggle("is-active", state.sound);
    el.sound.setAttribute("aria-pressed", String(state.sound));
    el.sound.innerHTML = `<span aria-hidden="true">${state.sound ? "🔊" : "🔇"}</span> Son ${state.sound ? "activé" : "coupé"}`;
    if (state.sound) playSound("move");
  });

  for (const button of el.modeButtons) {
    button.addEventListener("click", () => {
      if (state.mode === button.dataset.mode) return;
      state.mode = button.dataset.mode;
      cancelAI();
      state.selected = null;
      state.pendingPromotion = null;
      el.promotion.hidden = true;
      if (state.mode === "pve" && state.orientation !== state.playerColor) {
        state.orientation = state.playerColor;
        state.cursor = state.orientation === "w" ? 4 : 60;
      }
      render();
      maybeTriggerAI();
    });
  }

  el.playerColor.addEventListener("change", () => {
    state.playerColor = el.playerColor.value;
    newGame({ orientation: state.playerColor === "w" ? "w" : "b" });
  });

  el.aiLevel.addEventListener("change", () => {
    state.aiLevel = Number(el.aiLevel.value);
  });

  document.addEventListener("keydown", (event) => {
    if (event.target instanceof HTMLElement && event.target.matches("select, input, textarea")) return;

    // Le dialogue de promotion capte le clavier : Échap l'annule, Entrée/Espace
    // activent le bouton déjà focalisé.
    if (!el.promotion.hidden) {
      if (event.key === "Escape") {
        event.preventDefault();
        state.pendingPromotion = null;
        state.selected = null;
        el.promotion.hidden = true;
        render();
      }
      return;
    }

    if (event.ctrlKey || event.metaKey) {
      const key = event.key.toLowerCase();
      if (key === "z") {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
      } else if (key === "y") {
        event.preventDefault();
        redo();
      }
      return;
    }

    switch (event.key) {
      case "ArrowUp":
      case "ArrowDown":
      case "ArrowLeft":
      case "ArrowRight":
        event.preventDefault();
        moveCursor(event.key);
        break;
      case "Enter":
      case " ":
        event.preventDefault();
        handleSquare(state.cursor);
        break;
      case "Escape":
        state.selected = null;
        state.pendingPromotion = null;
        el.promotion.hidden = true;
        render();
        break;
      default:
        break;
    }
  });

  function moveCursor(key) {
    const vertical = state.orientation === "w" ? 1 : -1;
    const horizontal = state.orientation === "w" ? 1 : -1;
    let file = state.cursor % 8;
    let rank = Math.floor(state.cursor / 8);

    if (key === "ArrowUp") rank += vertical;
    else if (key === "ArrowDown") rank -= vertical;
    else if (key === "ArrowLeft") file -= horizontal;
    else if (key === "ArrowRight") file += horizontal;

    file = Math.max(0, Math.min(7, file));
    rank = Math.max(0, Math.min(7, rank));
    state.cursor = rank * 8 + file;
    state.cursorActive = true;
    renderBoard();
  }

  /* ---------------------------------------------------------------- son */

  let audioContext = null;

  function playSound(kind) {
    if (!state.sound) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!audioContext) audioContext = new Ctx();
      if (audioContext.state === "suspended") audioContext.resume();

      const frequencies = { move: 320, capture: 210, check: 640, mate: 520 };
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();
      const now = audioContext.currentTime;

      oscillator.type = "triangle";
      oscillator.frequency.setValueAtTime(frequencies[kind] || 320, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.12, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.2);

      oscillator.connect(gain).connect(audioContext.destination);
      oscillator.start(now);
      oscillator.stop(now + 0.22);
    } catch (error) {
      /* le son est facultatif */
    }
  }

  /* ------------------------------------------------------------- démarrage */

  state.positionKeys = [Engine.positionKey(state.position)];
  render();

  /* -------------------------------------------------------- service worker */

  if (
    "serviceWorker" in navigator &&
    (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")
  ) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    });
  }
})();
