import {
    WIDTH, HEIGHT, VIEW_ROWS, BLOCK_SIZE, LAND_BOUNCE_FRAMES, PANEL_STYLES, CHAIN_COLOR, COMBO_COLOR, SHAKE_FRAMES
} from './constants.js';
import {
    getRaiseOffset, flattenMovePosition, panelOffset, garbageOffset, clearProgress, dangerColumns, CLEAR
} from './game.js';
import { panelSprite, panelLayers, drawGarbage, pixelRatio } from './panel-art.js';

const POP_EFFECT_FRAMES = 14; // 弾けたあとに輪と星が広がる時間
const FONT = "'M PLUS Rounded 1c', 'Hiragino Maru Gothic ProN', 'Hiragino Sans', sans-serif";
const RESULT_LABELS = { rematch: 'もう一度', room: '部屋に戻る' }; // 勝敗の画面のボタン（オンライン対戦）

export let canvas;
let g;

// 対戦用（相手のフィールド・相手の名前・自分への予告・勝敗の表示）
export let opponentCanvas;
export let opponentLabel;
export let incomingElement;
export let versusResultElement;
let og;

// プレイ中の画面の上に置くボタン（ホーム・遊び方）
export let playMenuElement;
// 対戦中の接続の知らせ（画面の下）
let netNotice;
let incomingKey = '';

// 描画の初期化。onRematch・onBackToRoom は対戦の勝敗画面（CPU 対戦では「もう一度」「タイトルへ」）、
// onHome・onSound・onHelp はプレイ中の画面の上のボタンで呼ばれる
export function initRenderer({ onRematch, onBackToRoom, onHome, onSound, onHelp, onAbort }) {
    canvas = document.createElement('canvas');
    canvas.classList.add('field');
    g = canvas.getContext('2d');
    document.body.append(canvas);

    opponentCanvas = document.createElement('canvas');
    opponentCanvas.classList.add('opponent-field');
    og = opponentCanvas.getContext('2d');
    opponentLabel = document.createElement('div');
    opponentLabel.classList.add('opponent-label');
    incomingElement = document.createElement('div');
    incomingElement.classList.add('incoming');
    versusResultElement = document.createElement('div');
    versusResultElement.classList.add('message');
    versusResultElement.dataset.resultGuard = ''; // 開いた直後の押しは捨てる（packages/pwa）
    versusResultElement.innerHTML = `
        <div class="message-card">
            <div class="versus-result-title"></div>
            <div class="message-score versus-result-score"></div>
            <div class="message-buttons">
                <button type="button" class="message-button primary" data-action="rematch">もう一度</button>
                <button type="button" class="message-button" data-action="room">部屋に戻る</button>
            </div>
            <div class="versus-result-note"></div>
        </div>
    `;
    versusResultElement.querySelector('[data-action="rematch"]').addEventListener('click', () => onRematch());
    versusResultElement.querySelector('[data-action="room"]').addEventListener('click', () => onBackToRoom());
    document.body.append(opponentCanvas, opponentLabel, incomingElement, versusResultElement);
    setVersusVisible(false);

    playMenuElement = document.createElement('div');
    playMenuElement.classList.add('play-menu');
    playMenuElement.innerHTML = `
        <button type="button" id="home" class="play-menu-button" data-action="home">ホーム</button>
        <div class="play-menu-group">
            <button type="button" class="play-menu-button sound-toggle" data-action="sound" aria-pressed="true">サウンド</button>
            <button type="button" id="open-help-game" class="play-menu-button" data-action="help">遊び方</button>
            <a class="play-menu-button feedback-link" href="../feedback/?game=panel-de-pon" target="_blank" rel="noopener" aria-label="要望・不具合" title="要望・不具合"><svg class="ico" viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M20 2H4c-1.1 0-1.99.9-1.99 2L2 22l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm-7 12h-2v-2h2v2zm0-4h-2V6h2v4z"/></svg></a>
        </div>
    `;
    const menuActions = { home: onHome, sound: onSound, help: onHelp };
    for (const button of playMenuElement.querySelectorAll('button')) {
        button.addEventListener('click', () => {
            button.blur();
            menuActions[button.dataset.action]();
        });
    }
    document.body.append(playMenuElement);

    netNotice = document.createElement('div');
    netNotice.className = 'net-notice';
    netNotice.setAttribute('role', 'status');
    netNotice.hidden = true;
    netNotice.innerHTML = '<span class="net-notice-text"></span><button type="button" class="net-notice-button" hidden></button>';
    netNotice.querySelector('button').addEventListener('click', (event) => onAbort(event));
    document.body.append(netNotice);

    return canvas;
}

// 接続の知らせを出す（text が空なら消す）
export function showNetNotice(text, buttonLabel = '') {
    if (!netNotice) return;
    netNotice.hidden = !text;
    netNotice.querySelector('.net-notice-text').textContent = text;
    const button = netNotice.querySelector('button');
    button.hidden = !buttonLabel;
    button.textContent = buttonLabel;
}

// プレイ中のサウンドのボタンの表示を、ON/OFF（BGM か効果音のどちらかが ON）に合わせる
export function setSoundToggle(on) {
    playMenuElement.querySelector('.sound-toggle').setAttribute('aria-pressed', String(on));
}

// ===== フィールド =====

// 盤面の地（紺の地に、ごくうすい市松模様のマス目）
function drawBackdrop(raiseY) {
    const size = BLOCK_SIZE;
    for (let y = -1; y <= HEIGHT; ++y) {
        for (let x = 0; x < WIDTH; ++x) {
            if ((x + y) % 2) continue;
            g.fillStyle = 'rgba(255, 255, 255, 0.035)';
            g.fillRect(x * size, y * size - raiseY, size, size);
        }
    }
}

// パネル1枚を描く。bounce（着地の弾み）が残っている間は、板は動かさず記号だけを少し下に揺らす
function drawPanel(color, px, py, { variant = 'normal', bounce = 0, scale = 1, alpha = 1 } = {}) {
    const size = BLOCK_SIZE;
    g.save();
    g.globalAlpha = alpha;
    if (bounce > 0 && variant === 'normal' && scale === 1) {
        const { slab, mark } = panelLayers(color, size);
        const dip = Math.sin(Math.PI * bounce / LAND_BOUNCE_FRAMES) * size * 0.13;
        g.drawImage(slab, px, py, size, size);
        // 沈んだ記号が縁にかからないよう、板の面の内側だけに描く
        g.beginPath();
        g.rect(px + size * 0.08, py + size * 0.08, size * 0.84, size * 0.84);
        g.clip();
        g.drawImage(mark, px, py + dip, size, size);
    } else {
        // scale は下を支点に縮める（弾ける直前）
        g.translate(px + size / 2, py + size);
        g.scale(scale, scale);
        g.drawImage(panelSprite(color, size, variant), -size / 2, -size, size, size);
    }
    g.restore();
}

// 弾けたパネルの跡に、広がる輪と星を描く（frame は弾けてからのフレーム数）
function drawPop(color, px, py, frame) {
    const size = BLOCK_SIZE;
    const k = frame / POP_EFFECT_FRAMES;
    const cx = px + size / 2;
    const cy = py + size / 2;
    g.save();
    g.globalAlpha = 1 - k;
    g.strokeStyle = PANEL_STYLES[color].light;
    g.lineWidth = size * 0.1 * (1 - k) + 1;
    g.beginPath();
    g.arc(cx, cy, size * (0.25 + 0.45 * k), 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = '#fff';
    for (let i = 0; i < 4; ++i) {
        const angle = Math.PI / 4 + i * Math.PI / 2;
        const d = size * (0.2 + 0.6 * k);
        const r = size * 0.09 * (1 - k);
        g.beginPath();
        g.arc(cx + Math.cos(angle) * d, cy + Math.sin(angle) * d, r, 0, Math.PI * 2);
        g.fill();
    }
    g.restore();
}

// 連鎖数（×2）・同時消し数（4）のバッジ。時間とともに少しずつ浮かぶ
function drawPopup(popup, raiseY) {
    const size = BLOCK_SIZE;
    const rise = popup.t * size / 60;
    const w = size * 1.1;
    const h = size * 0.75;
    const px = popup.x * size + size / 2 - w / 2;
    const py = popup.y * size - raiseY - rise + (size - h) / 2;
    const isChain = popup.kind === 'chain';
    g.save();
    g.globalAlpha = Math.min(1, (60 - popup.t) / 12);
    g.fillStyle = isChain ? CHAIN_COLOR : COMBO_COLOR;
    g.strokeStyle = '#fff';
    g.lineWidth = size / 14;
    g.beginPath();
    g.roundRect(px, py, w, h, h / 2);
    g.fill();
    g.stroke();
    g.fillStyle = '#fff';
    g.font = `800 ${size * 0.5}px ${FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(isChain ? `×${popup.value}` : `${popup.value}`, px + w / 2, py + h / 2 + size * 0.02);
    g.restore();
}

// 描画処理。countdown が 1 以上なら、対戦開始までの秒数を大きく表示する
export function render(state, { countdown = 0 } = {}) {
    const ratio = pixelRatio();
    const size = BLOCK_SIZE;
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.clearRect(0, 0, canvas.width, canvas.height);
    const raiseY = getRaiseOffset(state);
    drawBackdrop(raiseY);

    // 平滑化で移っているパネルは、着くまで移動先のマスには描かない
    const flying = [];
    const hidden = new Set();
    for (const move of state.flattenMoves) {
        const pos = flattenMovePosition(move, state.flattenFrame);
        if (!pos) continue;
        flying.push({ color: move.color, ...pos });
        hidden.add(move.toY * WIDTH + move.toX);
    }

    for (let y = 0; y < HEIGHT; ++y) {
        for (let x = 0; x < WIDTH; ++x) {
            const item = state.grid[y][x];
            if (item?.kind !== 'panel' || hidden.has(y * WIDTH + x)) continue;
            const { dx, dy } = panelOffset(item);
            const px = (x + dx) * size;
            const py = (y + dy) * size - raiseY;
            if (item.phase === CLEAR) {
                const { flash, popped, t } = clearProgress(item);
                if (popped) {
                    if (t - item.popAt < POP_EFFECT_FRAMES) drawPop(item.color, px, py, t - item.popAt);
                } else if (flash) {
                    drawPanel(item.color, px, py, { variant: (t >> 2) & 1 ? 'flash' : 'normal' });
                } else {
                    drawPanel(item.color, px, py, { variant: 'faded', scale: 0.92 });
                }
                continue;
            }
            drawPanel(item.color, px, py, { bounce: item.bounce });
        }
    }

    // 次にせり上がってくる段（暗く）。盤面の下の帯に丸ごと見せ、盤面との境目に線を引く
    for (let x = 0; x < WIDTH; ++x) {
        drawPanel(state.next[x], x * size, HEIGHT * size - raiseY, { alpha: 0.4 });
    }
    drawNextRowTray(g, size);

    for (const garbage of state.garbages) {
        const flash = garbage.clearing && (garbage.t & 4) !== 0;
        drawGarbage(g, size, garbage.x * size, (garbage.y + garbageOffset(garbage)) * size - raiseY,
            garbage.width, garbage.height, flash);
    }

    for (const f of flying) {
        drawPanel(f.color, f.x * size, f.y * size - raiseY);
    }

    // 平滑化でフィールドを左右に揺らす（だんだん小さくなる）
    const shake = state.shakeFrame > 0
        ? Math.sin(state.shakeFrame * Math.PI / 2) * size / 8 * state.shakeFrame / SHAKE_FRAMES
        : 0;
    canvas.style.transform = shake ? `translateX(${shake}px)` : '';

    for (const popup of state.popups) drawPopup(popup, raiseY);
    drawDanger(state);

    if (countdown > 0) {
        g.fillStyle = 'rgba(255, 255, 255, 0.45)';
        g.fillRect(0, 0, WIDTH * size, VIEW_ROWS * size);
        g.font = `800 ${size * 3}px ${FONT}`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.lineWidth = size / 4;
        g.strokeStyle = '#fff';
        g.strokeText(String(countdown), WIDTH * size / 2, HEIGHT * size / 2);
        g.fillStyle = CHAIN_COLOR;
        g.fillText(String(countdown), WIDTH * size / 2, HEIGHT * size / 2);
    }

    if (state.mode === 'versus') renderIncoming(state.incoming);
}

// 積み上がった列を点滅させ、次のせり上がりまでの残りを上の帯の長さで示す
function drawDanger(state) {
    const columns = dangerColumns(state);
    if (!columns.length) return;
    const size = BLOCK_SIZE;
    g.save();
    g.fillStyle = `rgba(255, 60, 80, ${(state.counter >> 4) & 1 ? 0.28 : 0.12})`;
    for (const x of columns) g.fillRect(x * size, 0, size, HEIGHT * size);
    g.fillStyle = '#ff3c50';
    g.fillRect(0, 0, WIDTH * size * Math.max(0, 1 - state.raiseCount / state.raiseTime), Math.max(3, size / 7));
    g.restore();
}

// 盤面の下の、次にせり上がる段を見せる帯（盤面より暗くし、境目に線を引く）
function drawNextRowTray(context, size) {
    const top = HEIGHT * size;
    context.save();
    context.fillStyle = 'rgba(8, 4, 40, 0.45)';
    context.fillRect(0, top, WIDTH * size, (VIEW_ROWS - HEIGHT) * size);
    context.fillStyle = 'rgba(236, 232, 255, 0.85)';
    context.fillRect(0, top - Math.max(1, size / 20), WIDTH * size, Math.max(1, size / 20) * 2);
    context.restore();
}

// 自分に送られてきて、まだ降っていないお邪魔ブロック（幅に比例した長さで並べ、2段以上は段数も出す）
function renderIncoming(incoming) {
    const key = incoming.map(p => `${p.width}x${p.height}`).join(',');
    if (key === incomingKey) return;
    incomingKey = key;
    incomingElement.innerHTML = incoming.map(p =>
        `<span class="incoming-piece" style="flex-basis: ${p.width / WIDTH * 100}%">${p.height > 1 ? `×${p.height}` : ''}</span>`
    ).join('');
}

// フィールドと上のボタンを出すか（タイトルや部屋の画面の後ろに、前のゲームの盤面を残さないように）
export function setFieldVisible(visible) {
    canvas.style.visibility = visible ? 'visible' : 'hidden';
    playMenuElement.style.visibility = visible ? 'visible' : 'hidden';
    if (!visible) hideVersusResult();
}

// 対戦用の表示（相手のフィールド・予告）を出すか
export function setVersusVisible(visible) {
    for (const element of [opponentCanvas, opponentLabel, incomingElement]) {
        element.style.display = visible ? '' : 'none';
    }
    if (!visible) hideVersusResult();
    incomingKey = '';
    incomingElement.innerHTML = '';
}

// 相手のフィールドを小さく描く。snapshot は相手から届いたフィールドの様子（game.js の getSnapshot）
// info: { name, connected }
export function renderOpponent(snapshot, info) {
    drawSnapshot(og, opponentCanvas.width / pixelRatio() / WIDTH, snapshot);
    opponentLabel.textContent = `${info.name}${info.connected ? '' : '（切断中）'}`;
}

// 観戦の画面の盤を描く（大きさは CSS が決めるので、描くたびに合わせる）
export function renderWatchField(target, snapshot) {
    const ratio = pixelRatio();
    const size = (target.clientWidth || 150) / WIDTH;
    const width = Math.round(size * WIDTH * ratio);
    const height = Math.round(size * VIEW_ROWS * ratio);
    if (target.width !== width || target.height !== height) Object.assign(target, { width, height });
    drawSnapshot(target.getContext('2d'), size, snapshot);
}

function drawSnapshot(context, size, snapshot) {
    const ratio = pixelRatio();
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, WIDTH * size, VIEW_ROWS * size);
    if (!snapshot) return;
    const raiseY = Math.floor(size * snapshot.raise);
    for (let i = 0; i < WIDTH * HEIGHT; ++i) {
        const c = snapshot.cells[i];
        if (c === '.') continue;
        drawMiniPanel(context, Number(c), (i % WIDTH) * size, Math.floor(i / WIDTH) * size - raiseY, size);
    }
    for (const [x, y, width, height, clearing] of snapshot.garbages) {
        drawGarbage(context, size, x * size, y * size - raiseY, width, height, Boolean(clearing));
    }
    context.globalAlpha = 0.4;
    for (let x = 0; x < WIDTH; ++x) {
        drawMiniPanel(context, Number(snapshot.next[x]), x * size, HEIGHT * size - raiseY, size);
    }
    context.globalAlpha = 1;
    drawNextRowTray(context, size);
    // 小さい盤面でも何が起きているか分かるよう、連鎖の途中は連鎖数を大きく出す
    if (snapshot.chain >= 2) drawOpponentChain(context, snapshot.chain, size);
}

function drawOpponentChain(context, chain, size) {
    const w = WIDTH * size;
    const h = size * 1.6;
    const y = size * 1.5;
    context.save();
    context.fillStyle = CHAIN_COLOR;
    context.strokeStyle = '#fff';
    context.lineWidth = Math.max(1.5, size / 8);
    context.beginPath();
    context.roundRect(w * 0.1, y, w * 0.8, h, h / 2);
    context.fill();
    context.stroke();
    context.fillStyle = '#fff';
    context.font = `800 ${size * 0.95}px ${FONT}`;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(`${chain}連鎖`, w / 2, y + h / 2 + size * 0.04);
    context.restore();
}

// 相手のフィールドの小さなパネル（濃い板に、記号の色の四角）
function drawMiniPanel(context, color, px, py, size) {
    const style = PANEL_STYLES[color];
    const inset = Math.max(0.5, size * 0.05);
    context.fillStyle = style.base;
    context.fillRect(px + inset, py + inset, size - inset * 2, size - inset * 2);
    context.fillStyle = style.symbol;
    context.fillRect(px + size * 0.28, py + size * 0.28, size * 0.44, size * 0.44);
}

// 対戦の勝敗を表示する。title は 'WIN' など、score は勝ち数の表示、note は「相手を待っています」などの一言。
// canRematch が false なら「もう一度」を押せなくする（押したあと・相手が部屋を出たあと）。
// labels でボタンの文字を変える（CPU 対戦では「もう一度」「タイトルへ」）
export function showVersusResult(title, score, { note = '', canRematch = true, labels = RESULT_LABELS } = {}) {
    versusResultElement.querySelector('[data-action="rematch"]').textContent = labels.rematch;
    versusResultElement.querySelector('[data-action="room"]').textContent = labels.room;
    versusResultElement.querySelector('.versus-result-title').textContent = title;
    versusResultElement.querySelector('.versus-result-score').textContent = score;
    versusResultElement.querySelector('.versus-result-note').textContent = note;
    versusResultElement.querySelector('[data-action="rematch"]').disabled = !canRematch;
    versusResultElement.dataset.result = title;
    versusResultElement.style.visibility = 'visible';
    canvas.style.filter = `blur(${BLOCK_SIZE / 6}px) saturate(0.8)`;
}

export function hideVersusResult() {
    versusResultElement.style.visibility = 'hidden';
    canvas.style.filter = '';
}

