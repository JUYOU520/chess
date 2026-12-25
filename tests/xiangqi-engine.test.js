const test = require("node:test");
const assert = require("node:assert/strict");
const engine = require("../xiangqi-engine.js");

function initialBoard() {
  const pieces = [];
  const black = ["车", "马", "象", "士", "将", "士", "象", "马", "车"];
  const red = ["车", "马", "相", "仕", "帅", "仕", "相", "马", "车"];
  for (let x = 0; x < 9; x++) {
    pieces.push({ x, y: 0, type: black[x], color: "black" }, { x, y: 9, type: red[x], color: "red" });
  }
  for (const x of [1, 7]) for (const [y, color] of [[2, "black"], [7, "red"]]) pieces.push({ x, y, type: "炮", color });
  for (const x of [0, 2, 4, 6, 8]) {
    pieces.push({ x, y: 3, type: "卒", color: "black" }, { x, y: 6, type: "兵", color: "red" });
  }
  return engine.encodeBoard(pieces);
}
function perft(board, side, depth) {
  if (!depth) return 1;
  let count = 0;
  for (const move of engine.legalMoves(board, side)) {
    const from = move >> 7, to = move & 127, captured = board[to];
    board[to] = board[from]; board[from] = 0;
    count += perft(board, -side, depth - 1);
    board[from] = board[to]; board[to] = captured;
  }
  return count;
}
function boardOf(pieces) {
  return engine.encodeBoard(pieces.map(([x, y, type, color]) => ({ x, y, type, color })));
}
function hasMove(board, side, fx, fy, tx, ty) {
  const code = ((fy * 9 + fx) << 7) | (ty * 9 + tx);
  return engine.legalMoves(board, side).includes(code);
}

test("opening move counts through three plies", () => {
  const board = initialBoard();
  assert.equal(perft(board, 1, 1), 44);
  assert.equal(perft(board, 1, 2), 1920);
  assert.equal(perft(board, 1, 3), 79666);
  assert.deepEqual(board, initialBoard());
});

test("cannon needs exactly one screen and horse legs must be clear", () => {
  const board = boardOf([[4, 9, "帅", "red"], [3, 0, "将", "black"], [0, 5, "炮", "red"],
    [0, 4, "兵", "red"], [0, 2, "车", "black"], [2, 7, "马", "red"], [2, 6, "兵", "red"]]);
  assert.equal(hasMove(board, 1, 0, 5, 0, 2), true);
  assert.equal(hasMove(board, 1, 0, 5, 0, 4), false);
  assert.equal(hasMove(board, 1, 2, 7, 3, 5), false);
  assert.equal(hasMove(board, 1, 2, 7, 4, 8), true);
});

test("a pinned piece cannot expose the generals to each other", () => {
  const board = boardOf([[4, 9, "帅", "red"], [4, 0, "将", "black"], [4, 5, "车", "red"]]);
  assert.equal(hasMove(board, 1, 4, 5, 3, 5), false);
  assert.equal(hasMove(board, 1, 4, 5, 4, 4), true);
});

test("search takes an undefended rook and does not mutate the board", () => {
  const board = boardOf([[4, 9, "帅", "red"], [4, 0, "将", "black"], [4, 5, "兵", "red"],
    [0, 5, "车", "red"], [0, 4, "车", "black"]]);
  const original = board.slice();
  const result = engine.search(board, 1, { maxDepth: 3, timeMs: 1000 });
  assert.deepEqual(result.move, { from: 45, to: 36 });
  assert.deepEqual(board, original);
});

test("search finds a winning move in one, including stalemate", () => {
  const board = boardOf([[4, 9, "帅", "red"], [4, 0, "将", "black"], [4, 5, "兵", "red"],
    [0, 1, "车", "red"], [3, 3, "车", "red"], [5, 3, "车", "red"], [2, 2, "马", "red"]]);
  const result = engine.search(board, 1, { maxDepth: 2, timeMs: 1000 });
  const { from, to } = result.move;
  board[to] = board[from]; board[from] = 0;
  assert.ok(result.score >= 999000);
  assert.equal(engine.legalMoves(board, -1).length, 0);
});

test("position keys include the side to move", () => {
  const board = initialBoard();
  assert.notEqual(engine.positionKey(board, 1), engine.positionKey(board, -1));
  assert.equal(engine.positionKey(board, 1), engine.positionKey(board.slice(), 1));
});
