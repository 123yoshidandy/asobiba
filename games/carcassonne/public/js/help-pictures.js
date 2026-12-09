/**
 * 遊び方の図：盤面と同じタイルとコマ（tile-art.js の symbol を use で使う）で、小さな場面を描く
 * help.js の文字列に ${pic('…')} で入れる（docs/help-pictures.md）
 *   場面：match / meeple / taken / road / city / cloister / farm
 */

import { tileUse, meepleUse, PLAYER_COLOR_NAMES } from './tile-art.js';
import { regionPoints } from './board.js';

const RED = 0, BLUE = 1;
const TILE_PX = 44; // 図の中のタイル1枚の大きさ（px）

// 小さな盤面。tiles：[x, y, 種類, 向き, コマ [席, x, y, 寝かせる]]、fresh：今置いたタイル [x, y]（金の枠）
function board(tiles, { w, h, fresh, marks = '' }) {
    const body = tiles.map(([x, y, type, rot, meeple]) => {
        const m = meeple ? meepleUse(x * 100 + meeple[1], y * 100 + meeple[2], meeple[0], { size: 32, lying: meeple[3] }) : '';
        return tileUse(type, rot, x, y) + m;
    }).join('');
    const frame = fresh ? `<rect x="${fresh[0] * 100 + 3}" y="${fresh[1] * 100 + 3}" width="94" height="94" class="pic-fresh"/>` : '';
    return `<svg class="pic-board" viewBox="-4 -4 ${w * 100 + 8} ${h * 100 + 8}" width="${w * TILE_PX + 8}" height="${h * TILE_PX + 8}" aria-hidden="true">${body}${frame}${marks}</svg>`;
}

// 2枚の境目（x=100, y=50）に出す ○ と ✕（help.js の前の図と同じ印）
const OK_MARK = '<circle cx="100" cy="50" r="15" class="ok-mark"/>';
const NG_MARK = '<path d="M89 39l22 22M111 39 89 61" class="ng-mark"/>';

const panel = (body, note = '') => `<div class="pic-panel">${body}${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const NG = '<span class="pic-tag ng">✕ 置けない</span>';
const OK = '<span class="pic-tag ok">○ 置ける</span>';

// 得点はゲームの計算（regionPoints）から引く
const points = (region) => regionPoints(region);

const SCENES = {
    // 辺の絵がすべてつながるように置く（○）／道と都市はつながらない（✕）
    match: () => `<div class="pic">
        ${panel(board([[0, 0, 'D', 0], [1, 0, 'V', 0]], { w: 2, h: 1, fresh: [1, 0], marks: OK_MARK }), OK)}
        ${panel(board([[0, 0, 'D', 0], [1, 0, 'E', 3]], { w: 2, h: 1, fresh: [1, 0], marks: NG_MARK }), NG)}
        ${caption(['道は道へ、都市は都市へ、草原は草原へ', '道と都市はつながらない'])}</div>`,

    // 置いたタイルの上に、コマを1つ置ける
    meeple: () => `<div class="pic">${panel(board([[0, 0, 'D', 0], [1, 0, 'V', 0, [RED, 36, 64]]], { w: 2, h: 1, fresh: [1, 0] }), '置いたタイルの道に')}${caption([
        '今置いたタイルの上だけに、コマを1つ',
        '道・都市・修道院・草原のどれか'
    ])}</div>`,

    // つながった先に誰かのコマがいる道には置けない
    taken: () => `<div class="pic">${panel(board([[0, 0, 'D', 0, [BLUE, 26, 50]], [1, 0, 'V', 0]], { w: 2, h: 1, fresh: [1, 0], marks: '<path d="M125 53l22 22M147 53 125 75" class="ng-mark"/>' }), NG)}${caption([
        `つながった道に${PLAYER_COLOR_NAMES[BLUE]}のコマがいる`,
        '→ この道には置けない（都市や草原なら置ける）'
    ])}</div>`,

    // 道：両端が止まると完成。1枚1点
    road: () => `<div class="pic">${panel(board([[0, 0, 'W', 0], [1, 0, 'D', 0, [RED, 74, 50]], [2, 0, 'W', 0]], { w: 3, h: 1, fresh: [2, 0] }))}${caption([
        '両端が交差点で止まって完成',
        `3枚 → <b>${points({ kind: 'road', cells: { size: 3 } })}点</b>、コマは手元へ`
    ])}</div>`,

    // 都市：壁で閉じると完成。1枚2点＋紋章2点
    city: () => `<div class="pic">${panel(board([[0, 0, 'E', 1], [1, 0, 'F', 0, [RED, 50, 64]], [2, 0, 'E', 3]], { w: 3, h: 1, fresh: [2, 0] }))}${caption([
        '壁で閉じて完成',
        `3枚＋紋章1つ → <b>${points({ kind: 'city', complete: true, cells: { size: 3 }, shields: 1 })}点</b>`
    ])}</div>`,

    // 修道院：周りの8マスが埋まると完成
    cloister: () => `<div class="pic">${panel(board([
        [0, 0, 'E', 0], [1, 0, 'E', 0], [2, 0, 'E', 0],
        [0, 1, 'E', 3], [1, 1, 'B', 0, [RED, 50, 48]], [2, 1, 'E', 1],
        [0, 2, 'E', 2], [1, 2, 'E', 2], [2, 2, 'E', 2]
    ], { w: 3, h: 3, fresh: [2, 2] }))}${caption([
        '周りの8マスが埋まって完成',
        `→ <b>${points({ kind: 'monastery', complete: true })}点</b>`,
        `途中なら終了時に 1点＋周り1枚1点`
    ])}</div>`,

    // 草原：寝かせて置き、終了時に完成した都市1つにつき3点
    farm: () => `<div class="pic">${panel(board([[0, 0, 'E', 2], [0, 1, 'D', 0, [BLUE, 24, 33, true]]], { w: 1, h: 2 }), '農夫')}${caption([
        '草原のコマは寝かせて置き、終了時まで戻らない',
        `接する完成した都市1つで <b>${regionPoints({ kind: 'field' }, { completedCities: 1 })}点</b>`
    ])}</div>`
};

export const pic = (name) => SCENES[name]();
