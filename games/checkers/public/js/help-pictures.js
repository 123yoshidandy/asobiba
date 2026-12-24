/**
 * 遊び方の図：盤と同じ部品（木の色のマス・pieceSvg の駒・行き先の印）で、小さな盤の場面を描く
 * ui.js の renderHelp の文字列に ${pic('step')} の形で入れる（docs/help-pictures.md）
 *   場面：step / jump / must / multi / king / kingmove / flying
 * 図の盤は 8×8 の左上の一部で、暗いマスは (行+列) が奇数。赤が上へ進む。sceneMoves で赤の手を出せるので、
 * テストで「図が言っていること」を rules.js の判定と突き合わせる
 */

import { pieceSvg } from './art.js';
import { legalMoves, sqName, RED } from './rules.js';

// 盤の1文字が1マス：r 赤の駒・w 白の駒・R 赤のキング・W 白のキング・. 空き
//   h 行き先・x 指せないマス（✕）・m 途中で降りるマス（どれも駒のない空きマス）
const PIECE_CHARS = { r: 1, w: 2, R: 3, W: 4 };

function grid(rows) {
    const w = rows[0].length;
    const cells = rows.flatMap((row, r) => row.split('').map((ch, c) => {
        const dark = (r + c) % 2 === 1;
        const piece = PIECE_CHARS[ch];
        const inner = piece ? pieceSvg(piece) : ch === 'h' ? '<span class="pic-hint"></span>' : ch === 'x' ? '<span class="pic-x">✕</span>'
            : ch === 'm' ? '<span class="pic-mid"></span>' : '';
        return `<span class="pic-cell ${dark ? 'dark' : 'light'}">${inner}</span>`;
    })).join('');
    return `<span class="pic-grid" style="grid-template-columns: repeat(${w}, var(--pc))" aria-hidden="true">${cells}</span>`;
}

const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;

export const SCENES = {
    // ふつうの駒は斜め前へ1つ。後ろへは進めない
    step: {
        before: ['....', 'h.h.', '.r..', 'x.x.'],
        text: ['ふつうの駒は、<b>斜め前</b>の空きマスへ1つ進む', '後ろへは進めない（✕）']
    },
    // 相手の駒を跳び越えて取る
    jump: {
        before: ['....', '..w.', '.r..', '....'],
        after: ['...r', '....', '....', '....'],
        text: ['斜め隣の相手の駒の向こうが空いていれば、<b>跳び越えて取れる</b>']
    },
    // 取れるときは必ず取る
    must: {
        before: ['...h', '..w.', '.r.x', '..r.'],
        text: ['取れる駒があるときは、<b>必ず取る</b>', '取らずに別の駒を進める手は、指せない（✕）']
    },
    // 続けて取れるなら、続けて跳ぶ
    multi: {
        before: ['......', '....w.', '...m..', '..w...', '.r....'],
        after: ['.....r', '......', '......', '......', '......'],
        text: ['着いた先から<b>続けて取れるなら、続けて跳ぶ</b>（途中でやめられない）']
    },
    // 奥の段に着くとキング
    king: {
        before: ['.h.h', '..r.', '....', '....'],
        after: ['...R', '....', '....', '....'],
        text: ['相手の側の端の段に着くと<b>キング</b>になる（冠）', 'ジャンプの途中で着いたときは、そこで手が終わる']
    },
    // キングは前にも後ろにも
    kingmove: {
        before: ['....', 'h.h.', '.R..', 'h.h.'],
        text: ['キングは、<b>前にも後ろにも</b>動け、取れる']
    },
    // とんで来る王：離れた駒も跳び越える
    flying: {
        before: ['...h', '..w.', '....', 'R...'],
        after: ['...R', '....', '....', '....'],
        text: ['<b>とんで来る王</b>は、離れた駒も跳び越えて取れる']
    }
};

export const pic = (name) => {
    const { before, after, text } = SCENES[name];
    const body = after ? `${grid(before)}${arrow}${grid(after)}` : grid(before);
    return `<div class="pic"><div class="pic-panel">${body}</div>${caption(text)}</div>`;
};

// 図の「前」の盤で、赤が指せる手（駒だけを盤に置いて rules.js で出す）
export function sceneMoves(name) {
    const board = Array(64).fill(0);
    SCENES[name].before.forEach((row, r) => row.split('').forEach((ch, c) => { board[r * 8 + c] = PIECE_CHARS[ch] ?? 0; }));
    return legalMoves(board, RED, name === 'flying').map(m => ({ ...m, names: m.path.map(sqName) }));
}
