/**
 * 遊び方の図：画面と同じサイコロ（art.js の dieSvg と .die・.held・.keep-tag）で、小さな場面を描く
 * index.html の [data-pic] の中に描く（docs/help-pictures.md）
 *   場面：roll / score / upper / bonus / lower / joker / maxi
 */

import { dieSvg } from './art.js';
import { scoreFor, nameOf, CATEGORY_NAMES, UPPER, UPPER_BONUS_AT, UPPER_BONUS, YAHTZEE_BONUS, ROLLS } from './game.js';

// サイコロ1個（held で「残す」の印を付ける。fresh で振り直した目に印）
const die = (value, { held = false, fresh = false } = {}) =>
    `<span class="die${held ? ' held' : ''}${fresh ? ' pic-fresh' : ''}">${dieSvg(value)}${held ? '<span class="keep-tag">残す</span>' : ''}</span>`;
const dice = (values, opts = () => ({})) => `<span class="pic-dice">${values.map((v, i) => die(v, opts(v, i))).join('')}</span>`;

const panel = (body, note = '') => `<div class="pic-panel">${note ? `<span class="pic-note">${note}</span>` : ''}${body}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;

// 得点表の数行（chosen の欄に記入する。0点の欄は薄く）
const sheet = (values, categories, chosen) => `<div class="pic-sheet">${categories.map(c => {
    const points = scoreFor(values, c);
    const cls = c === chosen ? ' pic-chosen' : points === 0 ? ' pic-zero' : '';
    return `<div class="pic-srow${cls}"><span>${CATEGORY_NAMES[c]}</span><b>${points}</b>${c === chosen ? '<i>記入</i>' : ''}</div>`;
}).join('')}</div>`;

const SCENES = {
    // 1回目で3を残し、2回目は残りの2個だけ振り直す
    roll: () => {
        const first = [3, 5, 3, 2, 3];
        const second = [3, 6, 3, 3, 3];
        return `<div class="pic pic-stack">${panel(dice(first, v => ({ held: v === 3 })), '1回目：残したい目をタップ')}
            ${panel(dice(second, (v, i) => ({ held: first[i] === 3, fresh: first[i] !== 3 })), '2回目：ほかの2個だけ振り直す')}
            ${caption([`振れるのは<b>${ROLLS}回</b>まで。途中で記入してもよい`])}</div>`;
    },

    // 振り終えたら、空いている欄を1つ選んで記入する
    score: () => {
        const values = [2, 2, 5, 5, 5];
        return `<div class="pic">${panel(dice(values))}${sheet(values, ['fives', 'threeKind', 'fullHouse', 'yahtzee'], 'fullHouse')}${caption([
            '欄ごとに何点になるかが出る',
            '合わない欄に書くと<b>0点</b>'
        ])}</div>`;
    },

    // 上段：その目の合計
    upper: () => {
        const values = [4, 4, 1, 4, 6];
        return `<div class="pic">${panel(dice(values, v => ({ held: v === 4 })))}${caption([
            `「${CATEGORY_NAMES.fours}」に書くと`,
            `4 + 4 + 4 = <b>${scoreFor(values, 'fours')}点</b>`
        ])}</div>`;
    },

    // 上段ボーナス：どの目も3個ずつで、ちょうど63点
    bonus: () => {
        const cells = UPPER.map((c, i) => `<span class="pic-up">${dice([i + 1, i + 1, i + 1])}<b>${scoreFor([i + 1, i + 1, i + 1], c)}</b></span>`).join('');
        return `<div class="pic">${panel(`<div class="pic-upgrid">${cells}</div>`)}${caption([
            `3個ずつで合計 <b>${UPPER_BONUS_AT}点</b>`,
            `${UPPER_BONUS_AT}点以上で <b>+${UPPER_BONUS}点</b>`
        ])}</div>`;
    },

    // 下段の役の例
    lower: () => {
        const row = (values, category) => `<div class="pic-lrow">${dice(values)}<span>${CATEGORY_NAMES[category]}</span><b>${scoreFor(values, category)}点</b></div>`;
        return `<div class="pic">${panel(`<div class="pic-lower">${row([2, 2, 6, 6, 6], 'fullHouse')}${row([1, 2, 3, 4, 6], 'smallStraight')}${row([2, 3, 4, 5, 6], 'largeStraight')}${row([5, 5, 5, 5, 5], 'yahtzee')}</div>`)}</div>`;
    },

    // マキシ：サイコロ6個だけの役の例
    maxi: () => {
        const row = (values, category) => `<div class="pic-lrow">${dice(values)}<span>${nameOf(category, true)}</span><b>${scoreFor(values, category)}点</b></div>`;
        return `<div class="pic">${panel(`<div class="pic-lower">${row([2, 2, 4, 4, 6, 6], 'threePairs')}${row([3, 3, 3, 5, 5, 5], 'villa')}${row([1, 2, 3, 4, 5, 6], 'fullStraight')}${row([4, 4, 4, 4, 4, 4], 'yahtzee')}</div>`)}${caption(['使わなかった振り直しは、次の手番からあとに使える'])}</div>`;
    },

    // ヤッツィーの欄に50点があるときのヤッツィー：ボーナス100点と、ジョーカー
    joker: () => {
        const values = [5, 5, 5, 5, 5];
        return `<div class="pic">${panel(dice(values), 'ヤッツィー欄はもう50点')}${caption([
            `ボーナス <b>+${YAHTZEE_BONUS}点</b>`,
            `「${CATEGORY_NAMES.fives}」が空いていれば、そこへ（${scoreFor(values, 'fives')}点）`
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
