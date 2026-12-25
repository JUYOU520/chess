const grid = document.querySelector(".grid");

let selected = null;
let turn = "red";
let gameOver = false;
let moveHistory = [];
let aiThinking = false;
let capturePaused = false;
let aiTimer = null;
let aiRecentPieces = [];
let gameMode = "ai";
let humanColor = "red";
let difficultyKey = "amateur9";
let timeControlSeconds = 600;
let redTime = 600;
let blackTime = 600;
let clockStarted = false;
let clockRunning = false;
let clockInterval = null;
let lastTick = 0;
let soundScheme = "wood";
let audioContext = null;
let noiseBuffer = null;
let activeEffectKind = "move";
const effectSettings = {
  move: { volume: 0.7, pitch: 1 },
  capture: { volume: 0.75, pitch: 1 },
  select: { volume: 0.6, pitch: 1 },
  check: { volume: 0.7, pitch: 1 },
  end: { volume: 0.7, pitch: 1 }
};
let speechVoice = null;
let announcementTimer = null;
let musicScheme = "off";
let musicPlayer = null;

const musicTracks = {
  "piano-bittersweet": "piano-bittersweet.mp3",
  "piano-sincerely": "piano-sincerely.mp3",
  "piano-snow-queen": "piano-snow-queen.mp3",
  "piano-gymnopedie": "piano-gymnopedie.mp3",
  "piano-almost-new": "piano-almost-new.mp3"
};

function ensureMusicPlayer() {
  if (!musicPlayer) {
    musicPlayer = new Audio();
    musicPlayer.loop = true;
    musicPlayer.volume = 0.22;
    musicPlayer.preservesPitch = true;
    if ("webkitPreservesPitch" in musicPlayer) {
      musicPlayer.webkitPreservesPitch = true;
    }
    musicPlayer.addEventListener("canplay", function () {
      const status = document.getElementById("musicStatus");
      if (status && !musicPlayer.paused) status.textContent = "播放中";
    });
    musicPlayer.addEventListener("error", function () {
      const status = document.getElementById("musicStatus");
      if (status) status.textContent = "曲目加载失败：" + (musicPlayer.error ? musicPlayer.error.code : "");
    });
  }
  return musicPlayer;
}

const learnedBookKey = "chessLearnedBook";

function loadLearnedBook() {
  try {
    const value = JSON.parse(localStorage.getItem(learnedBookKey) || "{}");
    return value && typeof value === "object" ? value : {};
  } catch (error) {
    return {};
  }
}

let learnedBook = loadLearnedBook();

function learnCurrentGame(result) {
  if (gameMode !== "ai" || moveHistory.length < 2) return;

  const aiWinner = result && result.indexOf((humanColor === "red" ? "黑方" : "红方")) === 0;
  const notes = moveHistory.map(function (record) {
    return record.notation || "";
  });

  for (let i = 0; i < notes.length - 1; i++) {
    if (moveHistory[i].mover !== (humanColor === "red" ? "black" : "red")) continue;
    const prefix = notes.slice(0, i).join("|");
    const move = notes[i];
    if (!move) continue;
    if (!learnedBook[prefix]) learnedBook[prefix] = {};
    learnedBook[prefix][move] = (learnedBook[prefix][move] || 0) + (aiWinner ? 2 : -1);
  }

  try {
    localStorage.setItem(learnedBookKey, JSON.stringify(learnedBook));
  } catch (error) {
  }
}

function getLearnedMove(prefix, moves) {
  const options = learnedBook[prefix];
  if (!options) return null;
  let best = null;
  let bestScore = -Infinity;
  for (let i = 0; i < moves.length; i++) {
    const notation = getMoveNotation(moves[i].piece, moves[i].toX, moves[i].toY);
    const score = options[notation];
    if (typeof score === "number" && score > bestScore) {
      bestScore = score;
      best = moves[i];
    }
  }
  return best;
}

function colorOf(piece) {
  return piece.classList.contains("black") ? "black" : "red";
}

function findGeneral(color) {
  const pieces = document.querySelectorAll(".piece");
  const name = color === "red" ? "帅" : "将";
  for (let i = 0; i < pieces.length; i++) {
    if (colorOf(pieces[i]) === color && pieces[i].textContent === name) {
      return pieces[i];
    }
  }
  return null;
}

function isInCheck(color) {
  const general = findGeneral(color);
  if (!general) return false;

  const gx = Number(general.dataset.x);
  const gy = Number(general.dataset.y);
  const enemyColor = color === "red" ? "black" : "red";

  const pieces = document.querySelectorAll(".piece");
  for (let i = 0; i < pieces.length; i++) {
    const piece = pieces[i];
    if (colorOf(piece) !== enemyColor) continue;
    if (canMove(piece, gx, gy, general)) return true;
  }

  const enemyGeneral = findGeneral(enemyColor);
  if (enemyGeneral) {
    const ex = Number(enemyGeneral.dataset.x);
    const ey = Number(enemyGeneral.dataset.y);
    if (ex === gx && countBetween(gx, gy, ex, ey) === 0) return true;
  }

  return false;
}

function updateTurnText() {
  let side;
  if (gameMode === "ai") {
    if (turn === humanColor) {
      side = (turn === "red" ? "红方" : "黑方") + "（你）";
    } else {
      side = (turn === "red" ? "红方" : "黑方") + "（电脑）";
    }
  } else {
    side = turn === "red" ? "红方" : "黑方";
  }
  const text = side + "走棋" + (isInCheck(turn) ? "（将军）" : "");
  document.getElementById("turn").textContent = text;
  updateClockDisplay();
}

function clearSelection() {
  if (selected) {
    selected.classList.remove("selected", "ai-selected");
    selected = null;
  }
  clearMoveDots();
}

function clearMoveDots() {
  const dots = grid.querySelectorAll(".move-dot");
  for (let i = 0; i < dots.length; i++) {
    dots[i].remove();
  }
}

function showMoveDots(piece, routeType) {
  clearMoveDots();
  for (let x = 0; x < 9; x++) {
    for (let y = 0; y < 10; y++) {
      if (!isMoveLegal(piece, x, y)) continue;

      const dot = document.createElement("div");
      dot.className = "move-dot";
      if (routeType === "ai") {
        dot.classList.add("ai-route");
      }
      if (findPieceAt(x, y)) {
        dot.classList.add("capture");
      }
      dot.style.left = (x * 60) + "px";
      dot.style.top = (y * 60) + "px";
      grid.appendChild(dot);
    }
  }
}

function handlePieceClick(piece) {
  if (gameOver || aiThinking || capturePaused) return;

  if (selected === piece) {
    clearSelection();
    return;
  }

  if (selected) {
    if (colorOf(piece) === colorOf(selected)) {
      clearSelection();
      selected = piece;
      piece.classList.add("selected");
      showMoveDots(piece);
      playSound("select");
      return;
    }
    if (
      gameMode === "ai" &&
      turn === humanColor &&
      humanMoveAllowsImmediateCheckmate(selected, Number(piece.dataset.x), Number(piece.dataset.y))
    ) {
      if (!window.confirm("走这一步会被将死，确定吗？")) return;
    }
    tryMove(selected, Number(piece.dataset.x), Number(piece.dataset.y));
    return;
  }

  if (colorOf(piece) !== turn) return;
  if (gameMode === "ai" && turn !== humanColor) return;

  selected = piece;
  piece.classList.add("selected");
  showMoveDots(piece);
  playSound("select");
}

const redBack = ["车", "马", "相", "仕", "帅", "仕", "相", "马", "车"];
const blackBack = ["车", "马", "象", "士", "将", "士", "象", "马", "车"];
const cannonX = [1, 7];
const pawnX = [0, 2, 4, 6, 8];
const chineseNumbers = ["", "一", "二", "三", "四", "五", "六", "七", "八", "九"];

function addPiece(name, x, y, color) {
  const piece = document.createElement("div");
  piece.className = "piece " + color;
  piece.textContent = name;
  piece.style.left = (x * 60) + "px";
  piece.style.top = (y * 60) + "px";
  piece.dataset.x = x;
  piece.dataset.y = y;
  piece.addEventListener("click", function () {
    handlePieceClick(piece);
  });
  grid.appendChild(piece);
}

function createInitialPieces() {
  for (let i = 0; i < redBack.length; i++) {
    addPiece(redBack[i], i, 9, "red");
  }

  for (let i = 0; i < blackBack.length; i++) {
    addPiece(blackBack[i], i, 0, "black");
  }

  for (let i = 0; i < cannonX.length; i++) {
    addPiece("炮", cannonX[i], 7, "red");
    addPiece("炮", cannonX[i], 2, "black");
  }

  for (let i = 0; i < pawnX.length; i++) {
    addPiece("兵", pawnX[i], 6, "red");
    addPiece("卒", pawnX[i], 3, "black");
  }
}

function findPieceAt(x, y) {
  const pieces = document.querySelectorAll(".piece");
  for (let i = 0; i < pieces.length; i++) {
    if (Number(pieces[i].dataset.x) === x && Number(pieces[i].dataset.y) === y) {
      return pieces[i];
    }
  }
  return null;
}

function fileNumberFor(color, x) {
  return color === "red" ? 9 - x : x + 1;
}

function numberTextFor(color, number) {
  return color === "red" ? chineseNumbers[number] : String(number);
}

function getMoveNotation(piece, toX, toY) {
  const fromX = Number(piece.dataset.x);
  const fromY = Number(piece.dataset.y);
  const color = colorOf(piece);
  const name = piece.textContent;

  const sameFilePieces = [];
  const pieces = document.querySelectorAll(".piece");
  for (let i = 0; i < pieces.length; i++) {
    const other = pieces[i];
    if (colorOf(other) !== color) continue;
    if (other.textContent !== name) continue;
    if (Number(other.dataset.x) !== fromX) continue;
    sameFilePieces.push(other);
  }

  sameFilePieces.sort(function (a, b) {
    const ay = Number(a.dataset.y);
    const by = Number(b.dataset.y);
    return color === "red" ? ay - by : by - ay;
  });

  const sourceFile = fileNumberFor(color, fromX);
  const destinationFile = fileNumberFor(color, toX);
  const index = sameFilePieces.indexOf(piece);
  let sourceText = name + numberTextFor(color, sourceFile);

  if (sameFilePieces.length > 1 && index !== -1) {
    let prefix;
    if (sameFilePieces.length === 2) {
      prefix = index === 0 ? "前" : "后";
    } else if (sameFilePieces.length === 3) {
      prefix = index === 0 ? "前" : (index === 2 ? "后" : "中");
    } else if (index === 0) {
      prefix = "前";
    } else if (index === sameFilePieces.length - 1) {
      prefix = "后";
    } else {
      prefix = numberTextFor(color, index + 1);
    }
    sourceText = prefix + name;
  }

  let action;
  if (fromY === toY) {
    action = "平" + numberTextFor(color, destinationFile);
  } else {
    const forward = color === "red" ? toY < fromY : toY > fromY;
    const direction = forward ? "进" : "退";
    if (name === "马" || name === "相" || name === "象" || name === "仕" || name === "士") {
      action = direction + numberTextFor(color, destinationFile);
    } else {
      action = direction + numberTextFor(color, Math.abs(toY - fromY));
    }
  }

  return sourceText + action;
}

function createMoveRow(pairNumber, redText, blackText) {
  const item = document.createElement("li");
  item.className = "move-pair";

  const number = document.createElement("span");
  number.className = "move-number";
  number.textContent = pairNumber + ".";

  const redMove = document.createElement("span");
  redMove.className = "move-red";
  redMove.textContent = redText;

  const blackMove = document.createElement("span");
  blackMove.className = "move-black";
  blackMove.textContent = blackText;

  item.appendChild(number);
  item.appendChild(redMove);
  item.appendChild(blackMove);
  return { item: item, black: blackMove };
}

function renderMoveList() {
  const moveList = document.getElementById("moveList");
  const moveCount = document.getElementById("moveCount");
  if (!moveList) return;

  moveList.innerHTML = "";
  let pairNumber = 0;
  let lastPair = null;

  for (let i = 0; i < moveHistory.length; i++) {
    const record = moveHistory[i];
    if (record.mover === "red") {
      pairNumber++;
      lastPair = createMoveRow(pairNumber, record.notation || "", "");
      moveList.appendChild(lastPair.item);
    } else if (!lastPair) {
      pairNumber++;
      lastPair = createMoveRow(pairNumber, "—", record.notation || "");
      moveList.appendChild(lastPair.item);
    } else {
      lastPair.black.textContent = record.notation || "";
    }
  }

  if (moveCount) {
    moveCount.textContent = moveHistory.length + " 步";
  }
  moveList.scrollTop = moveList.scrollHeight;
}

function countBetween(x1, y1, x2, y2) {
  let count = 0;
  const stepX = Math.sign(x2 - x1);
  const stepY = Math.sign(y2 - y1);
  let x = x1 + stepX;
  let y = y1 + stepY;

  while (x !== x2 || y !== y2) {
    if (findPieceAt(x, y)) count++;
    x += stepX;
    y += stepY;
  }
  return count;
}

function canMove(piece, toX, toY, target) {
  const fromX = Number(piece.dataset.x);
  const fromY = Number(piece.dataset.y);
  const name = piece.textContent;
  const color = colorOf(piece);

  if (toX < 0 || toX > 8 || toY < 0 || toY > 9) return false;
  if (fromX === toX && fromY === toY) return false;
  if (target && colorOf(target) === color) return false;

  const dx = toX - fromX;
  const dy = toY - fromY;

  if (name === "车") {
    if (dx !== 0 && dy !== 0) return false;
    return countBetween(fromX, fromY, toX, toY) === 0;
  }

  if (name === "马") {
    const absX = Math.abs(dx);
    const absY = Math.abs(dy);
    if (!((absX === 2 && absY === 1) || (absX === 1 && absY === 2))) return false;
    if (absX === 2) {
      return findPieceAt(fromX + Math.sign(dx), fromY) === null;
    }
    return findPieceAt(fromX, fromY + Math.sign(dy)) === null;
  }

  if (name === "相" || name === "象") {
    if (Math.abs(dx) !== 2 || Math.abs(dy) !== 2) return false;
    if (color === "red" && toY < 5) return false;
    if (color === "black" && toY > 4) return false;
    return findPieceAt(fromX + dx / 2, fromY + dy / 2) === null;
  }

  if (name === "仕" || name === "士") {
    if (Math.abs(dx) !== 1 || Math.abs(dy) !== 1) return false;
    if (toX < 3 || toX > 5) return false;
    if (color === "red" && (toY < 7 || toY > 9)) return false;
    if (color === "black" && (toY < 0 || toY > 2)) return false;
    return true;
  }

  if (name === "帅" || name === "将") {
    if (Math.abs(dx) + Math.abs(dy) !== 1) return false;
    if (toX < 3 || toX > 5) return false;
    if (color === "red" && (toY < 7 || toY > 9)) return false;
    if (color === "black" && (toY < 0 || toY > 2)) return false;
    return true;
  }

  if (name === "炮") {
    if (dx !== 0 && dy !== 0) return false;
    const between = countBetween(fromX, fromY, toX, toY);
    if (target) return between === 1;
    return between === 0;
  }

  if (name === "兵" || name === "卒") {
    if (color === "red") {
      if (dx === 0 && dy === -1) return true;
      if (fromY <= 4 && Math.abs(dx) === 1 && dy === 0) return true;
    } else {
      if (dx === 0 && dy === 1) return true;
      if (fromY >= 5 && Math.abs(dx) === 1 && dy === 0) return true;
    }
    return false;
  }

  return false;
}

function isMoveLegal(piece, toX, toY) {
  const target = findPieceAt(toX, toY);
  if (!canMove(piece, toX, toY, target)) return false;

  const fromX = Number(piece.dataset.x);
  const fromY = Number(piece.dataset.y);
  const nextSibling = target ? target.nextSibling : null;

  if (target) target.remove();
  piece.dataset.x = toX;
  piece.dataset.y = toY;

  const checked = isInCheck(colorOf(piece));

  piece.dataset.x = fromX;
  piece.dataset.y = fromY;
  if (target) grid.insertBefore(target, nextSibling);

  return !checked;
}

function hasAnyLegalMove(color) {
  const pieces = document.querySelectorAll(".piece");
  for (let i = 0; i < pieces.length; i++) {
    const piece = pieces[i];
    if (colorOf(piece) !== color) continue;
    for (let x = 0; x < 9; x++) {
      for (let y = 0; y < 10; y++) {
        if (isMoveLegal(piece, x, y)) return true;
      }
    }
  }
  return false;
}

function tryMove(piece, toX, toY, byAI, capturePrepared) {
  if (!isMoveLegal(piece, toX, toY)) return;

  if (clockRunning && !gameOver) {
    updateClock();
    if (gameOver) return;
  }

  const notation = getMoveNotation(piece, toX, toY);
  const fromX = Number(piece.dataset.x);
  const fromY = Number(piece.dataset.y);
  const target = findPieceAt(toX, toY);
  const mover = colorOf(piece);

  if (target && !capturePrepared) {
    capturePaused = true;
    piece.classList.add("capture-mover");
    target.classList.add("capture-target");
    setTimeout(function () {
      piece.classList.remove("capture-mover");
      target.classList.remove("capture-target");
      capturePaused = false;
      tryMove(piece, toX, toY, byAI, true);
    }, 260);
    return;
  }

  if (target) target.remove();

  piece.dataset.x = toX;
  piece.dataset.y = toY;
  piece.style.left = (toX * 60) + "px";
  piece.style.top = (toY * 60) + "px";

  moveHistory.push({
    piece: piece,
    target: target,
    fromX: fromX,
    fromY: fromY,
    mover: mover,
    notation: notation,
    byAI: Boolean(byAI)
  });
  if (byAI) {
    aiRecentPieces.push(piece);
    if (aiRecentPieces.length > 6) aiRecentPieces.shift();
  }
  renderMoveList();
  setUndoDisabled(false);

  clearSelection();
  turn = mover === "red" ? "black" : "red";

  playSound(target ? "capture" : "move");

  if (!findGeneral(turn)) {
    finishGame(mover === "red" ? "红方胜" : "黑方胜");
    return;
  }

  if (!hasAnyLegalMove(turn)) {
    const reason = isInCheck(turn) ? "（将死）" : "（困毙）";
    finishGame((mover === "red" ? "红方胜" : "黑方胜") + reason);
    return;
  }

  if (timeControlSeconds > 0) {
    startClockIfNeeded();
    lastTick = Date.now();
  }

  updateTurnText();

  if (isInCheck(turn)) {
    playSound("check");
    showCheckAnnouncement();
  }

  if (gameMode === "ai" && turn !== humanColor) {
    scheduleAIMove();
  }
}

const pieceValues = {
  "帅": 100000,
  "将": 100000,
  "车": 900,
  "炮": 450,
  "马": 400,
  "相": 200,
  "象": 200,
  "仕": 200,
  "士": 200,
  "兵": 100,
  "卒": 100
};

const difficultyLevels = {
  amateur1: {
    name: "业余1段",
    description: "只保证走法合法，大部分时候随机走棋。",
    randomChance: 0.85,
    depth: 1,
    useBook: false
  },
  amateur3: {
    name: "业余3段",
    description: "会优先吃价值高的子，但还不会保护自己。",
    randomChance: 0.3,
    depth: 1,
    useBook: false
  },
  amateur5: {
    name: "业余5段",
    description: "会避免刚走出的棋子被立刻吃掉，寻找将军和将死，并按开局棋谱出子。",
    randomChance: 0.08,
    depth: 1,
    useBook: true
  },
  amateur7: {
    name: "业余7段",
    description: "会计算对手下一步最强的吃子，尽量不送子，并按开局棋谱出子。",
    randomChance: 0,
    depth: 1,
    useBook: true
  },
  amateur9: {
    name: "业余9段",
    description: "会预判对手最佳回应，使用开局棋谱，并主动寻找将军机会。",
    randomChance: 0,
    depth: 2,
    useBook: true
  },
  master: {
    name: "特级大师",
    description: "深度搜索、局面评估与回吃检查，难度接近中高段位。",
    randomChance: 0,
    depth: 4,
    useBook: true
  },
  grandmaster: {
    name: "超级大师",
    description: "更深的局面搜索与战术取舍，适合棋力较强的玩家。",
    randomChance: 0,
    depth: 5,
    useBook: true
  }
};

const openingBookLines = [
  ["炮二平五", "马8进7", "马二进三", "车9平8", "车一平二", "马2进3", "兵七进一", "卒7进1", "马八进七", "象3进5"],
  ["炮二平五", "炮8平5", "马二进三", "马8进7", "车一平二", "车9平8", "兵七进一", "卒7进1", "马八进七", "马2进3"],
  ["炮八平五", "马8进7", "马二进三", "车9平8", "车一平二", "马2进3"],
  ["兵七进一", "炮2平3", "炮二平五", "象3进5", "马二进三", "马8进7", "车一平二", "车9平8"],
  ["兵三进一", "马8进7", "马二进三", "车9平8", "车一平二", "马2进3"],
  ["相三进五", "马8进7", "马二进三", "车9平8", "车一平二", "马2进3"],
  ["相七进五", "马8进7", "马二进三", "车9平8", "车一平二", "马2进3"],
  ["马八进七", "卒7进1", "兵七进一", "马8进7", "马二进三", "车9平8"]
];

const openingBook = {};
for (let i = 0; i < openingBookLines.length; i++) {
  const line = openingBookLines[i];
  for (let j = 1; j < line.length; j += 2) {
    const key = line.slice(0, j).join("|");
    if (!openingBook[key]) {
      openingBook[key] = [];
    }
    if (openingBook[key].indexOf(line[j]) === -1) {
      openingBook[key].push(line[j]);
    }
  }
}

function pieceValue(piece) {
  return pieceValues[piece.textContent] || 0;
}

function getAllLegalMoves(color) {
  const moves = [];
  const pieces = document.querySelectorAll(".piece");
  for (let i = 0; i < pieces.length; i++) {
    const piece = pieces[i];
    if (colorOf(piece) !== color) continue;
    for (let x = 0; x < 9; x++) {
      for (let y = 0; y < 10; y++) {
        if (isMoveLegal(piece, x, y)) {
          moves.push({ piece: piece, toX: x, toY: y });
        }
      }
    }
  }
  return moves;
}

function getBookMove(color, moves) {
  const config = difficultyLevels[difficultyKey] || difficultyLevels.amateur9;
  if (!config.useBook || color !== "black") return null;
  if (moveHistory.length === 0 || moveHistory.length % 2 === 0) return null;

  const key = moveHistory.map(function (record) {
    return record.notation;
  }).join("|");
  const options = openingBook[key];
  if (!options || options.length === 0) return null;

  const notation = options[Math.floor(Math.random() * options.length)];
  for (let i = 0; i < moves.length; i++) {
    const move = moves[i];
    if (getMoveNotation(move.piece, move.toX, move.toY) === notation) {
      return move;
    }
  }
  return null;
}

function applySearchMove(piece, toX, toY) {
  const fromX = Number(piece.dataset.x);
  const fromY = Number(piece.dataset.y);
  const target = findPieceAt(toX, toY);
  if (target) target.remove();
  piece.dataset.x = toX;
  piece.dataset.y = toY;
  return { piece: piece, target: target, fromX: fromX, fromY: fromY };
}

function undoSearchMove(move) {
  move.piece.dataset.x = move.fromX;
  move.piece.dataset.y = move.fromY;
  if (move.target) {
    grid.appendChild(move.target);
  }
}

function humanMoveAllowsImmediateCheckmate(piece, toX, toY) {
  if (!isMoveLegal(piece, toX, toY)) return false;

  const undoneMove = applySearchMove(piece, toX, toY);
  const aiColor = humanColor === "red" ? "black" : "red";
  const aiMoves = getAllLegalMoves(aiColor);
  let checkmate = false;

  for (let i = 0; i < aiMoves.length; i++) {
    const aiMove = aiMoves[i];
    const undoneAiMove = applySearchMove(aiMove.piece, aiMove.toX, aiMove.toY);
    if (isInCheck(humanColor) && !hasAnyLegalMove(humanColor)) {
      checkmate = true;
    }
    undoSearchMove(undoneAiMove);
    if (checkmate) break;
  }

  undoSearchMove(undoneMove);
  return checkmate;
}

/* ============================================================
   本地 Alpha-Beta 搜索
   ============================================================ */

const AI_SEARCH_DEPTH = {
  amateur1: 1,
  amateur3: 2,
  amateur5: 2,
  amateur7: 3,
  amateur9: 4,
  master: 5,
  grandmaster: 6
};

const AI_TIME_LIMIT_MS = {
  amateur1: 700,
  amateur3: 900,
  amateur5: 1200,
  amateur7: 1800,
  amateur9: 2600,
  master: 3800,
  grandmaster: 5200
};
const AI_MATE_SCORE = 1000000;

let aiDeadline = 0;
let aiNodes = 0;
let aiTimedOut = false;

function aiReadBoard() {
  const board = [];
  for (let y = 0; y < 10; y++) {
    board.push(Array(9).fill(null));
  }

  const pieces = document.querySelectorAll(".piece");
  for (let i = 0; i < pieces.length; i++) {
    const piece = pieces[i];
    board[Number(piece.dataset.y)][Number(piece.dataset.x)] = {
      type: piece.textContent,
      color: colorOf(piece)
    };
  }

  return board;
}

function aiInside(x, y) {
  return x >= 0 && x <= 8 && y >= 0 && y <= 9;
}

function aiPushMove(moves, board, x, y, tx, ty, piece) {
  if (!aiInside(tx, ty)) return;

  const target = board[ty][tx];
  if (target && target.color === piece.color) return;

  moves.push({
    fromX: x,
    fromY: y,
    toX: tx,
    toY: ty,
    piece: piece,
    captured: target
  });
}

function aiGeneratePseudoMoves(board, color) {
  const moves = [];
  const dirs = [[0, -1], [0, 1], [-1, 0], [1, 0]];
  const horseMoves = [
    [1, -2, 0, -1],
    [-1, -2, 0, -1],
    [1, 2, 0, 1],
    [-1, 2, 0, 1],
    [2, -1, 1, 0],
    [2, 1, 1, 0],
    [-2, -1, -1, 0],
    [-2, 1, -1, 0]
  ];
  const elephantMoves = [[2, 2], [2, -2], [-2, 2], [-2, -2]];
  const advisorMoves = [[1, 1], [1, -1], [-1, 1], [-1, -1]];

  for (let y = 0; y < 10; y++) {
    for (let x = 0; x < 9; x++) {
      const piece = board[y][x];
      if (!piece || piece.color !== color) continue;

      const type = piece.type;

      if (type === "车") {
        for (let d = 0; d < 4; d++) {
          let tx = x + dirs[d][0];
          let ty = y + dirs[d][1];

          while (aiInside(tx, ty)) {
            const target = board[ty][tx];

            if (!target) {
              aiPushMove(moves, board, x, y, tx, ty, piece);
            } else {
              if (target.color !== color) {
                aiPushMove(moves, board, x, y, tx, ty, piece);
              }
              break;
            }

            tx += dirs[d][0];
            ty += dirs[d][1];
          }
        }
      } else if (type === "炮") {
        for (let d = 0; d < 4; d++) {
          let tx = x + dirs[d][0];
          let ty = y + dirs[d][1];
          let jumped = false;

          while (aiInside(tx, ty)) {
            const target = board[ty][tx];

            if (!target) {
              if (!jumped) {
                aiPushMove(moves, board, x, y, tx, ty, piece);
              }
            } else if (!jumped) {
              jumped = true;
            } else {
              if (target.color !== color) {
                aiPushMove(moves, board, x, y, tx, ty, piece);
              }
              break;
            }

            tx += dirs[d][0];
            ty += dirs[d][1];
          }
        }
      } else if (type === "马") {
        for (let i = 0; i < horseMoves.length; i++) {
          const dx = horseMoves[i][0];
          const dy = horseMoves[i][1];
          const legX = horseMoves[i][2];
          const legY = horseMoves[i][3];
          const tx = x + dx;
          const ty = y + dy;

          if (!aiInside(tx, ty)) continue;
          if (board[y + legY][x + legX]) continue;

          aiPushMove(moves, board, x, y, tx, ty, piece);
        }
      } else if (type === "相" || type === "象") {
        for (let i = 0; i < elephantMoves.length; i++) {
          const dx = elephantMoves[i][0];
          const dy = elephantMoves[i][1];
          const tx = x + dx;
          const ty = y + dy;

          if (!aiInside(tx, ty)) continue;
          if (color === "red" && ty < 5) continue;
          if (color === "black" && ty > 4) continue;
          if (board[y + dy / 2][x + dx / 2]) continue;

          aiPushMove(moves, board, x, y, tx, ty, piece);
        }
      } else if (type === "仕" || type === "士") {
        for (let i = 0; i < advisorMoves.length; i++) {
          const tx = x + advisorMoves[i][0];
          const ty = y + advisorMoves[i][1];

          if (!aiInside(tx, ty)) continue;
          if (tx < 3 || tx > 5) continue;
          if (color === "red" && (ty < 7 || ty > 9)) continue;
          if (color === "black" && (ty < 0 || ty > 2)) continue;

          aiPushMove(moves, board, x, y, tx, ty, piece);
        }
      } else if (type === "帅" || type === "将") {
        for (let d = 0; d < 4; d++) {
          const tx = x + dirs[d][0];
          const ty = y + dirs[d][1];

          if (!aiInside(tx, ty)) continue;
          if (tx < 3 || tx > 5) continue;
          if (color === "red" && (ty < 7 || ty > 9)) continue;
          if (color === "black" && (ty < 0 || ty > 2)) continue;

          aiPushMove(moves, board, x, y, tx, ty, piece);
        }
      } else if (type === "兵" || type === "卒") {
        const forward = color === "red" ? -1 : 1;
        aiPushMove(moves, board, x, y, x, y + forward, piece);

        const crossed = color === "red" ? y <= 4 : y >= 5;
        if (crossed) {
          aiPushMove(moves, board, x, y, x - 1, y, piece);
          aiPushMove(moves, board, x, y, x + 1, y, piece);
        }
      }
    }
  }

  return moves;
}

function aiFindGeneral(board, color) {
  const generalType = color === "red" ? "帅" : "将";

  for (let y = 0; y < 10; y++) {
    for (let x = 0; x < 9; x++) {
      const piece = board[y][x];
      if (piece && piece.color === color && piece.type === generalType) {
        return { x: x, y: y };
      }
    }
  }

  return null;
}

function aiCountPiecesBetween(board, x, y1, y2) {
  if (y1 === y2) return 0;

  let count = 0;
  const step = y2 > y1 ? 1 : -1;

  for (let y = y1 + step; y !== y2; y += step) {
    if (board[y][x]) count++;
  }

  return count;
}

function aiIsInCheck(board, color) {
  const general = aiFindGeneral(board, color);
  if (!general) return true;

  const gx = general.x;
  const gy = general.y;
  const enemyColor = color === "red" ? "black" : "red";
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];

  /* 车、炮：沿四个方向检查第一个和第二个棋子 */
  for (let d = 0; d < 4; d++) {
    let x = gx + dirs[d][0];
    let y = gy + dirs[d][1];
    let screen = 0;

    while (aiInside(x, y)) {
      const piece = board[y][x];

      if (piece) {
        if (screen === 0) {
          if (piece.color === enemyColor && piece.type === "车") {
            return true;
          }
          screen = 1;
        } else {
          if (piece.color === enemyColor && piece.type === "炮") {
            return true;
          }
          break;
        }
      }

      x += dirs[d][0];
      y += dirs[d][1];
    }
  }

  /* 马、兵/卒 */
  for (let y = 0; y < 10; y++) {
    for (let x = 0; x < 9; x++) {
      const piece = board[y][x];
      if (!piece || piece.color !== enemyColor) continue;

      if (piece.type === "马") {
        const dx = gx - x;
        const dy = gy - y;
        const absX = Math.abs(dx);
        const absY = Math.abs(dy);

        if (absX === 2 && absY === 1) {
          if (!board[y][x + Math.sign(dx)]) return true;
        } else if (absX === 1 && absY === 2) {
          if (!board[y + Math.sign(dy)][x]) return true;
        }
      } else if (piece.type === "兵" || piece.type === "卒") {
        const forward = piece.color === "red" ? -1 : 1;

        if (x === gx && y + forward === gy) return true;

        const crossed = piece.color === "red" ? y <= 4 : y >= 5;
        if (crossed && Math.abs(x - gx) === 1 && y === gy) return true;
      }
    }
  }

  /* 将帅照面 */
  const enemyGeneral = aiFindGeneral(board, enemyColor);
  if (enemyGeneral && enemyGeneral.x === gx) {
    if (aiCountPiecesBetween(board, gx, gy, enemyGeneral.y) === 0) {
      return true;
    }
  }

  return false;
}

function aiGenerateLegalMoves(board, color) {
  const pseudoMoves = aiGeneratePseudoMoves(board, color);
  const legalMoves = [];

  for (let i = 0; i < pseudoMoves.length; i++) {
    const move = pseudoMoves[i];
    const moving = move.piece;
    const captured = move.captured;

    board[move.toY][move.toX] = moving;
    board[move.fromY][move.fromX] = null;

    if (!aiIsInCheck(board, color)) {
      legalMoves.push(move);
    }

    board[move.fromY][move.fromX] = moving;
    board[move.toY][move.toX] = captured;
  }

  return legalMoves;
}

function aiOrderMoves(moves) {
  moves.sort(function (a, b) {
    const aScore = a.captured
      ? (pieceValues[a.captured.type] || 0) * 10 - (pieceValues[a.piece.type] || 0)
      : 0;
    const bScore = b.captured
      ? (pieceValues[b.captured.type] || 0) * 10 - (pieceValues[b.piece.type] || 0)
      : 0;

    return bScore - aScore;
  });
}

function aiEvaluate(board, color) {
  let score = 0;

  for (let y = 0; y < 10; y++) {
    for (let x = 0; x < 9; x++) {
      const piece = board[y][x];
      if (!piece) continue;

      let value = pieceValues[piece.type] || 0;

      if (piece.type === "兵" || piece.type === "卒") {
        value += piece.color === "red"
          ? Math.max(0, 6 - y) * 8
          : Math.max(0, y - 3) * 8;
      } else if (piece.type === "马" || piece.type === "炮" || piece.type === "车") {
        value += (4 - Math.abs(x - 4)) * 4;
        value += Math.max(0, 4 - Math.abs(y - 4.5)) * 2;
      }

      score += piece.color === color ? value : -value;
    }
  }

  if (aiIsInCheck(board, color)) {
    score -= 35;
  }

  return score;
}

function aiCheckTimeout() {
  aiNodes++;

  if ((aiNodes & 255) === 0 && Date.now() >= aiDeadline) {
    aiTimedOut = true;
  }
}

function aiAlphaBeta(board, depth, alpha, beta, color, ply) {
  if (aiTimedOut) return 0;

  aiCheckTimeout();
  if (aiTimedOut) return 0;

  if (depth === 0) {
    return aiEvaluate(board, color);
  }

  const moves = aiGenerateLegalMoves(board, color);

  if (moves.length === 0) {
    return -AI_MATE_SCORE + ply;
  }

  aiOrderMoves(moves);

  const enemyColor = color === "red" ? "black" : "red";
  const enemyGeneralType = color === "red" ? "将" : "帅";
  let best = -Infinity;

  for (let i = 0; i < moves.length; i++) {
    if (aiTimedOut) break;

    const move = moves[i];
    const captured = move.captured;

    if (captured && captured.type === enemyGeneralType) {
      return AI_MATE_SCORE - ply - 1;
    }

    const moving = move.piece;
    board[move.toY][move.toX] = moving;
    board[move.fromY][move.fromX] = null;

    const score = -aiAlphaBeta(
      board,
      depth - 1,
      -beta,
      -alpha,
      enemyColor,
      ply + 1
    );

    board[move.fromY][move.fromX] = moving;
    board[move.toY][move.toX] = captured;

    if (aiTimedOut) break;

    if (score > best) best = score;
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;
  }

  return best;
}

function aiSearchRoot(board, color, depth) {
  const moves = aiGenerateLegalMoves(board, color);
  if (moves.length === 0) return null;

  aiOrderMoves(moves);

  const enemyColor = color === "red" ? "black" : "red";
  const enemyGeneralType = color === "red" ? "将" : "帅";
  let bestMove = null;
  let bestScore = -Infinity;
  let alpha = -Infinity;

  for (let i = 0; i < moves.length; i++) {
    if (aiTimedOut || Date.now() >= aiDeadline) {
      aiTimedOut = true;
      break;
    }

    const move = moves[i];
    const captured = move.captured;
    let score;

    if (captured && captured.type === enemyGeneralType) {
      score = AI_MATE_SCORE;
    } else {
      const moving = move.piece;
      board[move.toY][move.toX] = moving;
      board[move.fromY][move.fromX] = null;

      score = -aiAlphaBeta(board, depth - 1, -Infinity, -alpha, enemyColor, 1);

      board[move.fromY][move.fromX] = moving;
      board[move.toY][move.toX] = captured;
    }

    if (aiTimedOut) break;

    if (score > bestScore) {
      bestScore = score;
      bestMove = move;
    }

    if (bestScore > alpha) alpha = bestScore;
  }

  return bestMove;
}

function aiSearchBestMove(board, color, maxDepth) {
  aiDeadline = Date.now() + (AI_TIME_LIMIT_MS[difficultyKey] || 1500);

  let bestMove = null;

  for (let depth = 1; depth <= maxDepth; depth++) {
    aiNodes = 0;
    aiTimedOut = false;

    const move = aiSearchRoot(board, color, depth);

    if (!aiTimedOut && move) {
      bestMove = move;
    }

    if (aiTimedOut) break;
    if (Date.now() >= aiDeadline) break;
  }

  return bestMove;
}

function chooseAIMove(color) {
  const config = difficultyLevels[difficultyKey] || difficultyLevels.amateur9;
  const domMoves = getAllLegalMoves(color);

  if (domMoves.length === 0) return null;

  const learnedPrefix = moveHistory.map(function (record) {
    return record.notation || "";
  }).join("|");
  const learnedMove = getLearnedMove(learnedPrefix, domMoves);
  if (learnedMove) return learnedMove;

  const nonRepeatingMoves = domMoves.filter(function (move) {
    return aiRecentPieces.slice(-3).indexOf(move.piece) === -1;
  });
  const candidateMoves = nonRepeatingMoves.length > 0 ? nonRepeatingMoves : domMoves;

  if (config.useBook) {
    const bookMove = getBookMove(color, domMoves);
    if (bookMove && aiRecentPieces.slice(-3).indexOf(bookMove.piece) === -1) return bookMove;
  }

  if (Math.random() < config.randomChance) {
    return candidateMoves[Math.floor(Math.random() * candidateMoves.length)];
  }

  const captures = candidateMoves.filter(function (move) {
    return Boolean(findPieceAt(move.toX, move.toY));
  }).sort(function (a, b) {
    const aGain = pieceValue(findPieceAt(a.toX, a.toY)) - pieceValue(a.piece);
    const bGain = pieceValue(findPieceAt(b.toX, b.toY)) - pieceValue(b.piece);
    return bGain - aGain;
  });
  if (captures.length > 0) {
    const bestCapture = captures[0];
    const gain = pieceValue(findPieceAt(bestCapture.toX, bestCapture.toY)) - pieceValue(bestCapture.piece);
    if (gain >= -200) return bestCapture;
  }

  try {
    const board = aiReadBoard();
    const depth = AI_SEARCH_DEPTH[difficultyKey] || 2;
    const best = aiSearchBestMove(board, color, depth);

    if (best) {
      const piece = findPieceAt(best.fromX, best.fromY);

      if (
        piece &&
        colorOf(piece) === color &&
        isMoveLegal(piece, best.toX, best.toY)
      ) {
        const selected = {
          piece: piece,
          toX: best.toX,
          toY: best.toY
        };
        if (aiRecentPieces.slice(-3).indexOf(piece) === -1) return selected;
      }
    }
  } catch (error) {
    console.error("AI search failed:", error);
  }

  return candidateMoves[0];
}

function cancelAIMove() {
  if (aiTimer !== null) {
    clearTimeout(aiTimer);
    aiTimer = null;
  }
  aiThinking = false;
  clearSelection();
}

function scheduleAIMove() {
  if (gameMode !== "ai" || gameOver || turn === humanColor) return;
  const aiColor = turn;
  const aiSideName = aiColor === "red" ? "红方" : "黑方";

  cancelAIMove();
  aiThinking = true;
  document.getElementById("turn").textContent = aiSideName + "（电脑）思考中...";
  const difficultyDelay = {
    amateur1: 1200,
    amateur3: 1400,
    amateur5: 1600,
    amateur7: 1900,
    amateur9: 2200,
    master: 2600,
    grandmaster: 3000
  };
  const delay = difficultyDelay[difficultyKey] || 1200;
  aiTimer = setTimeout(function () {
    aiTimer = null;

    if (gameOver || gameMode !== "ai" || turn !== aiColor) return;

    const move = chooseAIMove(aiColor);
    if (!move) {
      finishGame((humanColor === "red" ? "红方胜（困毙）" : "黑方胜（困毙）"));
      return;
    }

    clearSelection();
    selected = move.piece;
    move.piece.classList.add("selected", "ai-selected");
    showMoveDots(move.piece, "ai");
    document.getElementById("turn").textContent = aiSideName + "（电脑）准备落子...";

    aiTimer = setTimeout(function () {
      aiTimer = null;
      aiThinking = false;
      if (gameOver || gameMode !== "ai" || turn !== aiColor) return;
      tryMove(move.piece, move.toX, move.toY, true);
    }, 850);
  }, delay);
}

function finishGame(message) {
  gameOver = true;
  learnCurrentGame(message);
  document.getElementById("turn").textContent = message;
  pauseClock();
  cancelAIMove();
  clearSelection();
  updateClockDisplay();
  playSound("end");
  showResultAnnouncement(message);
}

function formatClock(seconds) {
  if (timeControlSeconds === 0) return "不限时";
  const total = Math.max(0, Math.ceil(seconds));
  const minutes = Math.floor(total / 60);
  const secs = total % 60;
  return String(minutes).padStart(2, "0") + ":" + String(secs).padStart(2, "0");
}

function updateClockDisplay() {
  const redClock = document.getElementById("redClock");
  const blackClock = document.getElementById("blackClock");
  if (!redClock || !blackClock) return;

  redClock.querySelector(".clock-time").textContent = formatClock(redTime);
  blackClock.querySelector(".clock-time").textContent = formatClock(blackTime);

  const timingVisible = !gameOver && (clockRunning || timeControlSeconds === 0);
  redClock.classList.toggle("active", timingVisible && turn === "red");
  blackClock.classList.toggle("active", timingVisible && turn === "black");

  const lowTime = timeControlSeconds > 0 && !gameOver;
  redClock.classList.toggle("low", lowTime && redTime > 0 && redTime <= 30);
  blackClock.classList.toggle("low", lowTime && blackTime > 0 && blackTime <= 30);
}

function pauseClock() {
  if (clockInterval !== null) {
    clearInterval(clockInterval);
    clockInterval = null;
  }
  clockRunning = false;
}

function resetClocks() {
  pauseClock();
  redTime = timeControlSeconds;
  blackTime = timeControlSeconds;
  clockStarted = false;
  updateClockDisplay();
}

function startClockTimer() {
  if (clockRunning || gameOver || timeControlSeconds === 0) return;

  clockRunning = true;
  lastTick = Date.now();
  if (clockInterval === null) {
    clockInterval = setInterval(updateClock, 200);
  }
  updateClockDisplay();
}

function startClockIfNeeded() {
  if (gameOver || timeControlSeconds === 0) return;

  clockStarted = true;
  if (!clockRunning) {
    startClockTimer();
  } else {
    updateClockDisplay();
  }
}

function updateClock() {
  if (!clockRunning || gameOver || timeControlSeconds === 0) return;

  const now = Date.now();
  const elapsed = (now - lastTick) / 1000;
  lastTick = now;

  if (elapsed <= 0) return;

  if (turn === "red") {
    redTime -= elapsed;
  } else {
    blackTime -= elapsed;
  }

  if (redTime <= 0) {
    redTime = 0;
    updateClockDisplay();
    finishGame("黑方胜（红方超时）");
    return;
  }

  if (blackTime <= 0) {
    blackTime = 0;
    updateClockDisplay();
    finishGame("红方胜（黑方超时）");
    return;
  }

  updateClockDisplay();
}

function getAudioContext() {
  if (audioContext) return audioContext;

  const AudioCtor = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtor) return null;

  audioContext = new AudioCtor();
  const length = Math.floor(audioContext.sampleRate);
  noiseBuffer = audioContext.createBuffer(1, length, audioContext.sampleRate);
  const data = noiseBuffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }

  return audioContext;
}

function playTone(ctx, frequency, duration, wave, volume, delay, slideTo, destination) {
  const settings = effectSettings[activeEffectKind] || effectSettings.move;
  frequency *= settings.pitch;
  if (slideTo) slideTo *= settings.pitch;
  volume *= settings.volume;
  const start = ctx.currentTime + (delay || 0);
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = wave || "sine";
  osc.frequency.setValueAtTime(frequency, start);
  if (slideTo) {
    osc.frequency.exponentialRampToValueAtTime(slideTo, start + duration);
  }

  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(volume, start + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

  osc.connect(gain);
  gain.connect(destination || ctx.destination);
  osc.start(start);
  osc.stop(start + duration + 0.03);
}

function playNoise(ctx, frequency, duration, volume, delay, q) {
  const settings = effectSettings[activeEffectKind] || effectSettings.move;
  frequency *= settings.pitch;
  volume *= settings.volume;
  const start = ctx.currentTime + (delay || 0);
  const source = ctx.createBufferSource();
  source.buffer = noiseBuffer;

  const filter = ctx.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.setValueAtTime(frequency, start);
  filter.Q.value = q || 1.2;

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(volume, start);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

  source.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  source.start(start);
  source.stop(start + duration + 0.02);
}

function playSoundForScheme(ctx, kind) {
  activeEffectKind = kind;
  if (soundScheme === "wood") {
    if (kind === "select") {
      playNoise(ctx, 1300, 0.04, 0.08, 0, 1.5);
    } else if (kind === "move") {
      playNoise(ctx, 700, 0.09, 0.22, 0, 1.4);
      playTone(ctx, 150, 0.12, "sine", 0.18, 0, 90);
    } else if (kind === "capture") {
      playNoise(ctx, 380, 0.18, 0.34, 0, 1.1);
      playTone(ctx, 105, 0.2, "sine", 0.3, 0, 70);
    } else if (kind === "check") {
      playTone(ctx, 880, 0.16, "triangle", 0.16, 0);
      playTone(ctx, 660, 0.22, "triangle", 0.14, 0.12);
    } else if (kind === "end") {
      playTone(ctx, 523, 0.3, "triangle", 0.16, 0);
      playTone(ctx, 659, 0.3, "triangle", 0.14, 0.12);
      playTone(ctx, 784, 0.45, "triangle", 0.15, 0.24);
    }
    return;
  }

  if (soundScheme === "ancient") {
    if (kind === "select") {
      playTone(ctx, 523.25, 0.18, "sine", 0.07, 0);
    } else if (kind === "move") {
      playTone(ctx, 392, 0.45, "sine", 0.09, 0);
      playTone(ctx, 523.25, 0.35, "sine", 0.08, 0.02);
    } else if (kind === "capture") {
      playTone(ctx, 196, 0.6, "sine", 0.1, 0);
      playTone(ctx, 293.66, 0.45, "sine", 0.1, 0.02);
    } else if (kind === "check") {
      playTone(ctx, 523.25, 0.35, "sine", 0.09, 0);
      playTone(ctx, 659.25, 0.4, "sine", 0.07, 0.12);
    } else if (kind === "end") {
      playTone(ctx, 392, 0.6, "sine", 0.09, 0);
      playTone(ctx, 523.25, 0.6, "sine", 0.08, 0.14);
      playTone(ctx, 659.25, 0.8, "sine", 0.07, 0.28);
    }
    return;
  }
}

function playSound(kind) {
  if (soundScheme === "mute") return;

  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === "suspended") {
    ctx.resume();
  }

  if (kind === "preview") {
    playSoundForScheme(ctx, "move");
    setTimeout(function () {
      playSoundForScheme(ctx, "capture");
    }, 180);
    return;
  }

  playSoundForScheme(ctx, kind);
}

function hideAnnouncement() {
  if (announcementTimer !== null) {
    clearTimeout(announcementTimer);
    announcementTimer = null;
  }

  const announcement = document.getElementById("announcement");
  if (!announcement) return;
  announcement.classList.remove("show", "check", "result");
}

function resultTitleFor(message) {
  if (message.indexOf("将死") !== -1) return "绝杀";
  if (message.indexOf("困毙") !== -1) return "困毙";
  if (message.indexOf("超时") !== -1) return "超时";
  if (message.indexOf("胜") !== -1) return "胜负已分";
  return "对局结束";
}

function showCheckAnnouncement() {
  const announcement = document.getElementById("announcement");
  if (!announcement) return;

  if (announcementTimer !== null) {
    clearTimeout(announcementTimer);
    announcementTimer = null;
  }

  announcement.classList.remove("show", "check", "result");
  void announcement.offsetWidth;
  announcement.classList.add("check", "show");

  document.getElementById("announcementTitle").textContent = "将军";
  document.getElementById("announcementDetail").textContent = "";
  document.getElementById("announcementRestart").hidden = true;

  speak("将军");

  announcementTimer = setTimeout(function () {
    announcementTimer = null;
    hideAnnouncement();
  }, 1400);
}

function showResultAnnouncement(message) {
  const announcement = document.getElementById("announcement");
  if (!announcement) return;

  if (announcementTimer !== null) {
    clearTimeout(announcementTimer);
    announcementTimer = null;
  }

  const title = resultTitleFor(message);
  announcement.classList.remove("show", "check", "result");
  void announcement.offsetWidth;
  announcement.classList.add("result", "show");

  document.getElementById("announcementTitle").textContent = title;
  document.getElementById("announcementDetail").textContent = message;
  document.getElementById("announcementRestart").hidden = false;

  speak(title);
}

function refreshSpeechVoices() {
  if (!("speechSynthesis" in window)) return;

  const voices = window.speechSynthesis.getVoices();
  const chineseVoices = voices.filter(function (voice) {
    const lang = voice.lang ? voice.lang.toLowerCase() : "";
    return lang.indexOf("zh") === 0 || lang.indexOf("cmn") === 0 || lang.indexOf("yue") === 0 || /chinese|中文/i.test(voice.name);
  });

  speechVoice = chineseVoices.find(function (voice) {
    return /xiaoxiao|yaoyao|huihui|kangkang|yunxi|chinese/i.test(voice.name);
  }) || chineseVoices[0] || null;
}

function speak(text) {
  if (soundScheme === "mute") return;
  if (!("speechSynthesis" in window)) return;
  if (!text) return;

  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "zh-CN";
    utterance.rate = 0.95;
    utterance.pitch = 0.9;
    utterance.volume = 0.9;
    if (speechVoice) {
      utterance.voice = speechVoice;
    }
    window.speechSynthesis.speak(utterance);
  } catch (error) {
    // 浏览器不支持语音合成时，直接跳过。
  }
}

function stopSpeech() {
  if (!("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
}

function startMusic() {
  if (musicScheme === "off") return;
  const source = musicTracks[musicScheme];
  if (!source) return;
  const player = ensureMusicPlayer();
  const resolvedSource = new URL(source, document.baseURI).href;
  if (player.src !== resolvedSource) {
    player.src = resolvedSource;
    player.load();
  }
  const speed = document.getElementById("debugMusicSpeed");
  const playbackRate = speed ? Number(speed.value) / 100 : 1;
  player.playbackRate = playbackRate;
  player.defaultPlaybackRate = playbackRate;
  player.preservesPitch = true;
  player.play().then(function () {
    const status = document.getElementById("musicStatus");
    if (status) status.textContent = "播放中";
  }).catch(function () {
    const status = document.getElementById("musicStatus");
    if (status) status.textContent = "浏览器阻止播放，请再次点击页面";
  });
}

function stopMusic() {
  if (musicPlayer) {
    musicPlayer.pause();
  }
  const status = document.getElementById("musicStatus");
  if (status) status.textContent = "已停止";
}

function ensureMusicStarted() {
  if (musicScheme === "off") return;
  startMusic();
}

function setUndoDisabled(disabled) {
  document.getElementById("undo").disabled = disabled;
}

function updateSettingsAvailability() {
  const difficultySelect = document.getElementById("difficulty");
  if (difficultySelect) {
    difficultySelect.disabled = gameMode === "two";
  }
  const hintButton = document.getElementById("hint");
  if (hintButton) {
    hintButton.disabled = gameMode === "two";
  }
  const swapSideButton = document.getElementById("swapSide");
  if (swapSideButton) {
    swapSideButton.disabled = gameMode === "two";
  }

  const undoButton = document.getElementById("undo");
  if (undoButton) {
    undoButton.title = gameMode === "two"
      ? "回退上一步"
      : "回退上一回合（你与电脑各一步）";
  }

  updateDifficultyHint();
}

function updateDifficultyHint() {
  const hint = document.getElementById("rankHint");
  if (!hint) return;

  if (gameMode === "two") {
    hint.textContent = "双人模式：红黑双方都由你操作，电脑难度不参与。";
    return;
  }

  const config = difficultyLevels[difficultyKey] || difficultyLevels.amateur9;
  hint.textContent = config.description || "";
}

function applySkin(value) {
  document.body.classList.toggle("skin-paper", value === "paper");
  document.body.classList.toggle("skin-jade", value === "jade");
}

function updateBoardOrientation() {
  grid.classList.toggle("flipped", gameMode === "ai" && humanColor === "black");
}

function resetGame() {
  cancelAIMove();
  capturePaused = false;
  hideAnnouncement();
  stopSpeech();
  clearSelection();
  updateBoardOrientation();

  const pieces = grid.querySelectorAll(".piece");
  for (let i = 0; i < pieces.length; i++) {
    pieces[i].remove();
  }

  moveHistory = [];
  aiRecentPieces = [];
  turn = "red";
  gameOver = false;

  createInitialPieces();
  renderMoveList();
  setUndoDisabled(true);
  resetClocks();
  updateSettingsAvailability();
  updateTurnText();

  if (gameMode === "ai" && turn !== humanColor) {
    scheduleAIMove();
  }
}

let hintTimer = null;

function showHint() {
  if (gameOver || aiThinking || gameMode !== "ai" || turn !== humanColor) return;

  if (hintTimer !== null) {
    clearTimeout(hintTimer);
    hintTimer = null;
  }

  clearSelection();
  const move = chooseAIMove(humanColor);
  if (!move) return;

  selected = move.piece;
  move.piece.classList.add("selected");
  showMoveDots(move.piece);

  const target = document.createElement("div");
  target.className = "hint-target";
  target.style.left = (move.toX * 60) + "px";
  target.style.top = (move.toY * 60) + "px";
  grid.appendChild(target);

  document.getElementById("turn").textContent = "提示：已标出推荐棋子和落点";
  hintTimer = setTimeout(function () {
    hintTimer = null;
    grid.querySelectorAll(".hint-target").forEach(function (element) {
      element.remove();
    });
    clearSelection();
    updateTurnText();
  }, 2200);
}

function undoOneMove() {
  const move = moveHistory.pop();
  if (!move) return;

  clearSelection();

  if (move.target) {
    grid.appendChild(move.target);
  }

  move.piece.dataset.x = move.fromX;
  move.piece.dataset.y = move.fromY;
  move.piece.style.left = (move.fromX * 60) + "px";
  move.piece.style.top = (move.fromY * 60) + "px";

  turn = move.mover;
}

function undoMove() {
  if (moveHistory.length === 0) return;

  cancelAIMove();
  hideAnnouncement();
  stopSpeech();
  aiRecentPieces = [];

  const lastMove = moveHistory[moveHistory.length - 1];
  const undoPair = lastMove.byAI === true;
  undoOneMove();

  if (undoPair && moveHistory.length > 0 && moveHistory[moveHistory.length - 1].mover === "red") {
    undoOneMove();
  }

  renderMoveList();
  gameOver = false;
  setUndoDisabled(moveHistory.length === 0);

  if (timeControlSeconds > 0 && clockStarted) {
    startClockIfNeeded();
    lastTick = Date.now();
  }

  updateTurnText();
}

grid.addEventListener("click", function (event) {
  if (gameOver || capturePaused) return;
  if (event.target.closest(".piece")) return;
  if (event.target.closest(".river")) return;
  if (!selected) return;

  const rect = grid.getBoundingClientRect();
  let localX = event.clientX - rect.left;
  let localY = event.clientY - rect.top;
  if (grid.classList.contains("flipped")) {
    localX = rect.width - localX;
    localY = rect.height - localY;
  }
  const x = Math.round(localX / 60);
  const y = Math.round(localY / 60);

  if (
    gameMode === "ai" &&
    turn === humanColor &&
    humanMoveAllowsImmediateCheckmate(selected, x, y)
  ) {
    if (!window.confirm("走这一步会被将死，确定吗？")) return;
  }

  tryMove(selected, x, y);
});

document.getElementById("restart").addEventListener("click", resetGame);
document.getElementById("undo").addEventListener("click", undoMove);
document.getElementById("hint").addEventListener("click", showHint);
document.getElementById("debugToggle").addEventListener("click", function () {
  const panel = document.getElementById("debugPanel");
  panel.hidden = !panel.hidden;
  const expanded = !panel.hidden;
  document.getElementById("debugToggle").setAttribute("aria-expanded", String(expanded));
});

document.getElementById("debugCollapse").addEventListener("click", function () {
  const panel = document.getElementById("debugPanel");
  panel.hidden = true;
  document.getElementById("debugToggle").setAttribute("aria-expanded", "false");
});

document.getElementById("debugBgColor").addEventListener("input", function (event) {
  document.body.classList.add("debug-custom-background");
  document.body.style.setProperty("--debug-bg-color", event.target.value);
});

document.getElementById("debugBoardColor").addEventListener("input", function (event) {
  document.querySelector(".board").style.setProperty("--debug-board-color", event.target.value);
  document.querySelector(".board").style.backgroundColor = event.target.value;
});

document.getElementById("debugBgImage").addEventListener("change", function (event) {
  const file = event.target.files && event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = function () {
    document.body.classList.add("debug-custom-background", "debug-bg-image");
    document.body.style.setProperty("--debug-bg-image", "url('" + reader.result + "')");
  };
  reader.readAsDataURL(file);
});

document.getElementById("debugBgOpacity").addEventListener("input", function (event) {
  const value = Number(event.target.value);
  document.body.style.setProperty("--debug-bg-opacity", String(value / 100));
  document.getElementById("debugBgOpacityValue").textContent = value + "%";
});

document.getElementById("debugReset").addEventListener("click", function () {
  document.body.classList.remove("debug-custom-background", "debug-bg-image");
  document.body.style.removeProperty("--debug-bg-color");
  document.body.style.removeProperty("--debug-bg-image");
  document.body.style.removeProperty("--debug-bg-opacity");
  document.querySelector(".board").style.removeProperty("background-color");
  document.querySelector(".board").style.removeProperty("--debug-board-color");
  document.getElementById("debugBgColor").value = "#1b0f08";
  document.getElementById("debugBoardColor").value = "#deb887";
  document.getElementById("debugBgImage").value = "";
  document.getElementById("debugBgOpacity").value = "35";
  document.getElementById("debugBgOpacityValue").textContent = "35%";
  const debugMusic = document.getElementById("debugMusic");
  if (debugMusic) debugMusic.value = "off";
  musicScheme = "off";
  stopMusic();
  if (debugMusicVolume) debugMusicVolume.value = "22";
  document.getElementById("debugMusicVolumeValue").textContent = "22%";
});

document.getElementById("swapSide").addEventListener("click", function () {
  if (gameMode !== "ai") return;
  if (grid.classList.contains("board-swapping")) return;

  grid.classList.add("board-swapping");
  const board = grid.closest(".board");
  board.classList.add("curtain-down");

  setTimeout(function () {
    humanColor = humanColor === "red" ? "black" : "red";
    grid.classList.add("orientation-changing");
    updateBoardOrientation();
    resetGame();

    setTimeout(function () {
      board.classList.remove("curtain-down");
      grid.classList.remove("board-swapping");
      grid.classList.remove("orientation-changing");
    }, 520);
  }, 620);
});
document.getElementById("announcementRestart").addEventListener("click", resetGame);

const modeSelect = document.getElementById("mode");
const difficultySelect = document.getElementById("difficulty");
const timeControlSelect = document.getElementById("timeControl");
const skinSelect = document.getElementById("skin");
const debugSoundScheme = document.getElementById("debugSoundScheme");
const debugMusicSelect = document.getElementById("debugMusic");

gameMode = modeSelect.value;
difficultyKey = difficultySelect.value;
timeControlSeconds = Number(timeControlSelect.value);
soundScheme = debugSoundScheme ? debugSoundScheme.value : "wood";
musicScheme = debugMusicSelect ? debugMusicSelect.value : "off";

applySkin(skinSelect.value);
updateBoardOrientation();

if ("speechSynthesis" in window) {
  refreshSpeechVoices();
  window.speechSynthesis.onvoiceschanged = refreshSpeechVoices;
}

document.addEventListener("pointerdown", function () {
  ensureMusicStarted();
}, { once: true });

modeSelect.addEventListener("change", function () {
  gameMode = modeSelect.value;
  resetGame();
});

difficultySelect.addEventListener("change", function () {
  difficultyKey = difficultySelect.value;
  updateDifficultyHint();
});

timeControlSelect.addEventListener("change", function () {
  timeControlSeconds = Number(timeControlSelect.value);
  resetGame();
});

skinSelect.addEventListener("change", function () {
  applySkin(skinSelect.value);
});

if (debugSoundScheme) debugSoundScheme.addEventListener("change", function () {
  soundScheme = debugSoundScheme.value;
  playSound("preview");
});

if (debugMusicSelect) {
  debugMusicSelect.addEventListener("change", function () {
    musicScheme = debugMusicSelect.value;
    stopMusic();
    if (musicScheme !== "off") {
      ensureMusicStarted();
    }
  });
}

const debugMusicTest = document.getElementById("debugMusicTest");
if (debugMusicTest) {
  debugMusicTest.addEventListener("click", function () {
    if (!musicScheme || musicScheme === "off") {
      const status = document.getElementById("musicStatus");
      if (status) status.textContent = "请先选择曲目";
      return;
    }
    ensureMusicStarted();
  });
}

const debugMusicVolume = document.getElementById("debugMusicVolume");
if (debugMusicVolume) {
  debugMusicVolume.addEventListener("input", function () {
    const value = Number(debugMusicVolume.value);
    if (musicPlayer) musicPlayer.volume = value / 100;
    document.getElementById("debugMusicVolumeValue").textContent = value + "%";
  });
}

const debugMusicSpeed = document.getElementById("debugMusicSpeed");
if (debugMusicSpeed) {
  debugMusicSpeed.addEventListener("input", function () {
    const value = Number(debugMusicSpeed.value);
    document.getElementById("debugMusicSpeedValue").textContent = value + "%";
    if (musicPlayer) {
      musicPlayer.playbackRate = value / 100;
      musicPlayer.defaultPlaybackRate = value / 100;
    }
  });
}

["move", "capture", "select", "check", "end"].forEach(function (kind) {
  const volumeInput = document.getElementById(kind + "Volume");
  const pitchInput = document.getElementById(kind + "Pitch");
  if (volumeInput) {
    volumeInput.addEventListener("input", function () {
      const value = Number(volumeInput.value);
      effectSettings[kind].volume = value / 100;
      document.getElementById(kind + "VolumeValue").textContent = value + "%";
    });
  }
  if (pitchInput) {
    pitchInput.addEventListener("input", function () {
      const value = Number(pitchInput.value);
      effectSettings[kind].pitch = value / 100;
      document.getElementById(kind + "PitchValue").textContent = value + "%";
    });
  }
});

resetGame();
