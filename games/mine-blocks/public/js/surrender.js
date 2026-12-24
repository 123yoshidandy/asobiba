/**
 * 降参モジュール
 * 解けなかったときに降参し、結果画面で想定解を表示します
 * 押し間違いで負けにならないように、降参は2回押して決めます
 */

// 1回目のあと、この時間内の2回目は押し間違い（二度押し）とみなして無視する
const SURRENDER_IGNORE_MS = 450;
// 2回目を押さなければ、この時間で元に戻る
const SURRENDER_RESET_MS = 4000;
const SURRENDER_CONFIRM_MESSAGE = 'もう一度押すと降参';

let surrenderArmedAt = null;
let surrenderResetTimer = null;

// 降参を押したときの扱い：'arm'（確認を出す）・'ignore'（早すぎる2回目）・'confirm'（降参する）
function surrenderPress(armedAt, now) {
    if (armedAt === null || now - armedAt >= SURRENDER_RESET_MS) return 'arm';
    return now - armedAt < SURRENDER_IGNORE_MS ? 'ignore' : 'confirm';
}

// 1回目を押した状態を元に戻す（新しい問題を出したときにも呼ぶ）
function disarmSurrender() {
    if (surrenderArmedAt === null) return;
    surrenderArmedAt = null;
    clearTimeout(surrenderResetTimer);
    elements.surrenderButton.classList.remove('armed');
    if (elements.toast.textContent === SURRENDER_CONFIRM_MESSAGE) elements.toast.hidden = true;
}

function pressSurrender() {
    // 対戦の問題が出ていないとき・降参して待っているときは、何もしない
    if (isOnlineActive() && (getOnlineStage() !== 'playing' || getOnlineRound().results[net.seat])) return;

    const now = Date.now();
    const action = surrenderPress(surrenderArmedAt, now);
    if (action === 'ignore') return;
    if (action === 'confirm') {
        disarmSurrender();
        surrender();
        return;
    }
    disarmSurrender();
    surrenderArmedAt = now;
    elements.surrenderButton.classList.add('armed');
    showToast(SURRENDER_CONFIRM_MESSAGE, SURRENDER_RESET_MS);
    surrenderResetTimer = setTimeout(disarmSurrender, SURRENDER_RESET_MS);
}

// 降参ボタンと結果画面のボタンを準備する
function setupSurrender() {
    elements.surrenderButton.addEventListener('click', pressSurrender);
    elements.surrenderNextButton.addEventListener('click', () => {
        elements.surrenderModal.classList.remove('active');
        generateGame(createRandomSeed());
    });

    // 降参画面：ホームに戻る
    elements.surrenderHomeButton.addEventListener('click', goToTop);
}

// タイマーを止め、想定解を結果画面に表示する（クリア回数には数えない）
// チャレンジ中の降参はタイムアップと同じく、チャレンジを終えて結果（解いた数と想定解）を表示する
function surrender() {
    // オンライン対戦中は、その問題だけ降参する（ほかの人が解き終わるまで想定解を見ながら待つ）
    if (isOnlineActive()) {
        onlineSurrender();
        return;
    }

    if (attackState.active) {
        surrenderAttack();
        return;
    }

    if (challengeState.active) {
        finishChallenge();
        return;
    }

    selectBlock(-1);
    clearHoverPreview();
    clearSavedProgress(); // 想定解を見た問題は続きからに残さない
    recordLocalResult(`mine-blocks-${gameState.seed}`, 'loss'); // ログインしていれば、降参を負けとして記録する

    renderSolutionBoard(elements.solutionBoard);
    elements.surrenderModal.classList.add('active');
    music.play('lose');
}

// 想定解を指定した要素に小さな盤面として描く
// ピースは盤面に置いたピースと同じ絵（数字は白、地雷は赤い丸の印）で描く（置けないマスは斜線）
function renderSolutionBoard(container) {
    const rows = gameState.boardRows;
    const cols = gameState.boardCols;
    container.innerHTML = '';
    container.style.gridTemplateColumns = `repeat(${cols}, var(--solution-cell))`;

    // 下の層：マスの場所（ピースのマスは透明、置けないマスは斜線）
    for (let row = 0; row < rows; row++) {
        for (let col = 0; col < cols; col++) {
            const cell = document.createElement('div');
            cell.className = isNotPlaceableCell(row, col) ? 'solution-cell not-placeable' : 'solution-cell';
            container.appendChild(cell);
        }
    }

    // 上の層：ピース1つを1つの絵にして、覆っている数字と地雷も盤面と同じ形で描く
    // 画面に出す前に作るので、位置と大きさは実際のマスではなく CSS の値から決める
    const style = getComputedStyle(container);
    const cell = parseFloat(style.getPropertyValue('--solution-cell'));
    const gap = parseFloat(style.getPropertyValue('--board-gap'));
    const padding = parseFloat(style.paddingLeft);
    gameState.solution.forEach(placed => {
        const block = gameState.blocks[placed.blockIndex];
        const piece = document.createElement('div');
        piece.className = 'solution-piece';
        piece.style.setProperty('--piece-color', block.color);
        piece.style.left = `${padding + placed.col * (cell + gap)}px`;
        piece.style.top = `${padding + placed.row * (cell + gap)}px`;
        const getMark = (r, c) => getClueMark(placed.row + r, placed.col + c);
        piece.appendChild(createPieceSvg(block.grid, cell, gap, block.color, getMark));
        container.appendChild(piece);
    });
}

// 画面の大きさが変わったら（向きを変えたときなど）、表示中の想定解を描き直す
// マスの大きさは画面の高さで変わるが、ピースの絵の位置は描いたときの大きさで決めているため、そのままだとずれる
window.addEventListener('resize', () => {
    document.querySelectorAll('.modal.active .solution-board').forEach(board => {
        if (board.childElementCount > 0) renderSolutionBoard(board);
    });
});
