/**
 * アシスト（おすすめの手）モジュール
 * 想定解のうち、まだその場所に置けていないピースを1つ選び、置き場で選んだ状態にして、盤の置き先を光らせる
 * 光っているマスのどれを押しても、そのピースをおすすめの位置に置く。別のピースを選び直したら、おすすめは消える
 * 解く速さを競うチャレンジとオンライン対戦では使えない（タイムアタックは、旗なしでは使えず、お助け1回では1問に1回だけ）
 */

// ピースを (row, col) に置いたときに覆うマス [[行, 列], …]
function pieceCells(block, row, col) {
    const cells = [];
    block.grid.forEach((line, r) => line.forEach((filled, c) => {
        if (filled === 1) cells.push([row + r, col + c]);
    }));
    return cells;
}

// おすすめのピース。solution：想定解 [{ blockIndex, row, col }]、board：盤（マスごとに { blockIndex } か null）、blocks：ピースの形
// 置き先をふさいでいるピースが少ないものを選ぶ。返すのは { blockIndex, row, col, cells, blocking }。全部置けていれば null
function suggestPiece(solution, board, blocks) {
    let best = null;
    solution.forEach(placed => {
        const cells = pieceCells(blocks[placed.blockIndex], placed.row, placed.col);
        const at = ([r, c]) => board[r]?.[c]?.blockIndex;
        if (cells.every(cell => at(cell) === placed.blockIndex)) return;
        const blocking = [...new Set(cells.map(at).filter(index => index !== undefined && index !== placed.blockIndex))];
        if (!best || blocking.length < best.blocking.length) best = { ...placed, cells, blocking };
    });
    return best;
}

// おすすめの手が出ている間にマス (row, col) を押したとき、おすすめの位置に置くかどうか
// 光っているマスのうち、空いているマスか、動かすピース自身のマスが対象（ほかのピースのマスは、いつもどおり外す）
function isHintPress(hint, board, row, col) {
    if (!hint || !hint.cells.some(([r, c]) => r === row && c === col)) return false;
    const placed = board[row][col];
    return placed === null || placed.blockIndex === hint.blockIndex;
}

// ---- 画面 ----

// いま出しているおすすめ（suggestPiece の結果）。出していなければ null
let assistHint = null;

function setupAssist() {
    elements.assistButton.addEventListener('click', showAssist);
}

function assistAvailable() {
    if (attackState.active) {
        return !attackState.finished && attackAssistsLeft(attackState.mode, attackState.assistUsed) > 0;
    }
    return !challengeState.active && !isOnlineActive();
}

// 問題を出したとき：光らせた印を消し、使えない場面ではボタンを押せなくする
function updateAssist() {
    clearAssist();
    elements.assistButton.disabled = !assistAvailable();
}

function clearAssist() {
    assistHint = null;
    document.querySelectorAll('.recommended, .assist-move, .assist-block')
        .forEach(el => el.classList.remove('recommended', 'assist-move', 'assist-block'));
}

function showAssist() {
    clearAssist();
    if (!assistAvailable() || !gameState.solution) return;
    const hint = suggestPiece(gameState.solution, gameState.board, gameState.blocks);
    if (!hint) return;
    if (attackState.active) useAttackAssist(); // 光らせると決まってから数える
    // 置き場のピースを新しく選ぶときは selectBlock が鳴らすので、ここではそれ以外のときに鳴らす
    if (gameState.selectedBlockIndex === hint.blockIndex || pieceOverlays.has(hint.blockIndex)) music.play('select');
    renderAssist(hint);
}

// おすすめを盤と置き場に出す。動かすピースとふさいでいるピースには印を付ける
// （印のピースを外したあとにも呼ぶので、ここでは回数を数えない）
function renderAssist(hint) {
    clearAssist();
    const blocking = [...new Set(hint.cells
        .map(([r, c]) => gameState.board[r][c]?.blockIndex)
        .filter(index => index !== undefined && index !== hint.blockIndex))];
    const tray = elements.blocksContainer.children[hint.blockIndex];
    // 置き場にあるピースなら選んでおく。盤の別の場所にあるなら、そのピースに「動かす」の印を付ける
    if (tray && !tray.classList.contains('used')) {
        selectBlock(hint.blockIndex);
        tray.classList.add('recommended');
    } else {
        selectBlock(-1);
        pieceOverlays.get(hint.blockIndex)?.element.classList.add('assist-move');
    }
    blocking.forEach(index => pieceOverlays.get(index)?.element.classList.add('assist-block'));
    hint.cells.forEach(([r, c]) => {
        document.querySelector(`.cell[data-row="${r}"][data-col="${c}"]`)?.classList.add('recommended');
    });
    assistHint = { ...hint, blocking };
}

// おすすめの位置にそのまま置く。ふさいでいるピースがあれば置かずに理由を出し、おすすめは残す
function placeAssist() {
    const hint = assistHint;
    const block = gameState.blocks[hint.blockIndex];
    const blocked = hint.cells.some(([r, c]) => {
        const placed = gameState.board[r][c];
        return placed !== null && placed.blockIndex !== hint.blockIndex;
    });
    if (blocked) {
        showPlaceProblem(hint.row, hint.col, block, 'overlap');
        return;
    }
    if (pieceOverlays.has(hint.blockIndex)) removeBlock(hint.blockIndex, { quiet: true });
    selectBlock(hint.blockIndex);
    placeBlock(hint.row, hint.col, block);
    selectBlock(-1);
    checkBoardCompletion();
}
