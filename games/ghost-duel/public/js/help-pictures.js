/**
 * 遊び方の図：盤と同じおばけの絵で、小さな場面を描く。ui.js の renderHelp で ${pic('move')} の形で入れる
 * 並べる場所・動ける先・出口は、ゲームの判定（rules.js）から計算する
 *   場面：types / setup / move / take / exit
 */

import { miniBoard, ghostSvg } from './art.js';
import { zoneOf, NEIGHBORS, exitsOf, GOOD, BAD } from './rules.js';

const panel = (body) => `<div class="pic-panel">${body}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;

const SCENES = {
    types: () => `<div class="pic">${panel([[GOOD, 0], [BAD, 0], [null, 1]].map(([t, s]) => `<span class="pic-ghost">${ghostSvg(t, s)}</span>`).join(''))}${caption([
        '左から、<b>良いおばけ</b>（青い丸）、<b>悪いおばけ</b>（角と赤いばつ）、相手のおばけ（正体は見えない）'
    ])}</div>`,

    setup: () => {
        const mine = Object.fromEntries(zoneOf(0).map((c, i) => [c, [i >= 4 ? GOOD : BAD, 0]]));
        const theirs = Object.fromEntries(zoneOf(1).map(c => [c, [null, 1]]));
        return `<div class="pic">${panel(miniBoard({ ghosts: { ...mine, ...theirs } }))}${caption([
            '手前の8マスに、<b>良い4体と悪い4体</b>を好きに並べる（図は、奥の段を良いおばけにした例）',
            '相手がどう並べたかは、見えない'
        ])}</div>`;
    },

    move: () => `<div class="pic">${panel(miniBoard({ ghosts: { 20: [GOOD, 0], 14: [null, 1] }, marks: Object.fromEntries(NEIGHBORS[20].map(c => [c, 'target'])) }))}${caption([
        '自分の番に、おばけを1つ、<b>縦か横に1マス</b>動かす（斜めは不可）',
        '相手のおばけのマスへ動くと取り、そのとき正体が分かる'
    ])}</div>`,

    take: () => `<div class="pic">${caption([
        '相手の<b>良い</b>おばけを4体とも取れば勝ち',
        '相手の<b>悪い</b>おばけを4体とも取ってしまうと負け'
    ])}</div>`,

    exit: () => {
        const exits = exitsOf(0);
        return `<div class="pic">${panel(miniBoard({ ghosts: { [exits[0]]: [GOOD, 0], 13: [null, 1], 28: [BAD, 0] }, marks: { [exits[0]]: 'win', [exits[1]]: 'target' } }))}${caption([
            '相手側の2つの角が<b>出口</b>',
            '良いおばけが出口に着いて、取られずに次の自分の番が来たら、<b>外へ出して勝ち</b>（悪いおばけは出られない）'
        ])}</div>`;
    }
};

export const pic = (name) => SCENES[name]();
