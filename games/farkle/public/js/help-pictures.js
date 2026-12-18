/**
 * 遊び方の図：画面と同じサイコロ（art.js の dieSvg と .die・.held・.keep-tag・.dim）で、小さな場面を描く
 * index.html の [data-pic] の中に描く（docs/help-pictures.md）
 *   場面：turn / farkle / hot / score / combos / final
 * 点数は game.js の scoreSet・定数から計算する
 */

import { dieSvg } from './art.js';
import { scoreSet, hasScore, scorableIndices, TARGET, STRAIGHT } from './game.js';

// サイコロ1個（held で「取る」の印、dim で得点にならない目を薄く）
const die = (value, { held = false, dim = false, fresh = false } = {}) =>
    `<span class="die${held ? ' held' : ''}${dim ? ' dim' : ''}${fresh ? ' pic-fresh' : ''}">${dieSvg(value)}${held ? '<span class="keep-tag">取る</span>' : ''}</span>`;
const dice = (values, opts = () => ({})) => `<span class="pic-dice">${values.map((v, i) => die(v, opts(v, i))).join('')}</span>`;

const panel = (body, note = '') => `<div class="pic-panel">${note ? `<span class="pic-note">${note}</span>` : ''}${body}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;

const SCENES = {
    // 振る → 得点になる目を取る → 続ける（残りを振る）か止める
    turn: () => {
        const rolled = [1, 3, 5, 3, 6, 2];
        const scorable = scorableIndices(rolled);
        const picked = [0, 2]; // 1 と 5
        const points = scoreSet(picked.map(i => rolled[i]));
        const after = [4, 4, 6, 2];
        return `<div class="pic pic-stack">${panel(dice(rolled, (v, i) => ({ held: picked.includes(i), dim: !scorable[i] })), '1回目：得点になる目をタップして取る')}
            ${caption([`1 と 5 を取ると <b>${points}点</b>`, '<b>続ける</b>：残りの4個を振る', '<b>止める</b>：点を得点にして、手番を終える'])}
            ${panel(dice(after, () => ({ fresh: true })), '続けるなら、残りの4個だけ振り直す')}</div>`;
    },

    // 得点になる目がない：ファークル
    farkle: () => {
        const rolled = [2, 3, 4, 6, 2, 3];
        return `<div class="pic">${panel(dice(rolled, () => ({ dim: true })), '1・5もなく、組み合わせもない')}${caption([
            hasScore(rolled) ? '' : '<b>ファークル！</b>',
            'そのターンの点は<b>全部消える</b>',
            '手番が移ります'
        ].filter(Boolean))}</div>`;
    },

    // 6個とも得点：6個を振り直して続けられる
    hot: () => {
        const rolled = [1, 1, 1, 5, 5, 5];
        return `<div class="pic">${panel(dice(rolled, () => ({ held: true })), '6個とも得点になる')}${caption([
            `1が3個＋5が3個で <b>${scoreSet(rolled)}点</b>`,
            '<b>ホットダイス</b>：6個を振り直して続けられる'
        ])}</div>`;
    },

    // 点の数え方の例
    score: () => {
        const row = (values) => `<div class="pic-lrow">${dice(values)}<b>${scoreSet(values)}点</b></div>`;
        return `<div class="pic">${panel(`<div class="pic-lower">${row([1])}${row([5])}${row([4, 4, 4])}${row([1, 1, 1])}${row([6, 6, 6, 6])}</div>`)}${caption([
            '1と5は、1個ずつでも得点',
            '同じ目が3個以上なら、まとめて得点',
            '個数が増えると点も増える'
        ])}</div>`;
    },

    // 6個でそろえる組み合わせ
    combos: () => {
        const row = (values, label) => `<div class="pic-lrow">${dice(values)}<span>${label}</span><b>${scoreSet(values)}点</b></div>`;
        return `<div class="pic">${panel(`<div class="pic-lower">${row([1, 2, 3, 4, 5, 6], 'ストレート')}${row([2, 2, 4, 4, 6, 6], '3組のペア')}${row([2, 2, 2, 6, 6, 6], '3個組が2つ')}</div>`)}${caption([
            `ストレートも3組のペアも <b>${STRAIGHT}点</b>`,
            '6個すべてを取るので、ホットダイスにもなる'
        ])}</div>`;
    },

    // 目標に届いたら、ほかの人があと1回ずつ
    final: () => {
        const bar = (name, score, cls = '') => `<div class="pic-prow ${cls}"><span>${name}</span><span class="pic-bar"><i style="width:${Math.min(100, score / TARGET * 100)}%"></i></span><b>${score.toLocaleString('en-US')}</b></div>`;
        return `<div class="pic">${panel(`<div class="pic-board">${bar('あなた', 10250, 'pic-reached')}${bar('CPU1', 9400)}${bar('CPU2', 7100)}</div>`)}${caption([
            `${TARGET.toLocaleString('en-US')}点に届いたら、ほかの2人は<b>あと1回ずつ</b>`,
            'そのあと、一番高い人の勝ち'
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
