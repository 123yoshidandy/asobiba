/**
 * 遊び方の図：画面と同じ盤・駒・サイコロ・ボタン（board-view.js・art.js）で、小さな場面を描く
 * index.html の [data-pic] の中に描く（docs/help-pictures.md）
 *   場面：turn / jumps / ticket / goal / boards
 * 文言の数字は boards.js の関数（previewMove など）から計算する
 */

import { dieSvg, ticketSvg } from './art.js';
import { BOARDS, previewMove } from './boards.js';
import { boardHtml, boardStyle, faceLabel, faceKind } from './board-view.js';

const panel = (body, note = '') => `<div class="pic-panel">${note ? `<span class="pic-note">${note}</span>` : ''}${body}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;

// 小さな盤（図用）。width はピクセル
const mini = (board, width, options = {}) =>
    `<div class="board mini" style="${boardStyle(board)};width:${width}px">${boardHtml(board, options)}</div>`;

// 図用の小さな盤
const DEMO = { id: 'demo', cols: 5, rows: 3, goal: 15, ladders: { 3: 11 }, snakes: { 14: 6 } };
const PLAIN = { id: 'plain', cols: 5, rows: 2, goal: 10, ladders: {}, snakes: {} };
const PICK = { id: 'pick', cols: 5, rows: 3, goal: 15, ladders: { 9: 13 }, snakes: { 10: 2 } };
const END = { id: 'end', cols: 5, rows: 3, goal: 15, ladders: {}, snakes: {} };

const SCENES = {
    // サイコロの目の数だけ進む
    turn: () => {
        const move = previewMove(PLAIN, 1, 4, 'exact');
        return `<div class="pic pic-stack">${panel(`<div class="pic-row"><span class="pic-die">${dieSvg(4)}</span><span class="pic-arrow">→</span>${mini(PLAIN, 170, {
            seats: [{ seat: 1, pos: 1 }],
            marks: [{ cell: move.to, text: '4', kind: 'walk' }]
        })}</div>`, '4が出たら、4マス進む')}
            ${caption(['出た目の数だけ、駒が1マスずつ進む', '端まで行ったら、1段上がって折り返す', 'そのあと、次の人の番'])}</div>`;
    },

    // はしごとヘビ
    jumps: () => {
        const up = previewMove(DEMO, 1, 2, 'exact');
        return `<div class="pic pic-stack">${panel(mini(DEMO, 200, {
            seats: [{ seat: 0, pos: 1 }, { seat: 1, pos: 12 }],
            marks: [{ cell: up.landed, text: '2', kind: 'ladder' }, { cell: 14, text: '2', kind: 'snake' }]
        }), '赤は2で、はしごの下へ。青は2で、ヘビの頭へ')}
            ${caption([
                `<b>はしご</b>：下に止まると、上（${up.to}マス目）へ`,
                `<b>ヘビ</b>：頭に止まると、しっぽ（${DEMO.snakes[14]}マス目）へ`,
                '上がった先・落ちた先の効果は起きない'
            ])}</div>`;
    },

    // 目えらび券：目ごとの行き先を見て選ぶ
    ticket: () => {
        const from = 6;
        const faces = [1, 2, 3, 4, 5, 6].map(value => ({ value, ...previewMove(PICK, from, value, 'exact') }));
        const buttons = faces.map(o => `<span class="face-demo k-${faceKind(o)}${o.value === 3 ? ' on' : ''}"><b>${o.value}</b><small>${faceLabel(o)}</small></span>`).join('');
        return `<div class="pic pic-stack">${panel(`<div class="pic-row">${mini(PICK, 150, {
            seats: [{ seat: 0, pos: from }],
            marks: faces.map(o => ({ cell: o.landed, text: String(o.value), kind: faceKind(o) }))
        })}<span class="pic-ticket">${ticketSvg}×2</span></div><div class="pic-faces">${buttons}</div>`, '券を使うと、出したい目を選べる')}
            ${caption([
                '「目を選ぶ」を押すと、目ごとの行き先が出る',
                '<b>↑</b>はしごで上がる・<b>↓</b>ヘビで落ちる',
                '券は使うと減って、ふえない。ここぞで使おう'
            ])}</div>`;
    },

    // ゴールの決まり：ゴールの3マス手前（12）から5が出たとき
    goal: () => {
        const rules = [['exact', 'ちょうど'], ['bounce', '戻る'], ['free', '越えてOK']];
        const panels = rules.map(([rule, label]) => {
            const m = previewMove(END, 12, 5, rule);
            return panel(mini(END, 112, {
                seats: [{ seat: 0, pos: m.to }],
                marks: m.kind === 'blocked' ? [] : [{ cell: m.to, text: '5', kind: m.kind === 'goal' ? 'goal' : 'walk' }]
            }), label);
        }).join('');
        return `<div class="pic pic-stack"><div class="pic-triple">${panels}</div>
            ${caption([
                '12マス目から5が出たとき（ゴールは15）',
                '<b>ちょうど</b>：動けない　<b>戻る</b>：13へ戻る　<b>越えてOK</b>：ゴール'
            ])}</div>`;
    },

    // 2つの盤
    boards: () => {
        const thumb = (id, label) => panel(mini(BOARDS[id], 130), label);
        return `<div class="pic pic-stack"><div class="pic-triple">${thumb('classic', 'ふつう（100マス）')}${thumb('small', '小さい（64マス）')}</div>
            ${caption(['はしごとヘビの場所は、盤ごとに決まっている', '小さい盤は、短い時間で決まる'])}</div>`;
    }
};

// root の中の [data-pic] に図を描く
export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const draw = SCENES[node.dataset.pic];
        if (draw) node.innerHTML = draw();
    });
}
