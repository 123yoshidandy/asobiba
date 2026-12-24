/**
 * 遊び方の図：画面と同じ盤と賽（art.js）で、小さな場面を描く（docs/help-pictures.md）
 *   場面：board / dice / capture / rosette / goal
 */

import { boardSvg, diceSvg } from './art.js';
import { legalMoves, blockedReason, DONE } from './rules.js';

const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const players = (a, b = [0, 0, 0, 0]) => [{ pieces: a }, { pieces: b }];
const board = (a, b, opts = {}) => `<div class="pic-panel">${boardSvg({ players: players(a, b), viewer: 0, ...opts }, { width: 96 })}</div>`;
const dice = (list) => `<div class="pic-labeled">${diceSvg(list, 52)}<span class="pic-note">${list.reduce((x, y) => x + y, 0)}</span></div>`;

const SCENES = {
    board: () => pic(`${board([0, 0, 0, 0], [0, 0, 0, 0])}${caption(['右の列と中の列の点線が、<b>あなたの道</b>', '右の列の下4マス → 中の8マスを上へ → 右の列の上2マス → あがり', '<b>中の列だけ</b>が、相手と共通'])}`),
    dice: () => pic(`${dice([0, 0, 0, 0])}${dice([1, 0, 0, 0])}${dice([1, 0, 1, 0])}${dice([1, 1, 1, 1])}${caption(['白い角が上を向いた賽の数だけ進む（0〜4）', '2 がいちばん出やすい'])}`),
    capture: () => {
        const mine = [6, 0, 0, 0];
        const other = [9, 0, 0, 0];
        const move = legalMoves({ pieces: [mine, other] }, 0, 3).find(m => m.from === 6);
        return pic(`${board(mine, other, { movable: [move] })}${caption(['3 が出れば、相手の駒の上に着ける', `${move.capture ? '<b>取った駒は、出す前に戻る</b>' : ''}`])}`);
    },
    rosette: () => pic(`${board([8, 0, 0, 0], [7, 0, 0, 0])}${caption(['中の列の花の上の駒は取れない', blockedReason({ pieces: [[8], [7]] }, 1, 7, 1) ?? ''])}`),
    goal: () => pic(`${board([14, DONE, 0, 0], [0, 0, 0, 0])}${caption(['花（上から2段目）の駒は、あと1マス', blockedReason({ pieces: [[14], [0]] }, 0, 14, 3) ?? ''])}`)
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
