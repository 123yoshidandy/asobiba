/**
 * 遊び方の図：画面と同じ部品（パッチの形と布の色・ボタン・時間の盤の道と駒、index.html の symbol）で、小さな場面を描く
 * index.html の [data-pic] の中に描く（docs/help-pictures.md）
 *   場面：who / buy / advance / income / leather / score
 */

import { ORIENTATIONS, QUILT_SIZE, INCOME_SPACES, LEATHER_SPACES, BONUS_SIZE, BONUS_POINTS } from './game.js';
import { PATCHES } from './patches.js';

// main.js の PLAYER_COLORS・LEATHER_COLOR・patchColor・patchPattern・buttonIcon・landscapeOrient・shapeSvg と同じ
// （main.js は読み込むと画面を作り始めるので、ここに写す）
const PLAYER_COLORS = ['#f2a93b', '#3bb0a5'];
const LEATHER_COLOR = '#8a5a35';
const patchColor = id => (id === 'L' ? LEATHER_COLOR : `hsl(${Math.round((id * 137.5 + 20) % 360)}, 48%, ${id % 2 ? 50 : 58}%)`);
const patchPattern = id => (id === 'L' ? null : `pat-${id % 4}`);
const buttonIcon = (cx, cy, r) => `<use href="#button-icon" x="${cx - r}" y="${cy - r}" width="${r * 2}" height="${r * 2}"/>`;
function landscapeOrient(id) {
    const list = ORIENTATIONS[id];
    const index = list.findIndex(cells => Math.max(...cells.map(c => c[0])) >= Math.max(...cells.map(c => c[1])));
    return index < 0 ? 0 : index;
}
function shapeSvg(id, cell) {
    const cells = ORIENTATIONS[id][landscapeOrient(id)];
    const w = Math.max(...cells.map(c => c[0])) + 1;
    const h = Math.max(...cells.map(c => c[1])) + 1;
    let html = `<svg class="shape" viewBox="0 0 ${w * cell} ${h * cell}" width="${w * cell}" height="${h * cell}" aria-hidden="true">`;
    for (const [x, y] of cells) {
        html += `<rect x="${x * cell + 0.5}" y="${y * cell + 0.5}" width="${cell - 1}" height="${cell - 1}" rx="1.5" fill="${patchColor(id)}"/>`;
        html += `<rect x="${x * cell + 0.5}" y="${y * cell + 0.5}" width="${cell - 1}" height="${cell - 1}" fill="url(#${patchPattern(id)})"/>`;
    }
    const sorted = [...cells].sort((a, b) => a[1] - b[1] || a[0] - b[0]);
    for (let i = 0; i < PATCHES[id].income; i++) {
        const [x, y] = sorted[i];
        html += buttonIcon(x * cell + cell / 2, y * cell + cell / 2, cell * 0.32);
    }
    return `${html}</svg>`;
}

const icon = (id) => `<svg class="icon${id === 'time-icon' ? ' time' : ''}" aria-hidden="true"><use href="#${id}"/></svg>`;
const BUTTON = icon('button-icon');

// 店の札（main.js の renderMarket と同じ並び）
const card = (id, cls = '') => `<span class="card${cls ? ` ${cls}` : ''}"><span class="card-shape">${shapeSvg(id, 9)}</span>
    <span class="card-stats"><span class="cost">${BUTTON}${PATCHES[id].cost}</span><span class="time">${icon('time-icon')}${PATCHES[id].time}</span></span></span>`;

// 時間の盤の道を、まっすぐに切り出す（from〜to のマス。main.js の timeBoardSvg と同じ色と印）
// tokens：[{ seat, at, active }]、move：{ from, to }（矢印）
function track(from, to, tokens, move = null) {
    const c = 24;
    const n = to - from + 1;
    const top = move ? 16 : 2;
    const w = n * c;
    const h = top + c + 2;
    let html = `<svg class="pic-track" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true">`;
    html += `<rect x="0" y="${top}" width="${w}" height="${c}" rx="${c / 2}" fill="#6f5a3c"/><rect x="2" y="${top + 3}" width="${w - 4}" height="${c - 6}" rx="${c / 2 - 3}" fill="#e9dcc0"/>`;
    const cx = (i) => (i - from) * c + c / 2;
    const cy = top + c / 2;
    for (let i = from; i <= to; i++) {
        if (INCOME_SPACES.includes(i)) html += buttonIcon(cx(i), cy, c * 0.3);
        else if (LEATHER_SPACES.includes(i)) html += `<rect x="${cx(i) - c * 0.22}" y="${cy - c * 0.22}" width="${c * 0.44}" height="${c * 0.44}" rx="1.5" fill="${LEATHER_COLOR}" stroke="#4d2f19" stroke-width="1"/>`;
        else html += `<circle cx="${cx(i)}" cy="${cy}" r="${c * 0.07}" fill="#b8a37c"/>`;
    }
    if (move) {
        const x1 = cx(move.from);
        const x2 = cx(move.to);
        html += `<path d="M${x1} ${top - 1} Q${(x1 + x2) / 2} ${-8} ${x2 - 3} ${top - 2}" fill="none" stroke="#2c2414" stroke-width="1.6"/><path d="M${x2 - 8} ${top - 6} L${x2 - 2} ${top - 1} L${x2 - 9} ${top + 1}" fill="none" stroke="#2c2414" stroke-width="1.6" stroke-linejoin="round"/>`;
    }
    for (const t of tokens) {
        html += `<circle cx="${cx(t.at)}" cy="${cy}" r="${c * 0.34}" fill="${PLAYER_COLORS[t.seat]}" stroke="${t.active ? '#2c2414' : '#fff'}" stroke-width="${t.active ? 2.4 : 1.5}"${t.ghost ? ' opacity=".4" stroke-dasharray="2 2"' : ''}/>`;
    }
    return `${html}</svg>`;
}

// 小さなキルト（empty：空きマス、bonus：金の枠で囲む正方形の大きさ）
function quilt(empty, bonus) {
    const c = 11;
    const size = QUILT_SIZE * c;
    const isEmpty = (x, y) => empty.some(([ex, ey]) => ex === x && ey === y);
    const block = (x, y) => (Math.floor((x + (Math.floor(y / 2) % 2)) / 3) * 7 + Math.floor(y / 2) * 5) % 33;
    let html = `<svg class="pic-quilt" viewBox="-1 -1 ${size + 2} ${size + 2}" width="${size + 2}" height="${size + 2}" aria-hidden="true"><rect x="-1" y="-1" width="${size + 2}" height="${size + 2}" rx="3" fill="#d9ccb0"/>`;
    let seams = '';
    for (let y = 0; y < QUILT_SIZE; y++) {
        for (let x = 0; x < QUILT_SIZE; x++) {
            if (isEmpty(x, y)) {
                html += `<rect class="q-empty" x="${x * c + 1}" y="${y * c + 1}" width="${c - 2}" height="${c - 2}" rx="1.5"/>`;
                continue;
            }
            const id = block(x, y);
            html += `<rect x="${x * c}" y="${y * c}" width="${c}" height="${c}" fill="${patchColor(id)}"/><rect x="${x * c}" y="${y * c}" width="${c}" height="${c}" fill="url(#${patchPattern(id)})"/>`;
            if (x + 1 < QUILT_SIZE && !isEmpty(x + 1, y) && block(x + 1, y) !== id) seams += `M${(x + 1) * c} ${y * c}v${c}`;
            if (y + 1 < QUILT_SIZE && !isEmpty(x, y + 1) && block(x, y + 1) !== id) seams += `M${x * c} ${(y + 1) * c}h${c}`;
        }
    }
    html += `<path d="${seams}" class="q-seam" stroke-width="1"/>`;
    if (bonus) html += `<rect x="0" y="0" width="${bonus * c}" height="${bonus * c}" fill="none" stroke="#f2c14e" stroke-width="2.5"/>`;
    return `${html}</svg>`;
}

const panel = (body, cls = '') => `<div class="pic-panel${cls ? ` ${cls}` : ''}">${body}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const dot = (seat) => `<span class="dot" style="background:${PLAYER_COLORS[seat]}"></span>`;

const SCENES = {
    // 手番：時間の盤で後ろにいる人
    who: () => `<div class="pic">${panel(track(12, 16, [{ seat: 0, at: 12, active: true }, { seat: 1, at: 15 }]))}${caption([
        `${dot(0)}後ろにいる人が手番`,
        '前に出るまで続けて動ける'
    ])}</div>`,

    // 買う：中立の駒の先の3枚から1枚
    buy: () => {
        const pick = 4;
        return `<div class="pic pic-stack">${panel(`<span class="needle" aria-hidden="true">▶</span>${card(9, 'dim')}${card(pick, 'picked')}${card(13, 'dim')}`)}${caption([
            `${BUTTON}${PATCHES[pick].cost} を払ってキルトに置き、駒が ${icon('time-icon')}${PATCHES[pick].time} マス進む`,
            `パッチのボタン（${PATCHES[pick].income}つ）は、あとで収入になる`
        ])}</div>`;
    },

    // 進む：相手の1マス先まで。進んだ数だけボタン
    advance: () => `<div class="pic">${panel(track(12, 16, [{ seat: 0, at: 12, ghost: true }, { seat: 1, at: 14 }, { seat: 0, at: 15, active: true }], { from: 12, to: 15 }))}${caption([
        '相手の1マス先まで進む',
        `3マス進んだ → ${BUTTON}<b>3</b>`
    ])}</div>`,

    // ボタンのマス：キルトのボタンの数だけ収入
    income: () => {
        const at = INCOME_SPACES[2];
        return `<div class="pic">${panel(`${track(at - 2, at + 2, [{ seat: 0, at: at - 2, ghost: true }, { seat: 0, at: at + 1, active: true }], { from: at - 2, to: at + 1 })}`)}${panel(`${shapeSvg(4, 9)}${shapeSvg(2, 9)}`, 'pic-col')}${caption([
            `${BUTTON}のマスを通ると、キルトのボタン（${PATCHES[4].income}+${PATCHES[2].income}）で <b>+${PATCHES[4].income + PATCHES[2].income}</b>`
        ])}</div>`;
    },

    // 革のパッチ：最初に通った人がもらい、すぐ置く
    leather: () => {
        const at = LEATHER_SPACES[0];
        return `<div class="pic">${panel(`${track(at - 2, at + 2, [{ seat: 1, at: at - 2, ghost: true }, { seat: 1, at: at + 1, active: true }], { from: at - 2, to: at + 1 })}<span class="pic-arrow" aria-hidden="true">→</span><svg width="16" height="16" aria-hidden="true"><rect x="1" y="1" width="14" height="14" rx="2" fill="${LEATHER_COLOR}" stroke="#4d2f19"/></svg>`)}${caption([
            '革のマスを最初に通った人が、1×1 のパッチをもらってすぐ置く'
        ])}</div>`;
    },

    // 得点：ボタン − 空きマス×2、7×7 で +7
    score: () => {
        const empty = [[8, 0], [7, 3], [8, 3], [8, 7], [2, 8], [5, 8]];
        const buttons = 22;
        return `<div class="pic">${panel(quilt(empty, BONUS_SIZE))}${caption([
            `${BUTTON}${buttons} − 空き${empty.length}×2`,
            `${BONUS_SIZE}×${BONUS_SIZE}（金の枠）がそろう <b>+${BONUS_POINTS}</b>`,
            `= <b>${buttons - empty.length * 2 + BONUS_POINTS}点</b>`
        ])}</div>`;
    }
};

// root の中の [data-pic] に図を描く
export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const draw = SCENES[node.dataset.pic];
        if (draw) node.innerHTML = draw();
    });
}
