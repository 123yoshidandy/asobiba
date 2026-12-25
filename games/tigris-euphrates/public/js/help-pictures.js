/**
 * 遊び方の図：盤と同じ部品（陸と川のマス・文明タイル・指導者・記念碑・宝物）で、小さな場面を描く（docs/help-pictures.md）
 * 盤の1マスは 10×10 の座標（art.js と同じ）。場面ごとに数マスの盤を組み立てる
 * 遊び方は ui.js の renderHelp() の文字列なので、pic(名前) が HTML の文字列を返し、その中に直接入れる
 *   場面：place / river / leader / revolt / war / monument / score
 */

import { tileShape, leaderShape, monumentShape, treasureShape, tileSvg, treasureSvg } from './art.js';
import { COLORS, COLOR_INFO, DYNASTIES } from './data.js';

const U = 10; // 1マス（art.js と同じ座標）
const PX = 2.6; // 1 を何 px で描くか（1マス 26px）
const ME = 0; // 図の中の自分（金の縁）
const OTHER = 1; // 図の中の相手（白の縁）
const dyn = (seat) => DYNASTIES[seat].key;

// 盤の一部。w×h マス、river：川のマス [x, y]、items：[{ at: [x, y], tile, leader: [色, 席], mon: [色, 色], treasure, hl（金の枠）, ng（✕）, num（数字）}]
function board(w, h, river, items) {
    const isRiver = (x, y) => river.some(([rx, ry]) => rx === x && ry === y);
    let body = '';
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) body += `<rect class="${isRiver(x, y) ? 'river' : 'land'}" x="${x * U}" y="${y * U}" width="${U}" height="${U}"/>`;
    }
    items.forEach(({ at: [x, y], tile, leader, mon, treasure, hl, ng, num }) => {
        const px = x * U;
        const py = y * U;
        if (tile) body += tileShape(tile, px, py);
        if (treasure) body += treasureShape(px, py);
        if (leader) body += leaderShape(leader[0], leader[1], dyn(leader[1]), px, py);
        if (mon) body += monumentShape(mon, px, py);
        if (hl) body += `<rect class="pic-hl" x="${px + 0.6}" y="${py + 0.6}" width="${U - 1.2}" height="${U - 1.2}" rx="1.4"/>`;
        if (ng) body += `<g class="pic-ng"><circle cx="${px + 5}" cy="${py + 5}" r="3.4"/><path d="M${px + 3.5} ${py + 3.5}l3 3M${px + 6.5} ${py + 3.5}l-3 3"/></g>`;
        if (num !== undefined) body += `<g class="pic-num"><circle cx="${px + 8.4}" cy="${py + 1.6}" r="2.2"/><text x="${px + 8.4}" y="${py + 2.7}" text-anchor="middle">${num}</text></g>`;
    });
    return `<svg class="pic-board" viewBox="-1 -1 ${w * U + 2} ${h * U + 2}" width="${Math.round((w * U + 2) * PX)}" height="${Math.round((h * U + 2) * PX)}" aria-hidden="true"><rect class="frame" x="-1" y="-1" width="${w * U + 2}" height="${h * U + 2}" rx="1.5"/>${body}</svg>`;
}

const tile = (c) => tileSvg(c);
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const row = (body, extra = '') => `<div class="pic${extra ? ` ${extra}` : ''}">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const RIVER_COL = (x, h) => Array.from({ length: h }, (_, y) => [x, y]);

const SCENES = {
    // タイルを置く：同じ色の指導者の持ち主が1点。いなければ王の持ち主
    place: () => row(`${board(4, 3, RIVER_COL(3, 3), [
        { at: [1, 1], tile: 'red' },
        { at: [0, 1], leader: ['black', ME] },
        { at: [1, 0], leader: ['blue', OTHER] },
        { at: [2, 1], tile: 'black' },
        { at: [3, 1], tile: 'blue', hl: true },
        { at: [1, 2], tile: 'green', hl: true }
    ])}${caption([
        `${tile('blue')}を置く ${arrow} 青の${COLOR_INFO.blue.leader}の持ち主（白の縁）が青1点`,
        `${tile('green')}を置く ${arrow} ${COLOR_INFO.green.leader}がいないので、${COLOR_INFO.black.leader}の持ち主（金の縁）が緑1点`
    ])}`),

    // 農地（青）は川だけ、ほかは陸だけ
    river: () => row(`${board(4, 1, [[2, 0], [3, 0]], [
        { at: [0, 0], tile: 'blue', ng: true },
        { at: [1, 0], tile: 'green' },
        { at: [2, 0], tile: 'blue' },
        { at: [3, 0], tile: 'red', ng: true }
    ])}${caption([`${tile('blue')}${COLOR_INFO.blue.tile}は川（水色）だけ、ほかは陸だけ`])}`, 'pic-stack'),

    // 指導者は神殿のとなりに。2つの王国をつなぐ場所は不可
    leader: () => row(`${board(5, 3, [], [
        { at: [1, 1], tile: 'red' },
        { at: [1, 0], hl: true },
        { at: [0, 1], hl: true },
        { at: [1, 2], hl: true },
        { at: [2, 1], ng: true },
        { at: [3, 1], tile: 'red' },
        { at: [4, 1], leader: ['black', OTHER] }
    ])}${caption([
        `${tile('red')}${COLOR_INFO.red.tile}のとなり（金の枠）に置ける`,
        '2つの王国をつなぐ場所（✕）には置けない'
    ])}`),

    // 内乱：となりの神殿の数＋手札の神殿。同点は守る側
    revolt: () => row(`${board(5, 2, [], [
        { at: [0, 0], tile: 'red' },
        { at: [1, 1], tile: 'red' },
        { at: [1, 0], leader: ['black', OTHER], num: 2 },
        { at: [2, 0], tile: 'black' },
        { at: [3, 0], leader: ['black', ME], num: 1, hl: true },
        { at: [4, 0], tile: 'red' }
    ])}${caption([
        `同じ王国に${COLOR_INFO.black.leader}が2人 ${arrow} 内乱`,
        `攻める（金の縁）1 + 手札の${tile('red')}1 = <strong>2</strong>`,
        `守る（白の縁）<strong>2</strong> ${arrow} 同点は守る側の勝ち`
    ])}`),

    // 外乱：タイルで2つの王国をつなぐと、同じ色の指導者どうしで争う
    war: () => row(`${board(5, 2, [], [
        { at: [0, 0], tile: 'red' },
        { at: [1, 0], leader: ['green', ME] },
        { at: [0, 1], tile: 'green' },
        { at: [1, 1], tile: 'green' },
        { at: [2, 0], tile: 'black', hl: true },
        { at: [3, 0], leader: ['green', OTHER] },
        { at: [4, 0], tile: 'red' },
        { at: [4, 1], tile: 'green' }
    ])}${caption([
        `金の枠のタイルで2つの王国がつながる ${arrow} ${COLOR_INFO.green.leader}どうしの外乱`,
        `自分の側の${tile('green')}の数：左 <strong>2</strong>、右 <strong>1</strong>（＋手札の${tile('green')}）`,
        `左が勝てば、右の${COLOR_INFO.green.leader}と${tile('green')}1枚を除いて <strong>1 + 1 = 2点</strong>`
    ])}`, 'pic-stack'),

    // 記念碑：同じ色が2×2にそろったら
    monument: () => row(`${board(2, 2, [], [
        { at: [0, 0], tile: 'red' }, { at: [1, 0], tile: 'red' }, { at: [0, 1], tile: 'red' }, { at: [1, 1], tile: 'red' }
    ])}${arrow}${board(2, 2, [], [{ at: [0, 0], mon: ['red', 'blue'] }])}${caption([
        '同じ色が2×2にそろう → 記念碑を建てられる',
        '手番の終わりに、自分の指導者（記念碑の色）が王国にいれば1点'
    ])}`),

    // 最後の点：いちばん低い色で比べる。宝物は好きな色に足す
    score: () => {
        const pts = { black: 5, red: 7, blue: 3, green: 6 };
        const treasure = 2;
        const after = { ...pts, blue: pts.blue + treasure };
        const low = Math.min(...COLORS.map(c => after[c]));
        return row(`<div class="pic-score">${COLORS.map(c => `<span>${tile(c)}<b>${pts[c]}</b>${c === 'blue' ? `<i>+${treasure}</i>` : ''}</span>`).join('')}<span>${treasureSvg()}<b>${treasure}</b></span></div>${caption([
            `宝物${treasure}つを${COLOR_INFO.blue.name}に足す ${arrow} ${COLOR_INFO.blue.name} ${after.blue}`,
            `いちばん低い色 ${arrow} <strong>${low}点</strong> で比べる`
        ])}`, 'pic-stack');
    }
};

export const pic = (name) => SCENES[name]();
