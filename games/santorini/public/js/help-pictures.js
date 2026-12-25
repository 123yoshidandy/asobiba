/**
 * 遊び方の図：盤と同じ部品（art.js の diagram：島・塔・ドーム・職人・印）で、3×3 の小さな場面を描く
 * index.html の [data-pic] の中に描く（docs/help-pictures.md）
 *   場面：move / build / win / stuck / team
 */

import { diagram } from './art.js';

const board = (opts, note = '') => `<div class="pic-labeled">${diagram(opts).outerHTML}${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
const panel = (body) => `<div class="pic-panel">${body}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const marks = (cells, kind) => cells.map(([x, y]) => ({ x, y, kind }));

const SCENES = {
    // 動く：まわり8マスへ1マス。上れるのは1段まで（点が動ける先）
    move: () => `<div class="pic">${panel(board({
        heights: { '1,1': 1, '0,0': 2, '1,0': 3, '2,0': 1, '0,1': 0, '2,1': 2, '0,2': 1, '2,2': 3 },
        workers: [{ x: 1, y: 1, seat: 0 }],
        marks: marks([[0, 0], [2, 0], [0, 1], [2, 1], [0, 2], [1, 2]], 'move')
    }, '1段目にいる職人'))}${caption([
        '<b>動く</b>：まわり8マスへ1マス',
        '上れるのは<b>1段まで</b>（1段→3段は✕）',
        '下りるのは何段でもよい'
    ])}</div>`,

    // 建てる：動いた職人のまわりに1段。3段の上はドーム。ドーム・職人のマスには建てられない
    build: () => `<div class="pic">${panel(board({
        heights: { '0,0': 3, '1,0': 1, '2,0': 3, '2,1': 2, '0,2': 1 },
        domes: ['2,0'],
        workers: [{ x: 1, y: 1, seat: 0 }, { x: 0, y: 1, seat: 1 }],
        marks: marks([[0, 0], [1, 0], [2, 1], [0, 2], [1, 2], [2, 2]], 'build')
    }, '四角が建てられる先'))}${caption([
        '<b>建てる</b>：動いた職人のまわりに1段',
        '3段の上には<b>ドーム</b>',
        'ドームと職人のマスには建てられない'
    ])}</div>`,

    // 勝ち：3段目に上る
    win: () => `<div class="pic">${panel(board({
        heights: { '0,1': 1, '1,1': 2, '2,1': 3, '1,0': 3, '2,0': 3, '0,2': 0 },
        domes: ['1,0'],
        workers: [{ x: 1, y: 1, seat: 0 }],
        marks: marks([[2, 1], [2, 0]], 'move')
    }, '2段目にいる職人'))}${caption([
        '2段目から<b>3段目</b>へ上れば勝ち',
        'ドームの上には上れない'
    ])}</div>`,

    // 2対2：チームで職人2人を共有する
    team: () => `<div class="pic">${panel(board({
        heights: { '1,1': 1 },
        workers: [{ x: 0, y: 0, seat: 0 }, { x: 2, y: 2, seat: 0 }, { x: 2, y: 0, seat: 1 }, { x: 0, y: 2, seat: 1 }]
    }, '色がチーム'))}${caption([
        'チームで<b>職人2人</b>を使う',
        '番は 自分→相手→<b>味方</b>→相手 と回る'
    ])}</div>`,

    // 負け：番の初めに動ける職人がいない
    stuck: () => `<div class="pic">${panel(board({
        heights: { '1,0': 2, '0,1': 3, '1,1': 2, '2,1': 3, '0,2': 3, '1,2': 3, '2,2': 2, '2,0': 2 },
        domes: ['0,1', '0,2', '1,2'],
        workers: [{ x: 0, y: 0, seat: 0 }, { x: 2, y: 0, seat: 1 }]
    }, '左上の職人は動けない'))}${caption([
        '番の初めに<b>動ける職人がいない</b>と負け',
        '動いたあとに建てられなくても負け'
    ])}</div>`
};

// root の中の [data-pic] に図を描く
export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const draw = SCENES[node.dataset.pic];
        if (draw) node.innerHTML = draw();
    });
}
