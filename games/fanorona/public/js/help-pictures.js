/**
 * 遊び方の図：盤と同じ部品（board-svg.js の点・art.js の駒）で、盤の一部分の場面を描く
 * 場面の盤は本物の盤として組み、動ける先・取れる駒は rules.js の関数で計算してから描く
 * ui.js の renderHelp の文字列に ${pic('start')} の形で入れる（docs/help-pictures.md）
 *   場面：start / diag / approach / withdraw / both / chain
 */

import { WHITE, BLACK, CELLS, cellOf, captureSteps, paikaSteps, applyStep, startBoard, visitedMask } from './rules.js';
import { boardSvg } from './board-svg.js';
import { pieceSvg } from './art.js';

const SCALE = 24;   // 図の点の大きさ（1点あたりの px）
const PAIR = 20;    // 前後を並べる図の点の大きさ

const sq = ([r, c]) => cellOf(r, c);
// 駒の [行, 列] の並びから盤を作る
const boardOf = (whites = [], blacks = []) => {
    const board = Array(CELLS).fill(0);
    whites.forEach(p => { board[sq(p)] = WHITE; });
    blacks.forEach(p => { board[sq(p)] = BLACK; });
    return board;
};

const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const panel = (body) => `<div class="pic-panel">${body}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const view = (board, options) => boardSvg({ board, scale: SCALE, className: 'pic-board', ...options });
const who = (piece, text) => `<span class="pic-who">${pieceSvg(piece)}${text}</span>`;
// 動きを盤に反映した後の盤
function played(board, step, side = WHITE) {
    const after = [...board];
    applyStep(after, step, side);
    return after;
}
const findStep = (board, from, to, kind, side = WHITE, extra = {}) => captureSteps(board, sq(from), side, extra.visited ?? null, extra.lastDir ?? -1).find(s => s.to === sq(to) && s.kind === kind);

const SCENES = {
    // 盤全体：始めの並び
    start: () => `<div class="pic">${panel(boardSvg({ board: startBoard(), width: 220, className: 'pic-board', label: '始めの並び' }))}${caption([
        `${who(WHITE, '白')}が下の2行、${who(BLACK, '黒')}が上の2行`,
        '真ん中の行は交互に並び、真ん中の点だけが空き',
        '白が先手'
    ])}</div>`,

    // 斜めの線は、1つおきの点だけ
    diag: () => {
        const evenBoard = boardOf([[2, 2]]);
        const oddBoard = boardOf([[2, 1]]);
        const targets = (board, from) => new Map(paikaSteps(board, WHITE).filter(m => m.from === sq(from)).map(m => [m.to, 0]));
        return `<div class="pic">${panel(`${view(evenBoard, { rows: [1, 3], cols: [1, 3], selected: sq([2, 2]), targets: targets(evenBoard, [2, 2]), label: '斜めにも動ける点' })}${view(oddBoard, { rows: [1, 3], cols: [0, 2], selected: sq([2, 1]), targets: targets(oddBoard, [2, 1]), label: '斜めに動けない点' })}`)}${caption([
            '斜めの線がある点からは、<b>8方向</b>に動ける',
            '線のない点からは、縦横の<b>4方向</b>だけ',
            '斜めの線がある点は、1つおき'
        ])}</div>`;
    },

    // 接近：動いた先のすぐ先の駒を取る
    approach: () => {
        const before = boardOf([[2, 2]], [[2, 4], [2, 5], [2, 7]]);
        const step = findStep(before, [2, 2], [2, 3], 'approach');
        const after = played(before, step);
        const options = { rows: [1, 3], cols: [1, 7], scale: PAIR };
        return `<div class="pic">${panel(`${view(before, { ...options, selected: sq([2, 2]), targets: new Map([[step.to, step.caps.length]]), capA: step.caps })}${arrow}${view(after, { ...options, last: { from: step.from, to: step.to, captured: step.caps } })}`)}${caption([
            `${who(WHITE, '白')}が右へ1つ動くと、着いた点のすぐ先の${who(BLACK, '黒')}を取る`,
            '同じ線で続く黒は、途切れるところまで<b>全部</b>取る（図では2つ）'
        ])}</div>`;
    },

    // 後退：動いた向きと逆の、元いた点のすぐ後ろの駒を取る
    withdraw: () => {
        const before = boardOf([[2, 5]], [[2, 4], [2, 3], [2, 1]]);
        const step = findStep(before, [2, 5], [2, 6], 'withdraw');
        const after = played(before, step);
        const options = { rows: [1, 3], cols: [0, 7], scale: PAIR };
        return `<div class="pic">${panel(`${view(before, { ...options, selected: sq([2, 5]), targets: new Map([[step.to, step.caps.length]]), capW: step.caps })}${arrow}${view(after, { ...options, last: { from: step.from, to: step.to, captured: step.caps } })}`)}${caption([
            `${who(WHITE, '白')}が右へ1つ動くと、元いた点のすぐ後ろの${who(BLACK, '黒')}を取る`,
            '後ろに続く黒も、途切れるところまで全部取る'
        ])}</div>`;
    },

    // 両方できるとき：選ぶ
    both: () => {
        const before = boardOf([[2, 3]], [[2, 2], [2, 5]]);
        const approach = findStep(before, [2, 3], [2, 4], 'approach');
        const withdraw = findStep(before, [2, 3], [2, 4], 'withdraw');
        return `<div class="pic">${panel(view(before, { rows: [1, 3], cols: [1, 6], selected: sq([2, 3]), targets: new Map([[approach.to, 1]]), capA: approach.caps, capW: withdraw.caps, label: '接近と後退の選択' }))}${caption([
            '右へ動くと、<b>接近</b>で右の黒（赤い輪）も、<b>後退</b>で左の黒（青い輪）も取れる',
            'どちらで取るかを選ぶ（両方は取れない）'
        ])}</div>`;
    },

    // 連続して取る
    chain: () => {
        const before = boardOf([[4, 1]], [[2, 1], [3, 3], [1, 2]]);
        const first = findStep(before, [4, 1], [3, 1], 'approach');
        const mid = played(before, first);
        const visited = visitedMask([first.from, first.to]);
        const second = findStep(mid, [3, 1], [3, 2], 'approach', WHITE, { visited, lastDir: first.d });
        const end = played(mid, second);
        const options = { rows: [0, 4], cols: [0, 4], scale: PAIR };
        return `<div class="pic">${panel(`${view(before, { ...options, selected: first.from, targets: new Map([[first.to, first.caps.length]]), capA: first.caps })}${arrow}${view(mid, { ...options, selected: second.from, targets: new Map([[second.to, second.caps.length]]), capA: second.caps, path: [first.from], last: { from: first.from, to: first.to, captured: first.caps } })}${arrow}${view(end, { ...options, last: { from: first.from, to: second.to, captured: [...first.caps, ...second.caps] } })}`)}${caption([
            '取ったあと、同じ駒でさらに取れるなら、<b>続けて</b>動ける（止めてもよい）',
            '向きを変えて取る。<b>同じ向きは続けて使えず、通った点には戻れない</b>'
        ])}</div>`;
    }
};

export const pic = (name) => SCENES[name]();
