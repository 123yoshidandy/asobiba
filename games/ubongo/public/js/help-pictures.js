/**
 * 遊び方の図：画面と同じ部品（盤面の色・ピースの形 orient と色 PIECE_COLORS・宝石の #gem-*・宝石の列 .gem-row とコマ .pawn）で、小さな場面を描く
 * index.html の [data-pic] の中に描く（docs/help-pictures.md）
 *   場面：solve / turn / gems / win
 */

import { orient, PIECE_COLORS } from './pieces.js';
import { COLOR_NAMES } from './game.js';

const S = 22; // 1マスの px

// マスの並び。cells：[x, y, 色]（色が null なら盤面の空きマス）
function cellsSvg(cells) {
    const w = Math.max(...cells.map(([x]) => x)) + 1, h = Math.max(...cells.map(([, y]) => y)) + 1;
    const rects = cells.map(([x, y, color]) => color
        ? `<rect x="${x * S + 1}" y="${y * S + 1}" width="${S - 2}" height="${S - 2}" rx="4" fill="${color}" stroke="rgba(0,0,0,.35)"/>`
        : `<rect x="${x * S}" y="${y * S}" width="${S}" height="${S}" class="pic-slot"/>`).join('');
    return `<svg viewBox="-1 -1 ${w * S + 2} ${h * S + 2}" width="${w * S + 2}" height="${h * S + 2}" aria-hidden="true">${rects}</svg>`;
}
const piece = (id, rot = 0, flip = 0) => cellsSvg(orient(id, rot, flip).map(([x, y]) => [x, y, PIECE_COLORS[id]]));
const gem = (color, cls = '') => `<svg class="gem ${cls}" aria-hidden="true"><use href="#gem-${color}"/></svg>`;

const panel = (body, cls = '') => `<div class="pic-panel${cls}">${body}</div>`;
const labeled = (body, note) => `<span class="pic-labeled">${body}<span class="pic-note">${note}</span></span>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(r => `<div>${r}</div>`).join('')}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';

// 解いた形：O4・T4・I3 の3つで 11 マス
const SOLVED = [
    ['O4', 0, 0], ['O4', 1, 0], ['O4', 0, 1], ['O4', 1, 1],
    ['T4', 3, 0], ['T4', 2, 1], ['T4', 3, 1], ['T4', 3, 2],
    ['I3', 0, 2], ['I3', 1, 2], ['I3', 2, 2]
];

const SCENES = {
    // 盤面の形を、決まったピースですき間なく埋める
    solve: () => `<div class="pic">${panel(
        labeled(cellsSvg(SOLVED.map(([, x, y]) => [x, y, null])), '盤面の形') + arrow +
        labeled(cellsSvg(SOLVED.map(([id, x, y]) => [x, y, PIECE_COLORS[id]])), '3つで埋めた'))}${caption([
        'ダイスで決まったピース<b>全部</b>で、形を<b>すき間なく</b>埋める'
    ])}</div>`,

    // タップで右に回す。2回タップか「反転」で裏返す
    turn: () => `<div class="pic">${panel(
        labeled(piece('L4'), '元') + arrow + labeled(piece('L4', 1), 'タップ') + arrow + labeled(piece('L4', 0, 1), '2回タップ'))}${caption([
        '<b>タップ</b>で右に回す',
        '<b>2回タップ</b>か「反転」で裏返す'
    ])}</div>`,

    // 宝石：1位は3列まで進み、止まった列の手前から2個取る
    gems: () => {
        const rows = [['ruby', 'amber', 'pearl'], ['emerald', 'sapphire', 'ruby'], ['amethyst', 'ruby', 'emerald'], ['sapphire', 'amber', 'amethyst']];
        const list = rows.map((gems, i) => `<span class="gem-row${i === 3 ? ' can' : ''}">
            <span class="row-no">${i + 1}</span><span class="row-pawns">${i === 3 ? '<span class="pawn" style="background:#3f7fbf"></span>' : i === 0 ? '<span class="pawn pic-from"></span>' : ''}</span>
            <span class="row-gems">${gems.map((c, j) => gem(c, j < 2 ? 'front' : '')).join('')}</span></span>`).join('');
        return `<div class="pic">${panel(`<span class="gem-board pic-gems">${list}</span>`)}${caption([
            '1位は<b>3列</b>まで、2位は2列、3位は1列まで進める',
            '止まった列の<b>手前の2個</b>を取る'
        ])}</div>`;
    },

    // 勝ち：1色をいちばん多く。同じなら2番目に多い色で比べる
    win: () => {
        const counts = (list) => list.map(([c, n]) => `<span class="gem-count">${gem(c, 'small')}${n}</span>`).join('');
        return `<div class="pic">${panel(
            `<span class="pic-score">A ${counts([['ruby', 4], ['sapphire', 2]])}</span><span class="pic-score win">B ${counts([['ruby', 4], ['emerald', 3]])}</span>`, ' pic-col')}${caption([
            `どちらも${COLOR_NAMES.ruby}が4個で同じ`,
            '→ 2番目に多い色で比べて <b>B の勝ち</b>'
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
