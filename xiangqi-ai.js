// Browser integration for the local engine. Each search has its own worker.
const engineLevels = {
  amateur1: { maxDepth: 2, timeMs: 180, randomChance: 0.65 },
  amateur3: { maxDepth: 3, timeMs: 400, randomChance: 0.2 },
  amateur5: { maxDepth: 4, timeMs: 750 },
  amateur7: { maxDepth: 6, timeMs: 1200 },
  amateur9: { maxDepth: 8, timeMs: 2000 },
  master: { maxDepth: 10, timeMs: 3500 },
  grandmaster: { maxDepth: 14, timeMs: 5500 }
};

let cancelEngineSearch = null;
let cancelHintSearch = null;

function readEngineBoard() {
  return XiangqiEngine.encodeBoard(Array.from(grid.querySelectorAll(".piece"), function (piece) {
    return { x: Number(piece.dataset.x), y: Number(piece.dataset.y), type: piece.textContent, color: colorOf(piece) };
  }));
}

function engineBookPreference(board, side, color) {
  const config = difficultyLevels[difficultyKey] || difficultyLevels.amateur9;
  if (!config.useBook || color !== "black" || !moveHistory.length) return null;
  const prefix = moveHistory.map(function (record) { return record.notation; }).join("|");
  const choices = openingBook[prefix];
  if (!choices) return null;
  for (const code of XiangqiEngine.legalMoves(board, side)) {
    const from = code >> 7, to = code & 127;
    const piece = findPieceAt(from % 9, Math.floor(from / 9));
    if (piece && choices.indexOf(getMoveNotation(piece, to % 9, Math.floor(to / 9))) !== -1) return { from: from, to: to };
  }
  return null;
}

function startEngineSearch(color, callback, forHint) {
  const side = color === "red" ? 1 : -1;
  const board = readEngineBoard();
  const level = engineLevels[difficultyKey] || engineLevels.amateur9;
  const options = {
    maxDepth: level.maxDepth,
    timeMs: forHint ? Math.min(level.timeMs, 1500) : level.timeMs,
    historyKeys: moveHistory.map(function (record) { return record.positionKey; }).filter(Boolean),
    preferred: forHint ? null : engineBookPreference(board, side, color)
  };
  let worker = null, workerUrl = null, timer = null, cancelled = false;
  function dispose() {
    if (worker) { worker.terminate(); worker = null; }
    if (workerUrl) { URL.revokeObjectURL(workerUrl); workerUrl = null; }
    if (timer !== null) { clearTimeout(timer); timer = null; }
  }
  function complete(result) {
    dispose();
    if (cancelled) return;
    let move = null;
    if (result && result.move && XiangqiEngine.positionKey(readEngineBoard(), side) === XiangqiEngine.positionKey(board, side)) {
      const from = result.move.from, to = result.move.to;
      const piece = findPieceAt(from % 9, Math.floor(from / 9));
      const x = to % 9, y = Math.floor(to / 9);
      if (piece && colorOf(piece) === color && isMoveLegal(piece, x, y)) move = { piece: piece, toX: x, toY: y };
    }
    callback(move, result);
  }
  function fallback() {
    dispose();
    if (cancelled) return;
    timer = setTimeout(function () {
      try { complete(XiangqiEngine.search(board, side, options)); }
      catch (error) {
        console.error("象棋搜索失败", error);
        const code = XiangqiEngine.legalMoves(board, side)[0];
        complete(code == null ? null : { move: { from: code >> 7, to: code & 127 } });
      }
    }, 0);
  }
  // Low levels may deliberately choose a legal move at random. Hints always search.
  if (!forHint && level.randomChance && Math.random() < level.randomChance) {
    timer = setTimeout(function () {
      const moves = XiangqiEngine.legalMoves(board, side);
      const code = moves[Math.floor(Math.random() * moves.length)];
      complete(moves.length ? { move: { from: code >> 7, to: code & 127 }, depth: 0 } : null);
    }, 0);
  } else {
    try {
      const source = "const engine = (" + createXiangqiEngine.toString() + ")();" +
        "self.onmessage = function(e) { try { self.postMessage({ result: engine.search(e.data.board, e.data.side, e.data.options) }); }" +
        "catch (error) { self.postMessage({ error: String(error) }); } };";
      workerUrl = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
      worker = new Worker(workerUrl);
      worker.onmessage = function (event) {
        if (event.data.error) { fallback(); return; }
        complete(event.data.result);
      };
      worker.onerror = function () { fallback(); };
      worker.postMessage({ board: board, side: side, options: options });
    } catch (error) { fallback(); }
  }
  return function () { cancelled = true; dispose(); };
}

function stopHintSearch() {
  const wasActive = cancelHintSearch !== null || hintTimer !== null;
  if (cancelHintSearch) { cancelHintSearch(); cancelHintSearch = null; }
  if (hintTimer !== null) { clearTimeout(hintTimer); hintTimer = null; }
  grid.querySelectorAll(".hint-target").forEach(function (element) { element.remove(); });
  if (wasActive && !gameOver && !aiThinking) updateTurnText();
}

function cancelAIMove() {
  if (aiTimer !== null) { clearTimeout(aiTimer); aiTimer = null; }
  if (captureTimer !== null) {
    clearTimeout(captureTimer); captureTimer = null; capturePaused = false;
    grid.querySelectorAll(".capture-mover, .capture-target").forEach(function (piece) {
      piece.classList.remove("capture-mover", "capture-target");
    });
  }
  if (cancelEngineSearch) { cancelEngineSearch(); cancelEngineSearch = null; }
  stopHintSearch();
  aiThinking = false;
  clearSelection();
}

function scheduleAIMove() {
  if (gameMode !== "ai" || gameOver || turn === humanColor) return;
  const aiColor = turn;
  const sideName = aiColor === "red" ? "红方" : "黑方";
  cancelAIMove();
  aiThinking = true;
  document.getElementById("turn").textContent = sideName + "（电脑）思考中...";
  cancelEngineSearch = startEngineSearch(aiColor, function (move, result) {
    cancelEngineSearch = null;
    if (gameOver || gameMode !== "ai" || turn !== aiColor) return;
    if (result && typeof result.depth === "number") {
      updateDifficultyHint();
      const hint = document.getElementById("rankHint");
      if (hint && result.depth > 0) hint.textContent += " 上一步完成搜索 " + result.depth + " 层。";
    }
    if (!move) {
      aiThinking = false;
      finishGame((humanColor === "red" ? "红方胜" : "黑方胜") + "（困毙）");
      return;
    }
    clearSelection();
    selected = move.piece;
    move.piece.classList.add("selected", "ai-selected");
    showMoveDots(move.piece, "ai");
    document.getElementById("turn").textContent = sideName + "（电脑）准备落子...";
    aiTimer = setTimeout(function () {
      aiTimer = null;
      aiThinking = false;
      if (gameOver || gameMode !== "ai" || turn !== aiColor) return;
      tryMove(move.piece, move.toX, move.toY, true);
    }, 350);
  }, false);
}
