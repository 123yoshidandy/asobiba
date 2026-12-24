/**
 * 盤・駒・賽の絵（すべて自作の SVG）
 * 盤は縦長の 3列×8段。中の列が共通の道で、手前（見る人）の道は右の列。観戦では先手側でなく席0を右にする
 * 右の列の道：2段目のすき間（4段目）から出て下へ → 中の列を上へ → 右の列の上の2マス → すき間（3段目）で上がり
 */

import { ROSETTES, START, DONE, SHARED_FROM, SHARED_TO } from './rules.js';

export const PIECE_NAMES = ['青', '白'];

// 位置 pos の駒がある所（マスの左上）。side は 2（右の列）か 0（左の列）
export function cellOf(pos, side) {
    if (pos === START) return [side, 3];
    if (pos === DONE) return [side, 2];
    if (pos >= SHARED_FROM && pos <= SHARED_TO) return [1, 7 - (pos - SHARED_FROM)];
    return pos <= 4 ? [side, 4 + pos - 1] : [side, pos - 13];
}

export const sideOf = (seat, viewer) => (seat === (viewer ?? 0) ? 2 : 0);
const centerOf = (pos, side) => cellOf(pos, side).map(v => v + 0.5);

const flower = (cx, cy) => `<g class="rosette" transform="translate(${cx} ${cy})">${Array.from({ length: 8 }, (_, i) => `<ellipse rx=".09" ry=".17" cy="-.2" transform="rotate(${i * 45})"/>`).join('')}<circle r=".1"/></g>`;

const square = (x, y, rosette, extra = '') => `<rect class="sq ${extra}" x="${x + 0.04}" y="${y + 0.04}" width=".92" height=".92" rx=".1"/>${rosette ? flower(x + 0.5, y + 0.5) : `<circle class="sq-dot" cx="${x + 0.5}" cy="${y + 0.5}" r=".07"/>`}`;

function boardCells() {
    let out = '';
    for (const side of [0, 2]) {
        for (const pos of [1, 2, 3, 4, 13, 14]) {
            const [x, y] = cellOf(pos, side);
            out += square(x, y, ROSETTES.includes(pos), 'own');
        }
    }
    for (let pos = SHARED_FROM; pos <= SHARED_TO; pos++) {
        const [x, y] = cellOf(pos, 2);
        out += square(x, y, ROSETTES.includes(pos), 'shared');
    }
    return out;
}

// 自分の道（出る所 → 上がる所）を点線と矢印で示す
function pathSvg() {
    const points = [];
    for (let pos = START; pos <= DONE; pos++) points.push(centerOf(pos, 2));
    const line = points.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x} ${y}`).join(' ');
    const arrows = points.slice(1).map(([x, y], i) => {
        const [px, py] = points[i];
        const angle = Math.atan2(y - py, x - px) * 180 / Math.PI;
        return `<path class="arrow" d="M-.07 -.1 L.07 0 L-.07 .1" transform="translate(${(x + px) / 2} ${(y + py) / 2}) rotate(${angle})"/>`;
    }).join('');
    return `<g class="path-guide" aria-hidden="true"><path class="path-line" d="${line}"/>${arrows}</g>`;
}

export function pieceMarkup(seat, r = 0.33) {
    const mark = seat === 0
        ? [[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, y]) => `<circle class="mk" cx="${x * r * 0.4}" cy="${y * r * 0.4}" r="${r * 0.14}"/>`).join('')
        : `<path class="mk" d="M0 ${-r * 0.55} L${r * 0.45} 0 L0 ${r * 0.55} L${-r * 0.45} 0Z"/>`;
    return `<circle class="tok-shadow" cy=".05" r="${r}"/><circle class="tok-body" r="${r}"/>${mark}`;
}

export const tokenSvg = (seat, size = 20) => `<svg class="tok-icon p${seat}" viewBox="-.4 -.4 .8 .8" width="${size}" height="${size}" aria-hidden="true">${pieceMarkup(seat)}</svg>`;

// 盤の中身を作る
// movable: 動かせる駒 [{ piece, from, to, capture }]（見る人の番のとき）。trail: 直前の手 { seat, from, to }。recommended: 駒の番号
export function boardMarkup({ players, viewer = 0, movable = [], trail = null, recommended = null, guide = true }) {
    let out = boardCells();
    if (guide) out += pathSvg();
    if (trail) {
        for (const [cls, pos] of [['from', trail.from], ['to', trail.to]]) {
            const [x, y] = cellOf(pos, sideOf(trail.seat, viewer));
            out += `<rect class="trail ${cls}" x="${x + 0.09}" y="${y + 0.09}" width=".82" height=".82" rx=".1"/>`;
        }
    }
    const mine = viewer ?? 0;
    players.forEach((p, seat) => {
        const side = sideOf(seat, viewer);
        // 出していない駒と上がった駒は、まとめて1つと数
        const stacks = new Map();
        p.pieces.forEach((pos, piece) => {
            if (!stacks.has(pos)) stacks.set(pos, []);
            stacks.get(pos).push(piece);
        });
        for (const pos of [START, DONE]) {
            const [cx, cy] = centerOf(pos, side);
            out += `<text class="off-label" x="${cx}" y="${cy - 0.3}">${pos === START ? '出る' : 'あがり'}</text>`;
        }
        for (const [pos, pieces] of stacks) {
            const [cx, cy] = centerOf(pos, side);
            const off = pos === START || pos === DONE;
            const move = seat === mine ? movable.find(m => m.from === pos) : null;
            const piece = move ? move.piece : pieces[0];
            const cls = ['pc', `p${seat}`, move ? 'movable' : '', recommended !== null && move && move.piece === recommended ? 'recommended' : ''].join(' ');
            const count = off ? `<text class="count" y=".43">×${pieces.length}</text>` : '';
            out += `<g class="${cls}" data-seat="${seat}" data-piece="${piece}" data-pos="${pos}" transform="translate(${cx} ${off ? cy + 0.02 : cy})"${move ? ` role="button" aria-label="${pos === START ? '新しい駒を出す' : `${pos}マス目の駒を動かす`}"` : ''}><g class="pc-in"><circle class="pc-pulse" r=".41"/>${pieceMarkup(seat, off ? 0.24 : 0.33)}${count}</g></g>`;
        }
    });
    // 行き先の印
    for (const m of movable) {
        const [x, y] = centerOf(m.to, sideOf(mine, viewer));
        out += `<g class="ghost ${m.capture ? 'capture' : ''}" data-piece="${m.piece}" transform="translate(${x} ${y})" role="button" aria-label="${m.to === DONE ? '上がる' : `${m.to}マス目へ動かす`}"><circle r=".4"/>${m.capture ? '<text y=".12">取</text>' : ''}</g>`;
    }
    return out;
}

export const VIEW_BOX = '-.06 -.06 3.12 8.12';

export function boardSvg(options, { width = 96, horizontal = false } = {}) {
    const body = boardMarkup(options);
    return horizontal
        ? `<svg class="board-svg" viewBox="-.06 -.06 8.12 3.12" width="${width}" height="${width * 3.12 / 8.12}" aria-hidden="true"><g transform="translate(8 0) rotate(90)">${body}</g></svg>`
        : `<svg class="board-svg" viewBox="${VIEW_BOX}" width="${width}" height="${width * 8.12 / 3.12}" aria-hidden="true">${body}</svg>`;
}

// 四面体の賽4つ。白い角が上の賽は 1
export function diceSvg(dice, size = 68, cls = '') {
    const one = (up, i) => {
        const x = (i % 2) * 34 + 2;
        const y = Math.floor(i / 2) * 34 + 2;
        return `<g transform="translate(${x} ${y})"><path class="tetra" d="M16 2 L31 29 L1 29Z"/><path class="tetra-edge" d="M16 2 L16 20 L1 29 M16 20 L31 29"/>${up ? '<path class="tip" d="M16 2 L22.5 14 L16 17 L9.5 14Z"/>' : ''}</g>`;
    };
    const list = dice ?? [0, 0, 0, 0];
    const label = dice ? `賽の目 ${dice.reduce((a, b) => a + b, 0)}` : '賽';
    return `<svg class="dice-svg ${cls}" viewBox="0 0 70 70" width="${size}" height="${size}" role="img" aria-label="${label}">${list.map(one).join('')}</svg>`;
}
