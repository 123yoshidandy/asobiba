import { WIDTH, VIEW_ROWS, BLOCK_SIZE, MIN_BLOCK_SIZE, MAX_BLOCK_SIZE, setBlockSize } from './constants.js';
import {
    canvas, opponentCanvas, opponentLabel, incomingElement, versusResultElement, playMenuElement
} from './renderer.js';
import { pixelRatio } from './panel-art.js';

const INCOMING_GAP = 4; // 予告とフィールドの間隔（px）
const OPPONENT_SCALE = 0.55; // 相手のフィールドの大きさ（自分のフィールドに対する比）
const OPPONENT_GAP = 12; // 自分と相手のフィールドの間隔（px）
const MENU_SPACE = 48; // 画面の上に空ける、ホーム・遊び方のボタンの分の高さ（px）
const MENU_TOP = 8; // ボタンの上の余白（px。ステータスバーの分は別に空ける）

let mode = 'solo'; // 'solo' | 'versus'

// 画面の大きさ。向きを戻した直後は、前の向きの位置に残った盤がはみ出して window.innerWidth が広がるので、文書の側の大きさを使う
export function viewportSize(doc = document, win = window) {
    const root = doc.documentElement;
    return { width: root.clientWidth || win.innerWidth, height: root.clientHeight || win.innerHeight };
}

// 1マスの大きさから、自分と相手のフィールドの大きさ（枠線こみ。box-sizing は border-box）を出す
export function fieldSizes(blockSize) {
    const opponentBlock = Math.floor(blockSize * OPPONENT_SCALE);
    return { width: blockSize * WIDTH, height: blockSize * VIEW_ROWS, opponentWidth: opponentBlock * WIDTH, opponentHeight: opponentBlock * VIEW_ROWS };
}

// 画面サイズに合わせてブロックサイズを決め、フィールドを配置する。
// nextMode を渡すと配置の種類を切り替える（省略すると前回と同じ。画面サイズが変わったとき用）
export function doLayout(nextMode = mode) {
    mode = nextMode;
    const { width: w, height: viewportHeight } = viewportSize();
    // ホーム画面から開くと、画面がステータスバーとホームバーの下まで広がる。その分は使わない
    const inset = safeAreaInsets();
    const h = viewportHeight - inset.top - inset.bottom;
    const versus = mode === 'versus';

    // 縦横それぞれの制約から収まる最大サイズを求める（対戦では相手のフィールドの分も横幅に入れる）
    const columns = versus ? WIDTH * (1 + OPPONENT_SCALE) : WIDTH;
    const maxBlockSizeX = Math.floor((w * 0.92 - (versus ? OPPONENT_GAP : 0)) / columns);
    const maxBlockSizeY = Math.floor(((h - MENU_SPACE) * 0.88) / VIEW_ROWS);
    setBlockSize(Math.max(MIN_BLOCK_SIZE, Math.min(MAX_BLOCK_SIZE, maxBlockSizeX, maxBlockSizeY)));

    // キャンバスは画面の画素密度の分だけ細かく描き、表示の大きさは CSS で決める
    const ratio = pixelRatio();
    // このあとの位置は、ここで決めた数から出す。要素の offsetWidth は使わない：「動きを減らす」の設定では
    // 全要素に短い transition がかかり、大きさを変えた直後は前の大きさが返るので、向きを変えると盤がはみ出す
    const { width: canvasWidth, height: canvasHeight, opponentWidth, opponentHeight } = fieldSizes(BLOCK_SIZE);
    setCanvasSize(canvas, canvasWidth, canvasHeight, ratio);
    setCanvasSize(opponentCanvas, opponentWidth, opponentHeight, ratio);

    Object.assign(versusResultElement.style, {
        width: `${canvasWidth}px`,
        height: `${canvasHeight}px`,
        fontSize: `${BLOCK_SIZE}px`
    });

    // 枠線を含めたサイズで中央揃え（対戦では自分と相手を並べた幅で）
    const totalWidth = canvasWidth + (versus ? OPPONENT_GAP + opponentWidth : 0);
    const left = (w - totalWidth) * 0.5;
    const top = inset.top + MENU_SPACE + (h - MENU_SPACE - canvasHeight) * 0.5;
    for (const el of [canvas, versusResultElement]) {
        el.style.left = `${left}px`;
        el.style.top = `${top}px`;
    }

    // ホーム・遊び方のボタンは画面の上に、フィールドの左右の端にそろえて置く
    Object.assign(playMenuElement.style, {
        left: `${left}px`,
        top: `${inset.top + MENU_TOP}px`,
        width: `${totalWidth}px`
    });

    // 予告はフィールドの真上に、描画領域と同じ幅で置く
    const incomingHeight = Math.max(6, Math.round(BLOCK_SIZE / 3));
    Object.assign(incomingElement.style, {
        left: `${left + canvas.clientLeft}px`,
        top: `${Math.max(0, top - incomingHeight - INCOMING_GAP)}px`,
        width: `${canvasWidth}px`,
        height: `${incomingHeight}px`,
        fontSize: `${incomingHeight * 0.8}px`
    });

    // 相手のフィールドは右側に、上をそろえて置く。名前はその上に出す
    const opponentLeft = left + canvasWidth + OPPONENT_GAP;
    Object.assign(opponentCanvas.style, { left: `${opponentLeft}px`, top: `${top}px` });
    Object.assign(opponentLabel.style, {
        left: `${opponentLeft}px`,
        top: `${Math.max(0, top - incomingHeight - INCOMING_GAP)}px`,
        width: `${opponentWidth}px`,
        fontSize: `${Math.max(10, incomingHeight)}px`
    });
}

// 画面の上下の safe-area の余白（px）。CSS の env() を要素に当てて読む
function safeAreaInsets() {
    const probe = document.createElement('div');
    probe.style.cssText = 'position: fixed; visibility: hidden; padding: env(safe-area-inset-top) 0 env(safe-area-inset-bottom);';
    document.body.append(probe);
    const style = getComputedStyle(probe);
    const insets = { top: parseFloat(style.paddingTop) || 0, bottom: parseFloat(style.paddingBottom) || 0 };
    probe.remove();
    return insets;
}

function setCanvasSize(element, width, height, ratio) {
    element.width = Math.round(width * ratio);
    element.height = Math.round(height * ratio);
    element.style.width = `${width}px`;
    element.style.height = `${height}px`;
}
