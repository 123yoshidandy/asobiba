/**
 * 遊び方の図：盤と同じ部品（升の .cell.light / .dark・駒の pieceSvg・動ける升の .dot / .ring・選んだ駒・直前の手・チェックの印）で、盤の一部の場面を描く
 * ui.js の renderHelp の文字列に ${pic('knight')} の形で入れる（docs/help-pictures.md）
 *   場面：mate / knight / pawn / castle / passant / promote / race / progressive
 */

import { pieceSvg } from './art.js';

// 盤の一部。rows の1文字が1升（FEN の駒の文字・. 空き）。marks：{ dot, ring, sel, last, check } に [x, y] の一覧。odd：左上の升を暗い色にする
function board(rows, { dot = [], ring = [], sel = [], last = [], check = [], odd = false } = {}) {
    const has = (list, x, y) => list.some(([px, py]) => px === x && py === y);
    const w = rows[0].length;
    const cells = rows.flatMap((row, y) => [...row].map((ch, x) => {
        const dark = (x + y + (odd ? 1 : 0)) % 2 === 1;
        const cls = ['cell', dark ? 'dark' : 'light', has(sel, x, y) ? 'selected' : '', has(last, x, y) ? 'last' : '', has(check, x, y) ? 'check' : ''].filter(Boolean).join(' ');
        const piece = ch === '.' ? '' : `<span class="pc">${pieceSvg(ch)}</span>`;
        const mark = has(dot, x, y) ? '<span class="dot"></span>' : has(ring, x, y) ? '<span class="ring"></span>' : '';
        return `<span class="${cls}">${piece}${mark}</span>`;
    })).join('');
    return `<span class="pic-board" style="grid-template-columns: repeat(${w}, var(--pc))" aria-hidden="true">${cells}</span>`;
}

const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const panel = (body, cls = '') => `<div class="pic-panel${cls}">${body}</div>`;
const labeled = (body, note) => `<span class="pic-labeled">${body}<span class="pic-note">${note}</span></span>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;

const SCENES = {
    // チェックメイト：黒のキングはどこへ逃げても取られる
    mate: () => `<div class="pic">${panel(board(['R.k.', '.ppp'], { check: [[2, 0]], last: [[0, 0]] }))}${caption([
        'ルークのチェック。黒のキングは逃げる升がない',
        '→ <b>チェックメイト</b>で白の勝ち'
    ])}</div>`,

    // ナイト：L字に動き、駒を飛び越える
    knight: () => `<div class="pic">${panel(board(['.....', '.....', '.PNP.', '..P..', '.....'], {
        sel: [[2, 2]], dot: [[1, 0], [3, 0], [0, 1], [4, 1], [0, 3], [4, 3], [1, 4], [3, 4]]
    }))}${caption([
        '<b>ナイト</b>はL字の升へ（点の所）',
        'まわりの駒を<b>飛び越えて</b>動ける'
    ])}</div>`,

    // ポーン：前に1マス（最初は2マスも）。取るときは斜め前
    pawn: () => `<div class="pic">${panel(board(['...', '...', 'n.b', '.P.'], { sel: [[1, 3]], dot: [[1, 2], [1, 1]], ring: [[0, 2], [2, 2]] }, true))}${caption([
        '<b>ポーン</b>は前に1マス（最初だけ2マスも）',
        '取るときは<b>斜め前</b>（輪の所）'
    ])}</div>`,

    // キャスリング（キングの側）：キングを2マス横へ、ルークはキングの反対側へ
    castle: () => `<div class="pic">${panel(
        labeled(board(['R...K..R'], { sel: [[4, 0]], dot: [[6, 0]] }, true), '前（1段目）') +
        labeled(board(['R....RK.'], { last: [[5, 0], [6, 0]] }, true), '後'), ' pic-col')}${caption([
        'キングを2マス横へ。ルークはキングの反対側へ'
    ])}</div>`,

    // アンパッサン：2マス進んで真横に来たポーンを、通り過ぎた升へ斜めに進んで取る
    passant: () => `<div class="pic">${panel(
        labeled(board(['...', '...', '.Pp'], { last: [[2, 0], [2, 2]], sel: [[1, 2]], dot: [[2, 1]] }), '黒が2マス進んだ') +
        arrow +
        labeled(board(['...', '..P', '...'], { last: [[1, 2], [2, 1]] }), '取った'))}${caption([
        '直後の1手だけ、通り過ぎた升へ斜めに進んで取れる'
    ])}</div>`,

    // 王の競走：王を8段目へ
    race: () => `<div class="pic">${panel(
        labeled(board(['...', '.K.', 'k..'], { sel: [[1, 1]], dot: [[0, 0], [0, 1], [0, 2]] }), '8段目をめざす') +
        arrow +
        labeled(board(['.K.', '...', 'k..'], { last: [[0, 1], [1, 1]] }), '先に着いた'))}${caption([
        '王を先に<b>8段目</b>へ運んだら勝ち。王手はできない'
    ])}</div>`,

    // プログレッシブ：手番ごとに指す数が増える
    progressive: () => `<div class="pic">${panel(
        labeled(board(['...', '...', '.P.'], { sel: [[1, 2]], dot: [[1, 1], [1, 0]] }), '白は1手') +
        arrow +
        labeled(board(['n.n', '...', '...'], { sel: [[0, 0], [2, 0]], dot: [[1, 2]] }), '黒は2手'))}${caption([
        '指す数が <b>1手・2手・3手…</b> と増える',
        '王手をかけたら、そこで交代'
    ])}</div>`,

    // プロモーション：最後の段に着いたポーンは必ず成る
    promote: () => `<div class="pic">${panel(
        labeled(board(['.', 'P'], { sel: [[0, 1]], dot: [[0, 0]] }), '8段目へ') +
        arrow +
        labeled(board(['Q', '.'], { last: [[0, 0], [0, 1]] }), 'クイーンに'))}${caption([
        '最後の段に着いたら、クイーン・ルーク・ビショップ・ナイトのどれかに<b>必ず成る</b>'
    ])}</div>`
};

export const pic = (name) => SCENES[name]();
