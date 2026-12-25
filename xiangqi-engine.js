// Local Xiangqi engine. The same factory runs in a worker and in Node tests.
function createXiangqiEngine() {
  const KING = 1, ADVISOR = 2, ELEPHANT = 3, HORSE = 4, ROOK = 5, CANNON = 6, PAWN = 7;
  const types = { "帅": KING, "将": KING, "仕": ADVISOR, "士": ADVISOR,
    "相": ELEPHANT, "象": ELEPHANT, "马": HORSE, "车": ROOK, "炮": CANNON, "兵": PAWN, "卒": PAWN };
  const values = [0, 0, 210, 210, 420, 900, 460, 100];
  const directions = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const horses = [[2, 1, 1, 0], [2, -1, 1, 0], [-2, 1, -1, 0], [-2, -1, -1, 0],
    [1, 2, 0, 1], [-1, 2, 0, 1], [1, -2, 0, -1], [-1, -2, 0, -1]];
  const inside = (x, y) => x >= 0 && x < 9 && y >= 0 && y < 10;
  const palace = (x, y, side) => x >= 3 && x <= 5 && (side === 1 ? y >= 7 && y <= 9 : y >= 0 && y <= 2);
  const square = (x, y) => y * 9 + x;
  const moveCode = (from, to) => (from << 7) | to;

  function encodeBoard(pieces) {
    const board = Array(90).fill(0);
    for (const p of pieces) {
      if (inside(p.x, p.y) && types[p.type]) board[square(p.x, p.y)] = types[p.type] * (p.color === "red" ? 1 : -1);
    }
    return board;
  }

  // Deterministic 64-bit Zobrist keys, represented by two 32-bit words.
  let seed = 0x6d2b79f5;
  function randomWord() {
    seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
    return seed >>> 0;
  }
  const hashA = Array.from({ length: 90 }, () => Array.from({ length: 15 }, randomWord));
  const hashB = Array.from({ length: 90 }, () => Array.from({ length: 15 }, randomWord));
  const sideA = randomWord(), sideB = randomWord();
  function hashBoard(board, side) {
    let a = side === -1 ? sideA : 0, b = side === -1 ? sideB : 0;
    for (let i = 0; i < 90; i++) {
      if (board[i]) { a ^= hashA[i][board[i] + 7]; b ^= hashB[i][board[i] + 7]; }
    }
    return [a >>> 0, b >>> 0];
  }
  function keyOf(a, b) { return (a >>> 0).toString(16) + ":" + (b >>> 0).toString(16); }
  function positionKey(board, side) { const h = hashBoard(board, side); return keyOf(h[0], h[1]); }
  function childHash(board, from, to, a, b) {
    const p = board[from], captured = board[to];
    return [a ^ hashA[from][p + 7] ^ hashA[to][p + 7] ^ (captured ? hashA[to][captured + 7] : 0) ^ sideA,
      b ^ hashB[from][p + 7] ^ hashB[to][p + 7] ^ (captured ? hashB[to][captured + 7] : 0) ^ sideB];
  }

  function inCheck(board, side) {
    let king = -1;
    const first = side === 1 ? 7 : 0;
    for (let y = first; y < first + 3 && king < 0; y++) {
      for (let x = 3; x <= 5; x++) if (board[square(x, y)] === side * KING) { king = square(x, y); break; }
    }
    if (king < 0) return true;
    const gx = king % 9, gy = Math.floor(king / 9), enemy = -side;
    for (const [dx, dy] of directions) {
      let x = gx + dx, y = gy + dy, screens = 0;
      while (inside(x, y)) {
        const p = board[square(x, y)];
        if (p) {
          if (screens === 0 && (p === enemy * ROOK || (dx === 0 && p === enemy * KING))) return true;
          if (screens === 1) { if (p === enemy * CANNON) return true; break; }
          screens++;
        }
        x += dx; y += dy;
      }
    }
    for (const [dx, dy, lx, ly] of horses) {
      const x = gx - dx, y = gy - dy;
      if (inside(x, y) && board[square(x, y)] === enemy * HORSE && !board[square(x + lx, y + ly)]) return true;
    }
    const py = gy - (enemy === 1 ? -1 : 1);
    if (inside(gx, py) && board[square(gx, py)] === enemy * PAWN) return true;
    if ((enemy === 1 ? gy <= 4 : gy >= 5) &&
        ((gx > 0 && board[king - 1] === enemy * PAWN) || (gx < 8 && board[king + 1] === enemy * PAWN))) return true;
    return false;
  }

  function make(board, from, to) {
    const captured = board[to]; board[to] = board[from]; board[from] = 0; return captured;
  }
  function unmake(board, from, to, captured) { board[from] = board[to]; board[to] = captured; }

  function legalMoves(board, side, capturesOnly = false, firstOnly = false) {
    const moves = [];
    function add(from, x, y) {
      if (!inside(x, y)) return;
      const to = square(x, y), target = board[to];
      if (target * side > 0 || (capturesOnly && !target)) return;
      const captured = make(board, from, to);
      const legal = !inCheck(board, side);
      unmake(board, from, to, captured);
      if (legal) moves.push(moveCode(from, to));
    }
    for (let from = 0; from < 90; from++) {
      const p = board[from];
      if (p * side <= 0) continue;
      const type = Math.abs(p), x = from % 9, y = Math.floor(from / 9);
      if (type === ROOK || type === CANNON) {
        for (const [dx, dy] of directions) {
          let tx = x + dx, ty = y + dy, screen = false;
          while (inside(tx, ty)) {
            const target = board[square(tx, ty)];
            if (!target) { if (!screen && !capturesOnly) add(from, tx, ty); }
            else if (type === CANNON && !screen) screen = true;
            else { if (target * side < 0) add(from, tx, ty); break; }
            tx += dx; ty += dy;
          }
        }
      } else if (type === HORSE) {
        for (const [dx, dy, lx, ly] of horses) {
          if (inside(x + dx, y + dy) && !board[square(x + lx, y + ly)]) add(from, x + dx, y + dy);
        }
      } else if (type === ELEPHANT) {
        for (const dx of [-2, 2]) for (const dy of [-2, 2]) {
          const tx = x + dx, ty = y + dy;
          if (inside(tx, ty) && (side === 1 ? ty >= 5 : ty <= 4) && !board[square(x + dx / 2, y + dy / 2)]) add(from, tx, ty);
        }
      } else if (type === ADVISOR) {
        for (const dx of [-1, 1]) for (const dy of [-1, 1]) if (palace(x + dx, y + dy, side)) add(from, x + dx, y + dy);
      } else if (type === KING) {
        for (const [dx, dy] of directions) if (palace(x + dx, y + dy, side)) add(from, x + dx, y + dy);
        // Flying general capture, if the file is open.
        for (const dy of [-1, 1]) {
          let ty = y + dy;
          while (inside(x, ty) && !board[square(x, ty)]) ty += dy;
          if (inside(x, ty) && board[square(x, ty)] === -side * KING) add(from, x, ty);
        }
      } else if (type === PAWN) {
        add(from, x, y - side);
        if (side === 1 ? y <= 4 : y >= 5) { add(from, x - 1, y); add(from, x + 1, y); }
      }
      if (firstOnly && moves.length) return moves;
    }
    return moves;
  }

  function evaluate(board, side) {
    let score = 0;
    for (let i = 0; i < 90; i++) {
      const p = board[i];
      if (!p) continue;
      const sign = p > 0 ? 1 : -1, type = Math.abs(p), x = i % 9, y = Math.floor(i / 9);
      const progress = sign === 1 ? 9 - y : y, center = 4 - Math.abs(4 - x);
      let v = values[type];
      if (type === PAWN) v += progress >= 5 ? 45 + center * 9 + (progress - 5) * 9 : progress * 3;
      if (type === HORSE) v += center * 7 + Math.min(progress, 6) * 5 - (progress === 0 ? 20 : 0);
      if (type === ROOK) v += center * 3 + Math.min(progress, 7) * 3;
      if (type === CANNON) v += center * 5 + (progress >= 2 && progress <= 6 ? 12 : 0);
      if (type === HORSE) {
        for (const [dx, dy, lx, ly] of horses) {
          if (inside(x + dx, y + dy) && !board[square(x + lx, y + ly)] && board[square(x + dx, y + dy)] * sign <= 0) v += 3;
        }
      }
      if (type === ROOK || type === CANNON) {
        for (const [dx, dy] of directions) {
          let tx = x + dx, ty = y + dy;
          while (inside(tx, ty) && !board[square(tx, ty)]) { v += type === ROOK ? 2 : 1; tx += dx; ty += dy; }
        }
      }
      if (type === ADVISOR || type === ELEPHANT) v += progress === 0 ? 0 : 5;
      if (type === KING) v -= Math.abs(x - 4) * 8 + progress * 10;
      score += sign * v;
    }
    return score * side;
  }

  function search(input, side, options = {}) {
    const board = input.slice();
    const maxDepth = Math.max(1, Math.min(20, options.maxDepth || 8));
    const deadline = Date.now() + Math.max(50, options.timeMs || 1800);
    const MATE = 1000000, INF = 2000000, MAX_PLY = 64;
    const size = 1 << 17, mask = size - 1;
    const tagsA = new Uint32Array(size), tagsB = new Uint32Array(size);
    const depths = new Int16Array(size), flags = new Uint8Array(size), scores = new Int32Array(size), ttMoves = new Int32Array(size);
    const killers = Array.from({ length: MAX_PLY }, () => [-1, -1]);
    const history = new Int32Array(90 * 90);
    const prior = new Set(options.historyKeys || []), pathA = [], pathB = [];
    let nodes = 0, stopped = false, completedDepth = 0;
    function tick() {
      nodes++;
      if ((nodes & 127) === 0 && Date.now() >= deadline) stopped = true;
      return stopped;
    }
    function repeated(a, b, ply) {
      for (let j = 0; j < ply; j++) if (pathA[j] === (a >>> 0) && pathB[j] === (b >>> 0)) return true;
      return prior.size > 0 && prior.has(keyOf(a, b));
    }
    function order(moves, ttMove, ply) {
      const ranked = moves.map(m => {
        const from = m >> 7, to = m & 127, victim = Math.abs(board[to]);
        let value = 0;
        if (m === ttMove) value = 2000000;
        else if (victim) value = 1000000 + values[victim] * 16 - values[Math.abs(board[from])];
        else if (killers[ply] && m === killers[ply][0]) value = 900000;
        else if (killers[ply] && m === killers[ply][1]) value = 800000;
        else value = history[from * 90 + to];
        return [m, value];
      });
      ranked.sort((a, b) => b[1] - a[1]);
      return ranked.map(pair => pair[0]);
    }
    function quiet(side, alpha, beta, ply, qply, a, b) {
      if (tick()) return 0;
      if (repeated(a, b, ply)) return 0;
      pathA[ply] = a >>> 0; pathB[ply] = b >>> 0;
      const check = inCheck(board, side);
      if (ply >= MAX_PLY - 1) return evaluate(board, side);
      // In Xiangqi, having no legal move loses even without check.
      if (!check && !legalMoves(board, side, false, true).length) return -MATE + ply;
      let best = check ? -INF : evaluate(board, side);
      if (!check) {
        if (best >= beta) return best;
        if (best > alpha) alpha = best;
        if (qply >= 8) return best;
      } else if (qply >= 12) return evaluate(board, side);
      const moves = order(legalMoves(board, side, !check), -1, ply);
      if (check && !moves.length) return -MATE + ply;
      for (const m of moves) {
        const from = m >> 7, to = m & 127;
        if (Math.abs(board[to]) === KING) return MATE - ply;
        const h = childHash(board, from, to, a, b), captured = make(board, from, to);
        const score = -quiet(-side, -beta, -alpha, ply + 1, qply + 1, h[0], h[1]);
        unmake(board, from, to, captured);
        if (stopped) return 0;
        if (score > best) best = score;
        if (score > alpha) alpha = score;
        if (alpha >= beta) break;
      }
      return best;
    }
    function negamax(side, depth, alpha, beta, ply, a, b) {
      if (depth <= 0) return quiet(side, alpha, beta, ply, 0, a, b);
      if (tick()) return 0;
      if (repeated(a, b, ply)) return 0;
      if (ply >= MAX_PLY - 1) return evaluate(board, side);
      pathA[ply] = a >>> 0; pathB[ply] = b >>> 0;
      const idx = a & mask, hit = depths[idx] > 0 && tagsA[idx] === (a >>> 0) && tagsB[idx] === (b >>> 0);
      const originalAlpha = alpha;
      // Mate scores depend on ply, so they are never reused from the table.
      if (hit && depths[idx] >= depth && Math.abs(scores[idx]) < MATE - MAX_PLY) {
        if (flags[idx] === 1 || (flags[idx] === 2 && scores[idx] >= beta) || (flags[idx] === 3 && scores[idx] <= alpha)) return scores[idx];
      }
      const check = inCheck(board, side);
      const moves = order(legalMoves(board, side), hit ? ttMoves[idx] : -1, ply);
      if (!moves.length) return -MATE + ply;
      let best = -INF, bestMove = -1;
      for (let i = 0; i < moves.length; i++) {
        const m = moves[i], from = m >> 7, to = m & 127;
        if (Math.abs(board[to]) === KING) return MATE - ply;
        const isCapture = Boolean(board[to]), h = childHash(board, from, to, a, b), captured = make(board, from, to);
        let score;
        if (i === 0) score = -negamax(-side, depth - 1, -beta, -alpha, ply + 1, h[0], h[1]);
        else {
          const reduce = depth >= 3 && i >= 4 && !isCapture && !check && !inCheck(board, -side);
          score = -negamax(-side, depth - 1 - (reduce ? 1 : 0), -alpha - 1, -alpha, ply + 1, h[0], h[1]);
          if (!stopped && reduce && score > alpha) score = -negamax(-side, depth - 1, -alpha - 1, -alpha, ply + 1, h[0], h[1]);
          if (!stopped && score > alpha && score < beta) score = -negamax(-side, depth - 1, -beta, -alpha, ply + 1, h[0], h[1]);
        }
        unmake(board, from, to, captured);
        if (stopped) return 0;
        if (score > best) { best = score; bestMove = m; }
        if (score > alpha) alpha = score;
        if (alpha >= beta) {
          if (!isCapture) {
            if (killers[ply][0] !== m) { killers[ply][1] = killers[ply][0]; killers[ply][0] = m; }
            const hi = from * 90 + to; history[hi] = Math.min(700000, history[hi] + depth * depth);
          }
          break;
        }
      }
      tagsA[idx] = a >>> 0; tagsB[idx] = b >>> 0; depths[idx] = depth;
      scores[idx] = best; ttMoves[idx] = bestMove;
      flags[idx] = best <= originalAlpha ? 3 : best >= beta ? 2 : 1;
      return best;
    }
    const rootHash = hashBoard(board, side), rootMoves = legalMoves(board, side);
    if (!rootMoves.length) return { move: null, depth: 0, nodes: 0, score: -MATE };
    let bestMove = rootMoves[0], bestScore = -INF;
    const preferred = options.preferred == null ? -1 : moveCode(options.preferred.from, options.preferred.to);
    for (let depth = 1; depth <= maxDepth && !stopped; depth++) {
      pathA[0] = rootHash[0]; pathB[0] = rootHash[1];
      const moves = order(rootMoves.slice(), completedDepth ? bestMove : preferred, 0);
      let iterationMove = moves[0], iterationScore = -INF, alpha = -INF;
      for (const m of moves) {
        if (Date.now() >= deadline) { stopped = true; break; }
        const from = m >> 7, to = m & 127;
        let score;
        if (Math.abs(board[to]) === KING) score = MATE - 1;
        else {
          const h = childHash(board, from, to, rootHash[0], rootHash[1]), captured = make(board, from, to);
          score = -negamax(-side, depth - 1, -INF, -alpha, 1, h[0], h[1]);
          unmake(board, from, to, captured);
        }
        if (stopped) break;
        if (score > iterationScore) { iterationScore = score; iterationMove = m; }
        if (score > alpha) alpha = score;
      }
      if (!stopped) { bestMove = iterationMove; bestScore = iterationScore; completedDepth = depth; }
      if (bestScore >= MATE - MAX_PLY) break;
    }
    return { move: { from: bestMove >> 7, to: bestMove & 127 }, depth: completedDepth, nodes, score: bestScore };
  }
  return { encodeBoard, positionKey, search, legalMoves, inCheck };
}

const XiangqiEngine = createXiangqiEngine();
if (typeof module !== "undefined" && module.exports) module.exports = XiangqiEngine;
