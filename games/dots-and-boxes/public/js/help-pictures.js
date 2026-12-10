/**
 * 遊び方の図：盤と同じ部品（art.js の diagram：点・線・取った四角・取れる四角の枠・引く前の線 .preview）で、2×2 マスの小さな場面を描く
 * index.html の [data-pic] の中に描く（docs/help-pictures.md）
 *   場面：draw / take / double / third / chain / win
 *
 * 2×2 マスの線の番号：
 *   横線 上 0 1 ／ 中 2 3 ／ 下 4 5（左のマスの列が 0・2・4、右が 1・3・5）
 *   縦線 上の段 6 7 8 ／ 下の段 9 10 11
 * マスの番号：左上 0・右上 1・左下 2・右下 3
 */

import { diagram } from './art.js';

function board(opts, note = '') {
    const svg = diagram({ n: 2, ...opts });
    return `<div class="pic-labeled">${svg.outerHTML}${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
}
const panel = (...boards) => `<div class="pic-panel">${boards.join('<span class="pic-arrow" aria-hidden="true">→</span>')}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;

const SCENES = {
    // 手番：線を1本引く
    draw: () => `<div class="pic">${panel(
        board({ lines: [0, 6, 8, 5, 10], preview: [{ e: 4 }] }, '引く線'))}${caption([
        '自分の番に、点と点の間の<b>線を1本</b>引く',
        'まだ引かれていない線なら、どれでもよい'
    ])}</div>`,

    // 四角を取る：4辺目を引くと自分のもの。続けてもう1本
    take: () => `<div class="pic">${panel(
        board({ lines: [0, 2, 6], hints: [0], preview: [{ e: 7 }] }, '4辺目を引く'),
        board({ lines: [0, 2, 6, 7], boxes: [{ b: 0, seat: 0 }] }, '四角をもらう'))}${caption([
        '4辺そろえた人が、その<b>四角をもらう</b>（色で塗られる）',
        'もらったら、<b>続けてもう1本</b>引く'
    ])}</div>`,

    // 1本で2つ
    double: () => `<div class="pic">${panel(
        board({ lines: [0, 2, 6, 1, 3, 8], hints: [0, 1], preview: [{ e: 7 }] }, '1本で2つ'),
        board({ lines: [0, 2, 6, 1, 3, 8, 7], boxes: [{ b: 0, seat: 0 }, { b: 1, seat: 0 }] }))}${caption([
        '1本で<b>2つ同時</b>に完成することも'
    ])}</div>`,

    // 3辺目は渡す
    third: () => `<div class="pic">${panel(
        board({ lines: [0, 6, 5, 11], preview: [{ e: 2, ok: false }], ng: [2] }, '✕ 3辺目'))}${caption([
        '四角の<b>3辺目</b>を引くと、残りの1辺を引いた相手に、その四角を取られる'
    ])}</div>`,

    // チェーン：つながった四角は続けて取られる
    chain: () => `<div class="pic">${panel(
        board({ lines: [0, 2, 6, 1, 8, 5, 10, 11, 4, 9], boxes: [{ b: 2, seat: 1 }], hints: [0, 3] }, '3つのチェーン'))}${caption([
        'つながった四角（<b>チェーン</b>）の端を渡すと、続けて取られる',
        '終盤は、最後の2つを<b>取らずに渡して</b>、手番を相手に押しつける手もある'
    ])}</div>`,

    // 終わり：多い人の勝ち
    win: () => `<div class="pic">${panel(
        board({ lines: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], boxes: [{ b: 0, seat: 0 }, { b: 1, seat: 0 }, { b: 2, seat: 1 }, { b: 3, seat: 0 }] }, '赤 3 ・ 青 1'))}${caption([
        'すべての線が引かれたら終わり',
        '四角を<b>いちばん多く</b>取った人の勝ち（同数は同点）'
    ])}</div>`
};

// root の中の [data-pic] に図を描く
export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const draw = SCENES[node.dataset.pic];
        if (draw) node.innerHTML = draw();
    });
}
