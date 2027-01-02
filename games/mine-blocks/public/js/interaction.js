/**
 * インタラクション管理モジュール
 * ユーザーとのインタラクション（ドラッグ＆ドロップやタッチ操作）を管理します
 */

// ドラッグ関連の状態を保持するオブジェクト
const dragState = {
    isDragging: false,
    currentBlockIndex: -1,
    lastHoverRow: -1,
    lastHoverCol: -1,
    hoverCells: [] // ホバープレビュー中のセルを追跡
};

// タッチ関連の状態を保持するオブジェクト
const touchState = {
    isTouching: false,
    selectedBlockIndex: -1,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    isMoving: false,  // スワイプ中かどうかを示すフラグ
    targetCell: null, // 現在ターゲットしているセル
    boardPickIndex: -1, // 盤面上でタッチした配置済みピース（スワイプしたら持ち上げる）
    touchId: null // 操作を始めた指。ほかの指は数えない
};

const ownTouch = (list) => [...list].find(touch => touch.identifier === touchState.touchId);

// この指の操作を始める。ほかの指で操作している間は false
function claimTouch(e) {
    if (touchState.touchId !== null && ownTouch(e.touches) && !ownTouch(e.changedTouches)) return false;
    touchState.touchId = e.changedTouches[0].identifier;
    document.body.addEventListener('touchcancel', handleBodyTouchCancel);
    return true;
}

// 指を取り上げられたときは、置かずにやめる
function handleBodyTouchCancel(e) {
    if (!ownTouch(e.changedTouches)) return;
    document.body.removeEventListener('touchmove', handleBodyTouchMove);
    document.body.removeEventListener('touchend', handleBodyTouchEnd);
    document.body.removeEventListener('touchcancel', handleBodyTouchCancel);
    clearHoverPreview();
    Object.assign(touchState, { touchId: null, isTouching: false, isMoving: false, targetCell: null, boardPickIndex: -1 });
}

// ドラッグ開始のハンドラ
function handleDragStart(e) {
    const blockElement = e.target.closest('.block');
    if (!blockElement) return;
    
    // ドラッグ中のブロックを選択状態にする
    const blockIndex = parseInt(blockElement.dataset.index);
    selectBlock(blockIndex);
    
    // ドラッグ中の状態を記録
    dragState.isDragging = true;
    dragState.currentBlockIndex = blockIndex;
    dragState.lastHoverRow = -1;
    dragState.lastHoverCol = -1;
    dragState.hoverCells = [];
    
    // ドラッグ中のブロック画像をセット
    e.dataTransfer.setData('text/plain', blockIndex);
    e.dataTransfer.effectAllowed = 'move';
    
    // ブラウザのデフォルトドラッグ画像を非表示にする
    // 空の透明な要素を作成して、ドラッグ画像として設定
    const emptyElement = document.createElement('div');
    emptyElement.style.width = '1px';
    emptyElement.style.height = '1px';
    emptyElement.style.position = 'absolute';
    emptyElement.style.top = '-1000px';
    document.body.appendChild(emptyElement);
    
    // setDragImage(要素, X座標オフセット, Y座標オフセット)
    e.dataTransfer.setDragImage(emptyElement, 0, 0);
    
    // 次のイベントループで要素を削除
    setTimeout(() => {
        document.body.removeChild(emptyElement);
    }, 0);
}

// ドラッグ終了のハンドラ
function handleDragEnd(e) {
    const blockElement = e.target.closest('.block');
    if (!blockElement) return;
    
    // ドラッグ終了時の状態をリセット
    dragState.isDragging = false;
    
    // ホバープレビューをクリア（置けなかったときの赤い下見は、少しの間残す）
    if (!showPlaceProblem.timer) clearHoverPreview();
}

// ドラッグオーバーのハンドラ
function handleDragOver(e) {
    // デフォルトの動作をキャンセルしてドロップを許可
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    
    // ドラッグ中のブロックのプレビューを表示
    const cell = e.target.closest('.cell');
    if (cell && dragState.isDragging && dragState.currentBlockIndex !== -1) {
        const row = parseInt(cell.dataset.row);
        const col = parseInt(cell.dataset.col);
        
        // 同じセル上にとどまっている場合は再計算しない
        if (row === dragState.lastHoverRow && col === dragState.lastHoverCol) {
            return;
        }
        
        // 前回のホバープレビューをクリア
        clearHoverPreview();
        
        // 新しい位置にプレビューを表示
        dragState.lastHoverRow = row;
        dragState.lastHoverCol = col;
        const block = gameState.blocks[dragState.currentBlockIndex];
        const origin = getBlockOrigin(row, col, block);
        showBlockPreview(origin.row, origin.col, block);
    }
}

// ドロップのハンドラ
function handleDrop(e) {
    e.preventDefault();
    
    const cell = e.target.closest('.cell');
    if (!cell) return;
    
    // ホバープレビューをクリア
    clearHoverPreview();
    
    // ドロップ先のセル座標を取得
    const row = parseInt(cell.dataset.row);
    const col = parseInt(cell.dataset.col);
    
    // ドラッグしていたブロックのインデックスを取得
    const blockIndex = parseInt(e.dataTransfer.getData('text/plain'));
    
    // 対応するブロックを取得
    if (blockIndex >= 0 && blockIndex < gameState.blocks.length) {
        // ブロックを選択状態にする
        selectBlock(blockIndex);
        
        // そのセルにブロックを配置
        const block = gameState.blocks[blockIndex];
        const origin = getBlockOrigin(row, col, block);
        if (canPlaceBlock(origin.row, origin.col, block)) {
            placeBlock(origin.row, origin.col, block);
            selectBlock(-1);
            checkBoardCompletion();
        } else {
            showPlaceProblem(origin.row, origin.col, block);
        }
    }
}

// ブロックのタッチ開始
function handleTouchStart(e) {
    // デフォルトのスクロール動作を防止
    e.preventDefault();
    
    const blockElement = e.target.closest('.block');
    if (!blockElement) return;
    
    // すでに使用済みのブロックは選択不可
    if (blockElement.classList.contains('used')) return;
    
    if (!claimTouch(e)) return;

    // タッチしたブロックを選択
    const blockIndex = parseInt(blockElement.dataset.index);
    selectBlock(blockIndex);
    
    // タッチ状態を記録
    touchState.isTouching = true;
    touchState.selectedBlockIndex = blockIndex;
    touchState.isMoving = false;
    
    // タッチ開始位置を記録
    const touch = ownTouch(e.touches);
    touchState.startX = touch.clientX;
    touchState.startY = touch.clientY;
    touchState.lastX = touch.clientX;
    touchState.lastY = touch.clientY;
    
    // スワイプ操作のために、touchmoveイベントをbodyに追加
    document.body.addEventListener('touchmove', handleBodyTouchMove, { passive: false });
    document.body.addEventListener('touchend', handleBodyTouchEnd);
}

// ブロックのタッチ終了（ブロック上で終了した場合のみ）
function handleTouchEnd(e) {
    // タッチがブロック上で終了した場合は、ブロックの選択だけして配置はしない
    e.preventDefault();
}

// ボディ全体でのタッチ移動（スワイプ）
function handleBodyTouchMove(e) {
    if (!ownTouch(e.touches)) return;

    // 盤面の配置済みピースをタッチ中：ある程度動いたら盤面から外して持ち上げる
    if (touchState.boardPickIndex !== -1) {
        e.preventDefault();

        const touch = ownTouch(e.touches);
        const pickDist = Math.sqrt(Math.pow(touch.clientX - touchState.startX, 2) + Math.pow(touch.clientY - touchState.startY, 2));
        if (pickDist <= 10) return;

        const blockIndex = touchState.boardPickIndex;
        touchState.boardPickIndex = -1;
        removeBlock(blockIndex);
        selectBlock(blockIndex);
    }

    // ブロックが選択されていない場合は通常のスクロールを許可
    if (gameState.selectedBlockIndex === -1) return;
    
    // デフォルト動作（スクロール）を防止
    e.preventDefault();
    
    // タッチ位置を取得
    const touch = ownTouch(e.touches);
    const x = touch.clientX;
    const y = touch.clientY;
    
    // 開始位置からある程度動いたらスワイプ操作と見なす
    const moveDist = Math.sqrt(Math.pow(x - touchState.startX, 2) + Math.pow(y - touchState.startY, 2));
    if (moveDist > 10) {
        touchState.isMoving = true;
    }
    
    // 前回の位置からほとんど動いていなければ処理をスキップ（パフォーマンス最適化）
    if (Math.abs(x - touchState.lastX) < 5 && Math.abs(y - touchState.lastY) < 5) {
        return;
    }
    
    // 現在位置を更新
    touchState.lastX = x;
    touchState.lastY = y;
    
    // タッチ位置の下にあるセルを取得
    const element = document.elementFromPoint(x, y);
    const cell = element ? element.closest('.cell') : null;
    
    if (cell) {
        touchState.targetCell = cell;
        
        // 前回のホバープレビューをクリア
        clearHoverPreview();
        
        // タッチ位置のセル座標を取得
        const row = parseInt(cell.dataset.row);
        const col = parseInt(cell.dataset.col);
        
        // 新しい位置にプレビューを表示
        if (!isNaN(row) && !isNaN(col)) {
            dragState.hoverCells = []; // ドラッグ状態の配列を使用
            const block = gameState.blocks[gameState.selectedBlockIndex];
            const origin = getBlockOrigin(row, col, block);
            showBlockPreview(origin.row, origin.col, block);
        }
    } else {
        // 盤面の外ではプレビューを消し、指を離しても配置しない
        touchState.targetCell = null;
        clearHoverPreview();
    }
}

// ボディ全体でのタッチ終了（スワイプ操作の終了）
function handleBodyTouchEnd(e) {
    if (!ownTouch(e.changedTouches)) return;
    touchState.touchId = null;
    document.body.removeEventListener('touchcancel', handleBodyTouchCancel);

    // イベントリスナーを削除
    document.body.removeEventListener('touchmove', handleBodyTouchMove);
    document.body.removeEventListener('touchend', handleBodyTouchEnd);

    // 配置済みピースを持ち上げずに指を離した（タップ）場合は、clickイベントで外す処理に任せる
    touchState.boardPickIndex = -1;

    // ブロックが選択されていない場合は何もしない
    if (gameState.selectedBlockIndex === -1) {
        touchState.isTouching = false;
        return;
    }

    // スワイプ後に発生するclickで、置いたばかりのピースが外れないようにする
    if (touchState.isMoving) {
        e.preventDefault();
    }

    // スワイプ操作が行われ、かつターゲットセルがある場合
    if (touchState.isMoving && touchState.targetCell) {
        const row = parseInt(touchState.targetCell.dataset.row);
        const col = parseInt(touchState.targetCell.dataset.col);
        
        // ホバープレビューをクリア
        clearHoverPreview();
        
        // ブロックを配置
        const block = gameState.blocks[gameState.selectedBlockIndex];
        const origin = getBlockOrigin(row, col, block);
        if (!isNaN(row) && !isNaN(col) && canPlaceBlock(origin.row, origin.col, block)) {
            placeBlock(origin.row, origin.col, block);
            selectBlock(-1);
            checkBoardCompletion();
        } else if (!isNaN(row) && !isNaN(col)) {
            showPlaceProblem(origin.row, origin.col, block);
        }
    }
    
    // タッチ状態をリセット
    touchState.isTouching = false;
    touchState.isMoving = false;
    touchState.targetCell = null;
}

// セルのタッチイベント
// 配置済みピースの上でタッチを始めた場合は、スワイプで持ち上げられるように追跡を始める
function handleCellTouchStart(e) {
    const cell = e.currentTarget;
    const placed = gameState.board[parseInt(cell.dataset.row)][parseInt(cell.dataset.col)];
    if (placed === null || gameState.solved || !claimTouch(e)) return;

    const touch = ownTouch(e.touches);
    touchState.boardPickIndex = placed.blockIndex;
    touchState.isTouching = true;
    touchState.isMoving = false;
    touchState.targetCell = null;
    touchState.startX = touch.clientX;
    touchState.startY = touch.clientY;
    touchState.lastX = touch.clientX;
    touchState.lastY = touch.clientY;

    document.body.addEventListener('touchmove', handleBodyTouchMove, { passive: false });
    document.body.addEventListener('touchend', handleBodyTouchEnd);
}

function handleCellTouchMove(e) {
    // セル上でのタッチ移動は特に何もしない
}

function handleCellTouchEnd(e) {
    // セル上でのタッチ終了は特に何もしない
    // 代わりにボディ全体でのタッチ終了で処理
}