/**
 * 遊び方の図：盤と同じ部品（マス・印刷の記号・タイル・手札・得点のチップ、art.js と盤のクラス）で、小さな場面を描く
 * index.html の [data-pic] の中に描く（docs/help-pictures.md）。得点の数え方は、前からの #help-diagram（ui.js）
 *   場面：lowest / turn / first / ingenious / swap / board
 */

import { hexPoints, symbolUse, symbolIcon, tileSvg } from './art.js';
import { COLOR_ORDER, HAND_SIZE, MAX_SCORE } from './colors.js';
import { CELLS, START_SYMBOLS, radiusFor } from './board.js';

// ui.js の S・H・center と同じ（平らな辺が上の六角）
const S = 10;
const H = Math.sqrt(3) * S;
const at = (q, r) => ({ x: 1.5 * S * q, y: H * (r + q / 2) });

// 盤の小さな切り取り。cells：[q, r, 'printed' 色 | null]、tiles：[[q1, r1], [q2, r2], [色1, 色2], 'ghost' | 'fresh' | '']
function snippet(cells, tiles, px) {
    const all = [...cells.map(([q, r]) => at(q, r)), ...tiles.flatMap(([a, b]) => [at(...a), at(...b)])];
    const minX = Math.min(...all.map(p => p.x)) - S - 1;
    const maxX = Math.max(...all.map(p => p.x)) + S + 1;
    const minY = Math.min(...all.map(p => p.y)) - H / 2 - 1;
    const maxY = Math.max(...all.map(p => p.y)) + H / 2 + 1;
    const g = ({ x, y }, body) => `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)})">${body}</g>`;
    const body = cells.map(([q, r, printed]) => printed
        ? g(at(q, r), `<polygon class="printed" points="${hexPoints(S * 0.96)}"/>${symbolUse(printed, 12)}`)
        : g(at(q, r), `<polygon class="cell" points="${hexPoints(S * 0.96)}"/>`)).join('')
        + tiles.map(([a, b, colors, cls]) => {
            const p = at(...a);
            const q = at(...b);
            const hexes = [p, q].map((pt, k) => g(pt, `<polygon class="tile-hex${cls === 'fresh' ? ' fresh' : ''}" points="${hexPoints(S * 0.96)}"/>${symbolUse(colors[k], 12)}`)).join('');
            return `<g class="${cls === 'ghost' ? 'ghost' : 'tile'}">${cls === 'ghost' ? '' : `<line class="bridge" x1="${p.x.toFixed(1)}" y1="${p.y.toFixed(1)}" x2="${q.x.toFixed(1)}" y2="${q.y.toFixed(1)}"/>`}${hexes}</g>`;
        }).join('');
    const w = maxX - minX;
    const h = maxY - minY;
    return `<svg class="pic-board" viewBox="${minX.toFixed(1)} ${minY.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)}" width="${px}" height="${(px * h / w).toFixed(1)}" aria-hidden="true">${body}</svg>`;
}

// 6色の得点のチップ（ui.js の renderScores と同じ並び。いちばん低い色に印）
const chips = (scores) => {
    const low = Math.min(...scores);
    return `<span class="chips">${COLOR_ORDER.map((c, i) => `<span class="chip${scores[i] === low ? ' low' : ''}">${symbolIcon(c)}<b>${scores[i]}</b></span>`).join('')}</span>`;
};
const hand = (list, pick = -1) => `<span class="pic-hand">${list.map((colors, i) => `<span class="pic-htile${i === pick ? ' sel' : ''}">${tileSvg(colors)}</span>`).join('')}</span>`;

const panel = (body, cls = '') => `<div class="pic-panel${cls ? ` ${cls}` : ''}">${body}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const sym = (c) => symbolIcon(c);

const SCENES = {
    // 最後は、いちばん低い色で比べる
    lowest: () => `<div class="pic pic-stack">${panel(`<div class="pic-row"><span class="pic-who">A</span>${chips([10, 12, 7, 15, 9, 11])}</div>
        <div class="pic-row"><span class="pic-who">B</span>${chips([18, 16, 5, 17, 14, 18])}</div>`, 'pic-col')}${caption([
        `いちばん低い色（下線）で比べる：A は ${sym('blue')}7、B は ${sym('blue')}5`,
        '→ ほかが高くても、<b>A の勝ち</b>'
    ])}</div>`,

    // 手番：手札から1枚を、空いたとなり合う2マスへ
    turn: () => {
        const list = [['red', 'blue'], ['green', 'green'], ['yellow', 'purple'], ['orange', 'red'], ['blue', 'yellow'], ['purple', 'green']];
        const board = snippet([[0, 0, null], [1, -1, null], [1, 0, null], [0, 1, null], [-1, 1, null], [-1, 0, null], [0, -1, null]],
            [[[0, 0], [1, 0], ['yellow', 'purple'], 'ghost']], 66);
        return `<div class="pic pic-stack">${panel(`${hand(list, 2)}${arrow}${board}`)}${caption([
            `手札${HAND_SIZE}枚から1枚を選び、空いたとなり合う2マスに置く（向きは自由）`
        ])}</div>`;
    },

    // 最初の手番：まだだれも置いていない印刷の記号のとなり
    first: () => `<div class="pic">${panel(snippet([[0, 0, 'purple'], [1, -1, null], [1, 0, null], [0, 1, null], [-1, 1, null], [-1, 0, null], [2, -1, null]],
        [[[1, 0], [2, -1], ['purple', 'red'], 'ghost']], 80))}${caption([
        `最初の手番は、印刷の記号${sym('purple')}のとなりに置く`,
        '（まだだれも置いていない記号）'
    ])}</div>`,

    // インジーニアス：18 に届いたら、もう1枚
    ingenious: () => {
        const cells = Array.from({ length: MAX_SCORE }, (_, i) => `<span class="pic-step${i >= 15 ? ' new' : ' on'}"></span>`).join('');
        return `<div class="pic pic-stack">${panel(`${sym('orange')}<span class="pic-track">${cells}</span><b class="pic-max">${MAX_SCORE}</b>`)}${caption([
            `${sym('orange')}が 15 → ${MAX_SCORE} に届いた（インジーニアス！）`,
            '→ 補充の前に、<b>もう1枚置ける</b>'
        ])}</div>`;
    },

    // 取り替え：いちばん低い色の記号が手札にない
    swap: () => {
        const list = [['red', 'blue'], ['green', 'red'], ['blue', 'purple'], ['orange', 'orange'], ['red', 'purple'], ['green', 'blue']];
        return `<div class="pic pic-stack">${panel(`${chips([8, 6, 9, 7, 3, 10])}`)}${panel(hand(list))}${caption([
            `いちばん低いのは${sym('yellow')}（3）。手札に${sym('yellow')}が1枚もない`,
            '→ 補充の前に、手札を全部取り替えられる'
        ])}</div>`;
    },

    // 人数と盤：2人は内側、3人は外の1列まで、4人は全部
    board: () => {
        const r2 = radiusFor(2);
        const r3 = radiusFor(3);
        const body = CELLS.map(({ q, r, ring }) => {
            const { x, y } = at(q, r);
            const cls = ring <= r2 ? 'cell' : ring <= r3 ? 'cell pic-ring3' : 'cell pic-ring4';
            const printed = [...START_SYMBOLS].find(([c]) => CELLS[c].q === q && CELLS[c].r === r);
            const inner = printed ? `<polygon class="printed" points="${hexPoints(S * 0.96)}"/>${symbolUse(printed[1], 12)}` : `<polygon class="${cls}" points="${hexPoints(S * 0.96)}"/>`;
            return `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)})">${inner}</g>`;
        }).join('');
        const R = radiusFor(4);
        const w = 1.5 * S * R * 2 + 2 * S + 2;
        const h = H * (R * 2 + 1) + 2;
        return `<div class="pic">${panel(`<svg class="pic-board" viewBox="${(-w / 2).toFixed(1)} ${(-h / 2).toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)}" width="120" height="${(120 * h / w).toFixed(1)}" aria-hidden="true">${body}</svg>`)}${caption([
            '<span class="pic-key k2"></span>白：2人',
            '<span class="pic-key k3"></span>外の1列まで：3人',
            '<span class="pic-key k4"></span>全部：4人'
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

