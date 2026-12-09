/**
 * 遊び方の図：画面と同じ部品（例のタイル .example-tile・キー .key と角の点・ダブルの半分ずつの色）で、小さな場面を描く
 * 色はゲームの判定（evaluateGuess）で決める。index.html の [data-pic] の中に描く（docs/help-pictures.md）
 *   場面：flow / kana / double
 */

import { evaluateGuess } from './logic.js';

// 1行のタイル。answer を渡すと色を付ける
const row = (word, answer) => {
    const letters = [...word];
    const marks = answer ? evaluateGuess(letters, [...answer]) : letters.map(() => '');
    return `<div class="example-row">${letters.map((ch, i) => `<div class="example-tile ${marks[i]}">${ch}</div>`).join('')}</div>`;
};
const key = (ch, attrs = '') => `<span class="key pic-key" ${attrs}>${ch}</span>`;
const panel = (body, cls = '') => `<div class="pic-panel${cls}">${body}</div>`;
const labeled = (body, note) => `<span class="pic-labeled">${body}<span class="pic-note">${note}</span></span>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(r => `<div>${r}</div>`).join('')}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';

const ANSWER = 'さくらんぼ';
const SECOND = 'えびふらい';

const SCENES = {
    // 色を手がかりに、少しずつ答えに近づく
    flow: () => `<div class="pic pic-stack">${panel(row('あめんぼう', ANSWER) + row('さくらえび', ANSWER) + row(ANSWER, ANSWER), ' pic-col')}${caption([
        '1回目：「ん」「ぼ」が入っている（位置は違う）',
        '2回目：「さくら」までそろった → 3回目で<b>当たり</b>'
    ])}</div>`,

    // 濁点・半濁点・小さい字は、入れた直後に切り替える。キーの角の点は、その字の判定
    kana: () => `<div class="pic">${panel(
        labeled(`<span class="pic-row">${key('か')}${arrow}${key('゛゜小', 'data-mod')}${arrow}<span class="example-tile">が</span></span>`, '入れた直後に切り替え') +
        labeled(key('か', 'data-variant="correct"'), '角の点＝「が」の判定'), ' pic-col')}${caption([
        'キーの角の緑の点：「が」が正しい位置にある'
    ])}</div>`,

    // ダブル：同じ入力を2つの盤に。キーの左半分が1つ目、右半分が2つ目の盤の色
    double: () => `<div class="pic">${panel(
        labeled(row('さくらえび', ANSWER), '1つ目の盤') +
        labeled(row('さくらえび', SECOND), '2つ目の盤'), ' pic-col')}${caption([
        '同じ入力で、盤ごとに色が付く',
        `キー ${key('ら', 'style="--k0: var(--correct); --k1: var(--present)"')} は<b>左半分が1つ目</b>、<b>右半分が2つ目</b>の盤の色`
    ])}</div>`
};

// root の中の [data-pic] に図を描く
export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const draw = SCENES[node.dataset.pic];
        if (draw) node.innerHTML = draw();
    });
}
