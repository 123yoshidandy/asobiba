/**
 * 遊び方の図。ゲームの画面と同じ牌（art.js）で、小さな盤を描く
 * 線は、ルールの関数（game.js の findPath・turnsOf）で引く。つなげるか・何回曲がるかは、手で決めない
 *
 * 場面：goal（同じ絵柄を線でつなぐ）・turns（曲がり0・1・2回）・outside（盤の外側を通る）・blocked（つなげない）
 *       shuffle（並べ替えのボタン）・size（盤の大きさの表）
 */

import { findPath, turnsOf, SIZES, SIZE_IDS } from './game.js';
import { tileHtml } from './art.js';

const noted = (html, note) => `<div class="pic-card">${html}<span class="pic-note">${note}</span></div>`;

/**
 * 小さな盤。rows は、牌の絵柄（0 以上）か、空き（-1）の並び。pair の2枚（[行, 列] を2つ）を線でつなぐ
 * つなげなければ、線は引かず null を返す（呼ぶ側が、つなげない図として使う）
 */
function miniBoard(rows, pair) {
    const cols = rows[0].length;
    const tiles = rows.flat();
    const [a, b] = pair.map(([r, c]) => r * cols + c);
    const path = findPath({ cols, rows: rows.length, tiles }, a, b);
    const cw = 30;
    const ch = 34;
    const W = (cols + 1) * cw;
    const H = (rows.length + 1) * ch;
    const x0 = cw / 2;
    const y0 = ch / 2;
    const cells = tiles.map((kind, cell) => (kind < 0 ? '' : `<span class="mini-cell${cell === a || cell === b ? ' pic-on' : ''}" style="left:${x0 + (cell % cols) * cw}px;top:${y0 + Math.floor(cell / cols) * ch}px">${tileHtml(kind)}</span>`)).join('');
    const line = path ? `<svg class="mini-path" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true"><polyline points="${path.map(({ r, c }) => `${x0 + (c + 0.5) * cw},${y0 + (r + 0.5) * ch}`).join(' ')}"/></svg>` : '';
    return { path, html: `<div class="mini" style="width:${W}px;height:${H}px">${cells}${line}</div>` };
}

const APPLE = 0;
const STAR = 12;
const HEART = 13;
const FLOWER = 19;

const SCENES = {
    goal: () => `${miniBoard([[APPLE, -1, -1, APPLE]], [[0, 0], [0, 3]]).html}
        <div class="pic-cap">同じ絵柄の2枚を、<b>線でつなぐ</b>と消えます。</div>`,

    turns: () => {
        const straight = miniBoard([[APPLE, -1, -1, -1, APPLE]], [[0, 0], [0, 4]]);
        const one = miniBoard([[APPLE, -1, -1], [-1, STAR, -1], [-1, -1, APPLE]], [[0, 0], [2, 2]]);
        const two = miniBoard([[APPLE, -1, HEART, -1], [-1, -1, -1, -1], [-1, -1, STAR, APPLE]], [[0, 0], [2, 3]]);
        return `${noted(straight.html, `まっすぐ（${turnsOf(straight.path)}回）`)}${noted(one.html, `${turnsOf(one.path)}回曲がる`)}${noted(two.html, `${turnsOf(two.path)}回曲がる`)}
            <div class="pic-cap">曲がりは<b>2回まで</b>。線は、空いたマスだけを通ります。</div>`;
    },

    outside: () => {
        const board = miniBoard([[APPLE, STAR, APPLE], [HEART, FLOWER, STAR], [FLOWER, HEART, STAR]], [[0, 0], [0, 2]]);
        return `${board.html}<div class="pic-cap">間に牌があっても、<b>盤の外側</b>をまわれば、つなげます（これは2回曲がる）。</div>`;
    },

    blocked: () => {
        const board = miniBoard([[APPLE, STAR, HEART], [FLOWER, STAR, HEART], [FLOWER, HEART, APPLE]], [[0, 0], [2, 2]]);
        return `${board.html}<div class="pic-card"><span class="pic-mark ng">✕ つなげない</span></div>
            <div class="pic-cap">この2枚は、外側をまわっても、3回以上曲がらないと届きません。</div>`;
    },

    shuffle: () => `<span class="pic-chip">並べ替え <b>3</b></span>
        <div class="pic-cap">つなげられるペアがなくなったら、残りの牌を<b>必ず消し切れる並び</b>に置き直します。回数には限りがあります。</div>`,

    size: () => `<table class="pic-table">
        <tr><th>盤</th>${SIZE_IDS.map(id => `<th>${SIZES[id].label}</th>`).join('')}</tr>
        <tr><th>マス</th>${SIZE_IDS.map(id => `<td>${SIZES[id].cols}×${SIZES[id].rows}</td>`).join('')}</tr>
        <tr><th>牌</th>${SIZE_IDS.map(id => `<td>${SIZES[id].cols * SIZES[id].rows}枚</td>`).join('')}</tr>
        <tr><th>絵柄</th>${SIZE_IDS.map(id => `<td>${SIZES[id].kinds}種類</td>`).join('')}</tr>
    </table>`
};

// [data-pic] の中身を入れる（起動のときに1回）
export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(el => {
        const scene = SCENES[el.dataset.pic];
        if (!scene) return;
        el.className = 'pic';
        el.innerHTML = scene();
    });
}
