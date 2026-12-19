/* =========================================================================
 * Moteur d'échecs — règles complètes (roque, prise en passant, promotion),
 * notation algébrique, détection de fin de partie et IA minimax.
 * Aucune dépendance : fonctionne dans un navigateur (window) ou sous Node.
 * ========================================================================= */
(function (global) {
  "use strict";

  const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
  const FILES = "abcdefgh";
  const WHITE = "w";
  const BLACK = "b";
  const MATE = 100000;

  const KNIGHT_DELTAS = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];
  const KING_DELTAS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  const BISHOP_DIRS = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
  const ROOK_DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const QUEEN_DIRS = ROOK_DIRS.concat(BISHOP_DIRS);

  /* ---------------------------------------------------------------- outils */

  function isWhite(piece) {
    return typeof piece === "string" && piece === piece.toUpperCase();
  }

  function opposite(color) {
    return color === WHITE ? BLACK : WHITE;
  }

  /** index 0 = a1, 7 = h1, 56 = a8, 63 = h8 */
  function squareName(index) {
    return FILES[index % 8] + (Math.floor(index / 8) + 1);
  }

  function parseSquare(name) {
    const file = FILES.indexOf(name[0]);
    const rank = Number(name[1]) - 1;
    if (file < 0 || rank < 0 || rank > 7) return -1;
    return rank * 8 + file;
  }

  function cloneState(state) {
    return {
      board: state.board.slice(),
      turn: state.turn,
      castling: { K: state.castling.K, Q: state.castling.Q, k: state.castling.k, q: state.castling.q },
      ep: state.ep,
      halfmove: state.halfmove,
      fullmove: state.fullmove,
    };
  }

  function parseFen(fen) {
    const parts = String(fen || START_FEN).trim().split(/\s+/);
    const placement = parts[0];
    const board = new Array(64).fill(null);
    const rows = placement.split("/");

    for (let r = 0; r < 8; r++) {
      let file = 0;
      const row = rows[r] || "";
      for (const ch of row) {
        if (ch >= "1" && ch <= "8") {
          file += Number(ch);
        } else {
          board[(7 - r) * 8 + file] = ch;
          file++;
        }
      }
    }

    const castling = { K: false, Q: false, k: false, q: false };
    const rights = parts[2] && parts[2] !== "-" ? parts[2] : "";
    for (const ch of rights) {
      if (ch in castling) castling[ch] = true;
    }

    const ep = parts[3] && parts[3] !== "-" ? parseSquare(parts[3]) : -1;

    return {
      board,
      turn: parts[1] === "b" ? BLACK : WHITE,
      castling,
      ep,
      halfmove: Number(parts[4] || 0),
      fullmove: Number(parts[5] || 1),
    };
  }

  function toFen(state) {
    let placement = "";
    for (let rank = 7; rank >= 0; rank--) {
      let empty = 0;
      for (let file = 0; file < 8; file++) {
        const piece = state.board[rank * 8 + file];
        if (!piece) {
          empty++;
          continue;
        }
        if (empty) {
          placement += empty;
          empty = 0;
        }
        placement += piece;
      }
      if (empty) placement += empty;
      if (rank > 0) placement += "/";
    }

    let rights = "";
    if (state.castling.K) rights += "K";
    if (state.castling.Q) rights += "Q";
    if (state.castling.k) rights += "k";
    if (state.castling.q) rights += "q";
    if (!rights) rights = "-";

    const ep = state.ep >= 0 ? squareName(state.ep) : "-";
    return `${placement} ${state.turn} ${rights} ${ep} ${state.halfmove} ${state.fullmove}`;
  }

  /** Clé d'une position (sans compteur de coups) pour détecter les répétitions. */
  function positionKey(state) {
    return toFen(state).split(" ").slice(0, 4).join(" ");
  }

  /* ----------------------------------------------------------- attaques */

  /** La case `square` est-elle attaquée par un camp ? */
  function isSquareAttacked(board, square, byWhite) {
    const rank = Math.floor(square / 8);
    const file = square % 8;

    // Pions : un pion blanc en (rank-1) attaque vers le haut.
    const pawnRank = byWhite ? rank - 1 : rank + 1;
    if (pawnRank >= 0 && pawnRank <= 7) {
      for (const df of [-1, 1]) {
        const pf = file + df;
        if (pf < 0 || pf > 7) continue;
        const piece = board[pawnRank * 8 + pf];
        if (piece && piece.toUpperCase() === "P" && isWhite(piece) === byWhite) return true;
      }
    }

    // Cavaliers
    for (const [df, dr] of KNIGHT_DELTAS) {
      const nf = file + df;
      const nr = rank + dr;
      if (nf < 0 || nf > 7 || nr < 0 || nr > 7) continue;
      const piece = board[nr * 8 + nf];
      if (piece && piece.toUpperCase() === "N" && isWhite(piece) === byWhite) return true;
    }

    // Roi
    for (const [df, dr] of KING_DELTAS) {
      const nf = file + df;
      const nr = rank + dr;
      if (nf < 0 || nf > 7 || nr < 0 || nr > 7) continue;
      const piece = board[nr * 8 + nf];
      if (piece && piece.toUpperCase() === "K" && isWhite(piece) === byWhite) return true;
    }

    // Pièces glissantes (fou, tour, dame)
    const sliders = byWhite
      ? [
          { type: "B", dirs: BISHOP_DIRS },
          { type: "R", dirs: ROOK_DIRS },
          { type: "Q", dirs: QUEEN_DIRS },
        ]
      : [
          { type: "B", dirs: BISHOP_DIRS },
          { type: "R", dirs: ROOK_DIRS },
          { type: "Q", dirs: QUEEN_DIRS },
        ];

    for (const slider of sliders) {
      for (const [df, dr] of slider.dirs) {
        let nf = file + df;
        let nr = rank + dr;
        while (nf >= 0 && nf <= 7 && nr >= 0 && nr <= 7) {
          const piece = board[nr * 8 + nf];
          if (piece) {
            if (piece.toUpperCase() === slider.type && isWhite(piece) === byWhite) return true;
            break;
          }
          nf += df;
          nr += dr;
        }
      }
    }

    return false;
  }

  function findKing(board, color) {
    const target = color === WHITE ? "K" : "k";
    for (let i = 0; i < 64; i++) {
      if (board[i] === target) return i;
    }
    return -1;
  }

  function isInCheck(board, color) {
    const king = findKing(board, color);
    if (king < 0) return false;
    return isSquareAttacked(board, king, color === BLACK);
  }

  /* ------------------------------------------------- génération des coups */

  function pushPawnMove(moves, from, to, white, lastRank, capture) {
    if (Math.floor(to / 8) === lastRank) {
      for (const promotion of ["q", "r", "b", "n"]) {
        moves.push({ from, to, piece: white ? "P" : "p", capture: !!capture, promotion });
      }
    } else {
      moves.push({ from, to, piece: white ? "P" : "p", capture: !!capture });
    }
  }

  /** Coups pseudo-légaux (le roi peut être en prise : filtrés ensuite). */
  function generateMoves(state, color) {
    const moves = [];
    const board = state.board;
    const white = color === WHITE;

    for (let from = 0; from < 64; from++) {
      const piece = board[from];
      if (!piece) continue;
      if (isWhite(piece) !== white) continue;

      const type = piece.toUpperCase();
      const file = from % 8;
      const rank = Math.floor(from / 8);

      if (type === "P") {
        const dir = white ? 1 : -1;
        const startRank = white ? 1 : 6;
        const lastRank = white ? 7 : 0;
        const one = from + dir * 8;

        if (one >= 0 && one < 64 && !board[one]) {
          pushPawnMove(moves, from, one, white, lastRank, false);
          const two = from + dir * 16;
          if (rank === startRank && two >= 0 && two < 64 && !board[two]) {
            pushPawnMove(moves, from, two, white, lastRank, false);
          }
        }

        for (const df of [-1, 1]) {
          const nf = file + df;
          if (nf < 0 || nf > 7) continue;
          const target = (rank + dir) * 8 + nf;
          if (target < 0 || target >= 64) continue;
          const victim = board[target];
          if (victim) {
            if (isWhite(victim) !== white && victim.toUpperCase() !== "K") {
              pushPawnMove(moves, from, target, white, lastRank, true);
            }
          } else if (state.ep === target) {
            moves.push({ from, to: target, piece, capture: true, enPassant: true });
          }
        }
        continue;
      }

      if (type === "N" || type === "K") {
        const deltas = type === "N" ? KNIGHT_DELTAS : KING_DELTAS;
        for (const [df, dr] of deltas) {
          const nf = file + df;
          const nr = rank + dr;
          if (nf < 0 || nf > 7 || nr < 0 || nr > 7) continue;
          const to = nr * 8 + nf;
          const victim = board[to];
          if (!victim) {
            moves.push({ from, to, piece });
          } else if (isWhite(victim) !== white && victim.toUpperCase() !== "K") {
            moves.push({ from, to, piece, capture: true });
          }
        }

        if (type === "K") {
          const home = white ? 0 : 7;
          const kingSquare = home * 8 + 4;
          if (from === kingSquare) {
            if (white ? state.castling.K : state.castling.k) {
              if (!board[home * 8 + 5] && !board[home * 8 + 6] && board[home * 8 + 7]) {
                moves.push({ from, to: home * 8 + 6, piece, castle: "K" });
              }
            }
            if (white ? state.castling.Q : state.castling.q) {
              if (!board[home * 8 + 1] && !board[home * 8 + 2] && !board[home * 8 + 3] && board[home * 8]) {
                moves.push({ from, to: home * 8 + 2, piece, castle: "Q" });
              }
            }
          }
        }
        continue;
      }

      const dirs = type === "B" ? BISHOP_DIRS : type === "R" ? ROOK_DIRS : QUEEN_DIRS;
      for (const [df, dr] of dirs) {
        let nf = file + df;
        let nr = rank + dr;
        while (nf >= 0 && nf <= 7 && nr >= 0 && nr <= 7) {
          const to = nr * 8 + nf;
          const victim = board[to];
          if (!victim) {
            moves.push({ from, to, piece });
          } else {
            if (isWhite(victim) !== white && victim.toUpperCase() !== "K") {
              moves.push({ from, to, piece, capture: true });
            }
            break;
          }
          nf += df;
          nr += dr;
        }
      }
    }

    return moves;
  }

  /* ------------------------------------------------------ jouer / déjouer */

  /** Applique un coup en place et renvoie les données d'annulation. */
  function makeMove(state, move) {
    const board = state.board;
    const piece = board[move.from];
    const white = isWhite(piece);

    const undo = {
      move,
      castling: { ...state.castling },
      ep: state.ep,
      halfmove: state.halfmove,
      fullmove: state.fullmove,
      turn: state.turn,
      captured: board[move.to],
      epCapturedPiece: null,
      epCapturedIndex: -1,
      rookFrom: -1,
      rookTo: -1,
    };

    board[move.from] = null;

    if (move.enPassant) {
      const victimIndex = move.to - (white ? 8 : -8);
      undo.epCapturedIndex = victimIndex;
      undo.epCapturedPiece = board[victimIndex];
      board[victimIndex] = null;
    }

    if (move.castle === "K") {
      undo.rookFrom = move.from + 3;
      undo.rookTo = move.from + 1;
      board[undo.rookTo] = board[undo.rookFrom];
      board[undo.rookFrom] = null;
    } else if (move.castle === "Q") {
      undo.rookFrom = move.from - 4;
      undo.rookTo = move.from - 1;
      board[undo.rookTo] = board[undo.rookFrom];
      board[undo.rookFrom] = null;
    }

    board[move.to] = move.promotion ? (white ? move.promotion.toUpperCase() : move.promotion.toLowerCase()) : piece;

    const type = piece.toUpperCase();
    state.ep = type === "P" && Math.abs(move.to - move.from) === 16 ? (move.from + move.to) / 2 : -1;

    if (type === "K") {
      if (white) {
        state.castling.K = false;
        state.castling.Q = false;
      } else {
        state.castling.k = false;
        state.castling.q = false;
      }
    }

    const home = white ? 0 : 7;
    if (type === "R") {
      if (move.from === home * 8 + 7) {
        if (white) state.castling.K = false;
        else state.castling.k = false;
      }
      if (move.from === home * 8) {
        if (white) state.castling.Q = false;
        else state.castling.q = false;
      }
    }

    if (move.capture) {
      if (move.to === 63) state.castling.k = false;
      if (move.to === 56) state.castling.q = false;
      if (move.to === 7) state.castling.K = false;
      if (move.to === 0) state.castling.Q = false;
    }

    state.halfmove = type === "P" || move.capture ? 0 : state.halfmove + 1;
    if (!white) state.fullmove += 1;
    state.turn = white ? BLACK : WHITE;

    return undo;
  }

  /** Annule le dernier coup effectué par makeMove. */
  function unmakeMove(state, undo) {
    const board = state.board;
    const move = undo.move;
    const placed = board[move.to];
    const white = undo.turn === WHITE;

    board[move.from] = move.promotion ? (white ? "P" : "p") : placed;
    board[move.to] = undo.captured;

    if (undo.epCapturedIndex >= 0) board[undo.epCapturedIndex] = undo.epCapturedPiece;
    if (undo.rookFrom >= 0) {
      board[undo.rookFrom] = board[undo.rookTo];
      board[undo.rookTo] = null;
    }

    state.castling = undo.castling;
    state.ep = undo.ep;
    state.halfmove = undo.halfmove;
    state.fullmove = undo.fullmove;
    state.turn = undo.turn;
  }

  /** Le roi peut-il passer le roque (case de départ, de passage, d'arrivée) ? */
  function canCastle(state, move) {
    const white = state.turn === WHITE;
    const home = white ? 0 : 7;
    const kingFrom = home * 8 + 4;
    const board = state.board.slice();
    board[kingFrom] = null; // le roi ne bloque plus les lignes d'attaque

    const transit = move.castle === "K" ? home * 8 + 5 : home * 8 + 3;
    const enemy = white ? BLACK : WHITE;

    if (isSquareAttacked(board, kingFrom, enemy === WHITE)) return false;
    if (isSquareAttacked(board, transit, enemy === WHITE)) return false;
    if (isSquareAttacked(board, move.to, enemy === WHITE)) return false;
    return true;
  }

  function isLegal(state, move) {
    if (move.castle && !canCastle(state, move)) return false;
    const undo = makeMove(state, move);
    const legal = !isInCheck(state.board, undo.turn);
    unmakeMove(state, undo);
    return legal;
  }

  /** Tous les coups légaux du camp `color` (par défaut : le trait). */
  function legalMoves(state, color = state.turn) {
    const work = cloneState(state);
    const pseudo = generateMoves(work, color);
    const result = [];
    for (const move of pseudo) {
      if (isLegal(work, move)) result.push(move);
    }
    return result;
  }

  /** Version rapide utilisée par la recherche : ne clone pas l'état. */
  function legalMovesFast(state) {
    const pseudo = generateMoves(state, state.turn);
    const result = [];
    for (const move of pseudo) {
      if (isLegal(state, move)) result.push(move);
    }
    return result;
  }

  /** Applique un coup et renvoie un nouvel état. */
  function applyMove(state, move) {
    const next = cloneState(state);
    makeMove(next, move);
    return next;
  }

  /** Pièce capturée par un coup (null si aucune). */
  function capturedPiece(state, move) {
    if (move.enPassant) return state.turn === WHITE ? "p" : "P";
    return state.board[move.to] || null;
  }

  /* ------------------------------------------------------- notation SAN */

  function toSan(state, move, legalList) {
    const piece = state.board[move.from];
    const type = piece.toUpperCase();
    const moves = legalList || legalMoves(state, state.turn);
    let san;

    if (move.castle) {
      san = move.castle === "K" ? "O-O" : "O-O-O";
    } else if (type === "P") {
      const prefix = move.capture ? FILES[move.from % 8] + "x" : "";
      san = prefix + squareName(move.to);
    } else {
      const rivals = moves.filter(
        (m) =>
          m.to === move.to &&
          m.from !== move.from &&
          state.board[m.from] &&
          state.board[m.from].toUpperCase() === type
      );
      let hint = "";
      if (rivals.length) {
        const sameFile = rivals.some((m) => m.from % 8 === move.from % 8);
        const sameRank = rivals.some((m) => Math.floor(m.from / 8) === Math.floor(move.from / 8));
        if (!sameFile) hint = FILES[move.from % 8];
        else if (!sameRank) hint = String(Math.floor(move.from / 8) + 1);
        else hint = squareName(move.from);
      }
      san = type + hint + (move.capture ? "x" : "") + squareName(move.to);
    }

    if (move.promotion) san += "=" + move.promotion.toUpperCase();

    const next = applyMove(state, move);
    if (isInCheck(next.board, next.turn)) {
      san += legalMoves(next, next.turn).length === 0 ? "#" : "+";
    }

    return san;
  }

  /* -------------------------------------------------- fin de partie */

  function isCheckmate(state) {
    return isInCheck(state.board, state.turn) && legalMoves(state, state.turn).length === 0;
  }

  function isStalemate(state) {
    return !isInCheck(state.board, state.turn) && legalMoves(state, state.turn).length === 0;
  }

  function isInsufficientMaterial(state) {
    const pieces = [];
    for (let i = 0; i < 64; i++) {
      if (state.board[i] && state.board[i].toUpperCase() !== "K") pieces.push({ piece: state.board[i], index: i });
    }
    if (pieces.length === 0) return true; // roi contre roi
    if (pieces.length === 1) {
      const type = pieces[0].piece.toUpperCase();
      return type === "B" || type === "N"; // roi + une pièce mineure
    }
    if (pieces.length === 2 && pieces.every((p) => p.piece.toUpperCase() === "B")) {
      // Un fou de chaque côté ? Le nul n'est alors impossible à éviter que si
      // les deux fous évoluent sur la même couleur de cases.
      const whiteBishops = pieces.filter((p) => isWhite(p.piece)).length;
      if (whiteBishops === 1) {
        const shade = (index) => (index + Math.floor(index / 8)) % 2;
        return pieces.every((p) => shade(p.index) === shade(pieces[0].index));
      }
    }
    return false;
  }

  /* ------------------------------------------------------------- IA */

  const VALUES = { P: 100, N: 320, B: 330, R: 500, Q: 900, K: 20000 };

  const PST = {
    P: [
        0,  0,  0,  0,  0,  0,  0,  0,
       50, 50, 50, 50, 50, 50, 50, 50,
       10, 10, 20, 30, 30, 20, 10, 10,
        5,  5, 10, 25, 25, 10,  5,  5,
        0,  0,  0, 20, 20,  0,  0,  0,
        5, -5,-10,  0,  0,-10, -5,  5,
        5, 10, 10,-20,-20, 10, 10,  5,
        0,  0,  0,  0,  0,  0,  0,  0,
    ],
    N: [
      -50,-40,-30,-30,-30,-30,-40,-50,
      -40,-20,  0,  0,  0,  0,-20,-40,
      -30,  0, 10, 15, 15, 10,  0,-30,
      -30,  5, 15, 20, 20, 15,  5,-30,
      -30,  0, 15, 20, 20, 15,  0,-30,
      -30,  5, 10, 15, 15, 10,  5,-30,
      -40,-20,  0,  5,  5,  0,-20,-40,
      -50,-40,-30,-30,-30,-30,-40,-50,
    ],
    B: [
      -20,-10,-10,-10,-10,-10,-10,-20,
      -10,  0,  0,  0,  0,  0,  0,-10,
      -10,  0,  5, 10, 10,  5,  0,-10,
      -10,  5,  5, 10, 10,  5,  5,-10,
      -10,  0, 10, 10, 10, 10,  0,-10,
      -10, 10, 10, 10, 10, 10, 10,-10,
      -10,  5,  0,  0,  0,  0,  5,-10,
      -20,-10,-10,-10,-10,-10,-10,-20,
    ],
    R: [
        0,  0,  0,  0,  0,  0,  0,  0,
        5, 10, 10, 10, 10, 10, 10,  5,
       -5,  0,  0,  0,  0,  0,  0, -5,
       -5,  0,  0,  0,  0,  0,  0, -5,
       -5,  0,  0,  0,  0,  0,  0, -5,
       -5,  0,  0,  0,  0,  0,  0, -5,
       -5,  0,  0,  0,  0,  0,  0, -5,
        0,  0,  0,  5,  5,  0,  0,  0,
    ],
    Q: [
      -20,-10,-10, -5, -5,-10,-10,-20,
      -10,  0,  0,  0,  0,  0,  0,-10,
      -10,  0,  5,  5,  5,  5,  0,-10,
       -5,  0,  5,  5,  5,  5,  0, -5,
        0,  0,  5,  5,  5,  5,  0, -5,
      -10,  5,  5,  5,  5,  5,  0,-10,
      -10,  0,  5,  0,  0,  0,  0,-10,
      -20,-10,-10, -5, -5,-10,-10,-20,
    ],
    K: [
      -30,-40,-40,-50,-50,-40,-40,-30,
      -30,-40,-40,-50,-50,-40,-40,-30,
      -30,-40,-40,-50,-50,-40,-40,-30,
      -30,-40,-40,-50,-50,-40,-40,-30,
      -20,-30,-30,-40,-40,-30,-30,-20,
      -10,-20,-20,-20,-20,-20,-20,-10,
       20, 20,  0,  0,  0,  0, 20, 20,
       20, 30, 10,  0,  0, 10, 30, 20,
    ],
  };

  /** Évaluation statique, du point de vue des blancs. */
  function evaluate(state) {
    const board = state.board;
    let score = 0;
    let whiteBishops = 0;
    let blackBishops = 0;

    for (let i = 0; i < 64; i++) {
      const piece = board[i];
      if (!piece) continue;
      const type = piece.toUpperCase();
      const white = isWhite(piece);
      // Les tables sont écrites du point de vue des blancs, rang 8 en premier :
      // il faut donc retourner l'index pour les blancs (et non pour les noirs).
      const index = white ? 63 - i : i;
      const value = VALUES[type] + PST[type][index];
      score += white ? value : -value;
      if (type === "B") {
        if (white) whiteBishops++;
        else blackBishops++;
      }
    }

    if (whiteBishops >= 2) score += 30;
    if (blackBishops >= 2) score -= 30;

    return score;
  }

  /** Mélange en place (Fisher-Yates) pour varier les ex æquo. */
  function shuffle(items) {
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = items[i];
      items[i] = items[j];
      items[j] = tmp;
    }
    return items;
  }

  function orderMoves(state, moves) {
    return moves
      .map((move) => {
        let score = 0;
        const piece = state.board[move.from];
        const type = piece.toUpperCase();
        const white = isWhite(piece);
        if (move.capture) {
          const victim = move.enPassant ? "P" : state.board[move.to].toUpperCase();
          score += 100000 + VALUES[victim] * 10 - VALUES[type];
        }
        if (move.promotion) score += 90000 + (VALUES[move.promotion.toUpperCase()] || 0);
        // Même orientation que dans evaluate() : tables écrites rang 8 en premier.
        const from = white ? 63 - move.from : move.from;
        const to = white ? 63 - move.to : move.to;
        score += PST[type][to] - PST[type][from];
        return { move, score };
      })
      .sort((a, b) => b.score - a.score)
      .map((entry) => entry.move);
  }

  let deadline = Infinity;
  let timedOut = false;

  function checkTime() {
    if (timedOut) return true;
    if (Date.now() > deadline) {
      timedOut = true;
      return true;
    }
    return false;
  }

  /** Quiescence : on examine les captures jusqu'à ce que la position se calme. */
  function quiescence(state, alpha, beta, ply) {
    if (checkTime()) return 0;
    const sign = state.turn === WHITE ? 1 : -1;
    const standPat = evaluate(state) * sign;
    if (standPat >= beta) return beta;
    if (standPat > alpha) alpha = standPat;
    if (ply > 6) return alpha;

    const captures = legalMovesFast(state).filter((move) => move.capture);
    for (const move of orderMoves(state, captures)) {
      const undo = makeMove(state, move);
      const score = -quiescence(state, -beta, -alpha, ply + 1);
      unmakeMove(state, undo);
      if (timedOut) return 0;
      if (score >= beta) return beta;
      if (score > alpha) alpha = score;
    }
    return alpha;
  }

  /** Negamax avec élagage alpha-bêta. */
  function search(state, depth, alpha, beta, ply, seen) {
    if (checkTime()) return 0;

    const moves = legalMovesFast(state);
    if (moves.length === 0) {
      return isInCheck(state.board, state.turn) ? -MATE + ply : 0;
    }
    if (depth <= 0) return quiescence(state, alpha, beta, ply);

    let best = -Infinity;

    for (const move of orderMoves(state, moves)) {
      const undo = makeMove(state, move);

      // Position déjà rencontrée dans la partie ou dans la ligne de recherche :
      // c'est un nul par répétition, qu'il vaut mieux éviter en position gagnante.
      const key = seen ? positionKey(state) : "";
      let score;
      if (seen && seen.has(key)) {
        score = 0;
      } else {
        if (seen) seen.add(key);
        score = -search(state, depth - 1, -beta, -alpha, ply + 1, seen);
        if (seen) seen.delete(key);
      }

      unmakeMove(state, undo);
      if (timedOut) return 0;
      if (score > best) best = score;
      if (best > alpha) alpha = best;
      if (alpha >= beta) break;
    }

    return best === -Infinity ? evaluate(state) * (state.turn === WHITE ? 1 : -1) : best;
  }

  /**
   * Choisit le meilleur coup pour le camp au trait.
   * @param {object} position position courante
   * @param {object} [options] { depth, time, history } profondeur maximale,
   *   budget temps (ms) et clés des positions déjà jouées.
   */
  function findBestMove(position, options = {}) {
    const maxDepth = options.depth || 3;
    const timeLimit = options.time || 1200;
    const state = cloneState(position);

    // Positions déjà jouées : sert à éviter les répétitions stériles.
    const seen = new Set(options.history || []);
    seen.add(positionKey(state));

    deadline = Date.now() + timeLimit;
    timedOut = false;

    let bestMove = null;
    let bestScore = -Infinity;

    for (let depth = 1; depth <= maxDepth; depth++) {
      const moves = legalMovesFast(state);
      if (moves.length === 0) break;

      let iterationMove = null;
      let iterationScore = -Infinity;
      let alpha = -Infinity;

      // Léger brassage pour varier les coups de valeur égale (début de partie).
      const ordered = orderMoves(state, shuffle(moves));

      for (const move of ordered) {
        const undo = makeMove(state, move);
        const key = positionKey(state);
        let score;
        if (seen.has(key)) {
          score = 0;
        } else {
          seen.add(key);
          score = -search(state, depth - 1, -Infinity, -alpha, 1, seen);
          seen.delete(key);
        }
        unmakeMove(state, undo);
        if (timedOut) break;
        // Score exact : pas de bruit aléatoire, sinon un coup à 99999
        // (mat en 1) pourrait être remplacé par un autre coup « borné ».
        if (score > iterationScore) {
          iterationScore = score;
          iterationMove = move;
        }
        if (score > alpha) alpha = score;
      }

      if (timedOut || !iterationMove) break;
      bestMove = iterationMove;
      bestScore = iterationScore;
      if (Math.abs(bestScore) > MATE - 100) break;
      if (Date.now() > deadline) break;
    }

    return bestMove;
  }

  /* ------------------------------------------------------------ API */

  global.ChessEngine = {
    WHITE,
    BLACK,
    START_FEN,
    MATE,
    start: () => parseFen(START_FEN),
    parseFen,
    toFen,
    positionKey,
    clone: cloneState,
    squareName,
    parseSquare,
    isWhite,
    isSquareAttacked,
    isInCheck,
    generateMoves,
    legalMoves,
    applyMove,
    makeMove,
    unmakeMove,
    capturedPiece,
    toSan,
    isCheckmate,
    isStalemate,
    isInsufficientMaterial,
    evaluate,
    findBestMove,
  };
})(typeof window !== "undefined" ? window : globalThis);
