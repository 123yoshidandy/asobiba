/**
 * 遊び方の図：画面の海と同じ部品（art.js の seaSvg：艦・水柱・炎・照準・置く前の姿）で、小さな場面を描く
 * index.html の [data-pic] の中に描く（docs/help-pictures.md）
 *   場面：fleet（艦隊）/ place（置き方）/ shoot（撃つ）/ result（はずれ・命中・撃沈）/ chain（命中でもう一度）/ hunt（探し方）
 */

import { seaSvg } from './art.js';

// 小さな海。px：図の幅（高さはマスの数から決める）
function sea({ cols = 5, rows = cols, px = 100, ...opts }, note = '') {
    const svg = seaSvg({ cols, rows, labels: false, ...opts });
    svg.setAttribute('style', `width:${px}px;height:${Math.round(px * rows / cols)}px`);
    return `<div class="pic-labeled">${svg.outerHTML}${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
}
const panel = (body) => `<div class="pic-panel">${body}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';

const SCENES = {
    // 艦隊：5隻（空母5・戦艦4・巡洋艦3・潜水艦3・駆逐艦2マス）
    fleet: () => `<div class="pic">${panel(sea({
        cols: 5, rows: 5, px: 110,
        ships: [{ x: 0, y: 0, o: 'h', len: 5 }, { x: 0, y: 1, o: 'h', len: 4 }, { x: 0, y: 2, o: 'h', len: 3 }, { x: 0, y: 3, o: 'h', len: 3 }, { x: 0, y: 4, o: 'h', len: 2 }]
    }))}${caption([
        '<b>艦隊は5隻</b>',
        '空母5・戦艦4・巡洋艦3・潜水艦3・駆逐艦2マス'
    ])}</div>`,

    // 置き方：となり合うのはよい。重なるのは✕
    place: () => `<div class="pic">${panel(
        sea({ cols: 4, px: 84, ships: [{ x: 0, y: 0, o: 'h', len: 3 }, { x: 0, y: 1, o: 'h', len: 2 }, { x: 3, y: 0, o: 'v', len: 3 }] }, '○ となり合う') +
        sea({ cols: 4, px: 84, ships: [{ x: 1, y: 0, o: 'v', len: 3 }], preview: { cells: [{ x: 0, y: 1 }, { x: 1, y: 1 }, { x: 2, y: 1 }], ok: false } }, '✕ 重なる'))}${caption([
        '艦は<b>重ねて置けない</b>',
        'となり合うのはよい'
    ])}</div>`,

    // 撃つ：相手の海のマスに照準を付けて撃つ
    shoot: () => `<div class="pic">${panel(sea({
        cols: 5, px: 110,
        shots: [{ x: 0, y: 3, v: 1 }, { x: 3, y: 0, v: 1 }, { x: 1, y: 1, v: 2 }],
        target: { x: 2, y: 2 }
    }, '相手の海'))}${caption([
        '<b>相手の海</b>のマスを押して、照準を付ける',
        '「発射」で撃つ（同じマスをもう一度押しても撃てる）'
    ])}</div>`,

    // 結果：はずれ・命中・撃沈
    result: () => `<div class="pic">${panel(
        sea({ cols: 3, px: 76, shots: [{ x: 1, y: 1, v: 1 }] }, 'はずれ') +
        sea({ cols: 3, px: 76, shots: [{ x: 1, y: 1, v: 2 }] }, '命中') +
        sea({ cols: 3, px: 76, ships: [{ x: 0, y: 1, o: 'h', len: 3, state: 'wreck' }], shots: [{ x: 0, y: 1, v: 2 }, { x: 1, y: 1, v: 2 }, { x: 2, y: 1, v: 2 }] }, '撃沈'))}${caption([
        '撃つと、<b>はずれ・命中・撃沈</b>が知らされる'
    ])}</div>`,

    // 命中したら、もう一度撃てる（設定で入れたとき）
    chain: () => `<div class="pic">${panel(
        sea({ cols: 3, px: 76, shots: [{ x: 0, y: 1, v: 2 }], target: { x: 1, y: 1 } }, '命中！') + arrow +
        sea({ cols: 3, px: 76, shots: [{ x: 0, y: 1, v: 2 }, { x: 1, y: 1, v: 1 }] }, 'はずれ→相手'))}${caption([
        '設定を入れると、<b>命中したら続けて撃てる</b>',
        'はずれたら、相手の番'
    ])}</div>`,

    // 探し方：2つ並んだら、延長線の先を撃つ
    hunt: () => `<div class="pic">${panel(sea({
        cols: 5, px: 110,
        shots: [{ x: 2, y: 2, v: 2 }, { x: 3, y: 2, v: 2 }, { x: 2, y: 0, v: 1 }],
        targets: [{ x: 1, y: 2 }, { x: 4, y: 2 }]
    }, '点：次に撃つ所'))}${caption([
        '命中したら、<b>まわり</b>を撃つ',
        '2つ並んだら、<b>延長線の先</b>へ'
    ])}</div>`
};

// root の中の [data-pic] に図を描く
export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const draw = SCENES[node.dataset.pic];
        if (draw) node.innerHTML = draw();
    });
}
