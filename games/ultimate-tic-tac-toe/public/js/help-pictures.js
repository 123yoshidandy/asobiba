/**
 * 遊び方の図：盤と同じ部品（board-svg.js の大盤・印の絵）で、場面を描く
 * 場面の盤は本物の盤（9つの小盤）として組み、小盤の持ち主・送り先・三目は rules.js の関数で計算してから描く
 * ui.js の renderHelp の文字列に ${pic('goal')} の形で入れる（docs/help-pictures.md）
 *   場面：goal / send / take / free / drawn / danger
 */

import { X, O, emptyCells, computeOwners, bigWinner, forcedBoard } from './rules.js';
import { boardSvg } from './board-svg.js';
import { markSvg } from './art.js';

// 小盤ごとの 9文字（X 朱・O 藍・. 空き）から盤を作る。specs は { 小盤の番号: '9文字' }
const cellsOf = (specs) => {
    const cells = emptyCells();
    Object.entries(specs).forEach(([b, text]) => {
        [...text].forEach((ch, c) => { cells[Number(b) * 9 + c] = ch === 'X' ? X : ch === 'O' ? O : 0; });
    });
    return cells;
};

const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const panel = (body) => `<div class="pic-panel">${body}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const who = (mark, text) => `<span class="pic-who">${markSvg(mark)}${text}</span>`;

// cells から盤を描く（持ち主・三目は計算する）。last を打ったあとの送り先を光らせる（targets: 'next'）か、指定の小盤を光らせる
const draw = (cells, { next = null, targets = null, width = 140, ...rest } = {}) => {
    const owners = computeOwners(cells);
    const win = bigWinner(owners);
    let lit = null;
    if (targets) lit = new Set(targets);
    else if (next !== null) {
        const forced = forcedBoard(owners, next);
        lit = new Set(forced >= 0 ? [forced] : owners.map((o, b) => (o === 0 ? b : -1)).filter(b => b >= 0));
    }
    return boardSvg({ cells, owners, targets: lit, winBoards: win?.line ?? [], width, ...rest, className: 'pic-board' });
};

const SCENES = {
    // 目的：取った小盤を3つ並べる（朱が、左上から右下の斜めに3つ）
    goal: () => {
        const cells = cellsOf({
            0: 'XOOOXO.OX', 4: 'XXXOO....', 8: 'OXXXXOOXO', 1: 'OXO..X.O.', 2: 'O.X.O....', 3: '.XO.....O', 5: 'X....O...', 6: '.O.......', 7: 'X.O.XO...'
        });
        return `<div class="pic">${panel(draw(cells, { width: 190, label: '朱が、小盤を斜めに3つ並べた大盤' }))}${caption([
            `小盤の中で三目を作ると、その小盤を<b>取れます</b>`,
            `取った小盤を、大盤で<b>縦・横・斜めに3つ</b>並べたら勝ち`,
            `（図は${who(X, '朱')}が左上・真ん中・右下の小盤を取った）`
        ])}</div>`;
    },

    // 打つ小盤：打った位置が、次の人の小盤になる
    send: () => {
        const before = cellsOf({ 4: 'X...O....', 0: '.O.X.....', 2: '....O..X.' });
        // 朱が、真ん中の小盤の右上（位置2）に打つ → 藍は、右上の小盤（2）に打つ
        const after = [...before];
        after[4 * 9 + 2] = X;
        return `<div class="pic">${panel(`<span class="pic-step">${draw(before, { goal: [4 * 9 + 2], width: 128 })}<span class="pic-note">朱が、小盤の右上に打つ</span></span>${arrow}<span class="pic-step">${draw(after, { next: 4 * 9 + 2, put: [4 * 9 + 2], width: 128 })}<span class="pic-note">藍は、右上の小盤へ</span></span>`)}${caption([
            '中央の小盤の右上に打つと、次は<b>右上の小盤</b>',
            '次に打てる小盤は、<b>金色に光る</b>'
        ])}</div>`;
    },

    // 小盤を取る
    take: () => {
        const before = cellsOf({ 4: 'XX..O.O..', 0: 'O.X.....O' });
        const after = [...before];
        after[4 * 9 + 2] = X;
        return `<div class="pic">${panel(`<span class="pic-step">${draw(before, { targets: [4], goal: [4 * 9 + 2], width: 128 })}<span class="pic-note">あと1つで三目</span></span>${arrow}<span class="pic-step">${draw(after, { targets: [2], put: [4 * 9 + 2], width: 128 })}<span class="pic-note">小盤を取った</span></span>`)}${caption([
            `${who(X, '朱')}が真ん中の小盤で、上の段に3つ並べた`,
            '<b>取った小盤には、もう打てません</b>。大きな印がかぶさります'
        ])}</div>`;
    },

    // 送り先がもう決まっているとき：どこでもよい
    free: () => {
        // 藍の打った位置（中央）が送る先は、真ん中の小盤。そこはもう朱が取っている
        const cells = cellsOf({ 4: 'XXXOO....', 0: 'XO.X..O..', 6: '..X.XO.O.' });
        cells[0 * 9 + 4] = O;
        return `<div class="pic">${panel(draw(cells, { next: 0 * 9 + 4, put: [0 * 9 + 4], width: 170, label: '送り先の小盤が取られている場面' }))}${caption([
            '送り先の小盤が、<b>もう取られている・埋まっている</b>ときは、',
            '決まっていない<b>どの小盤にでも</b>打てます',
            '（図：藍が左上の小盤の中央に打った。送り先の真ん中の小盤は取られているので、残りの小盤が全部光る）'
        ])}</div>`;
    },

    // 引き分けの小盤
    drawn: () => {
        // 三目なしで埋まった小盤（左上）は、どちらの取り分でもない
        const cells = cellsOf({ 0: 'XOXXOOOXX', 4: 'XO.OX....', 8: 'XX.O.....' });
        return `<div class="pic">${panel(draw(cells, { targets: [], width: 170, label: '三目なしで埋まった小盤のある大盤' }))}${caption([
            '三目が出ないまま埋まった小盤は<b>引き分けの小盤</b>。灰色になり、もう打てません',
            'どちらの取り分にもならず、大盤の三目にも数えません',
            '決まっていない小盤がなくなって、三目も出ていなければ<b>引き分け</b>です'
        ])}</div>`;
    },

    // 気をつけること：送り先で、相手に小盤を取られる
    danger: () => {
        // 藍は右下の小盤（8）で、上の段に2つ並べている。朱が、どこかの小盤の右下（位置8）に打つと、藍は右下の小盤へ送られて、取られる
        const cells = cellsOf({ 8: 'OO..X....', 3: 'X.....O..' });
        return `<div class="pic">${panel(draw(cells, { targets: [8], goal: [8 * 9 + 2], put: [3 * 9 + 8], width: 170, label: '相手を、小盤を取れる小盤へ送り込む場面' }))}${caption([
            `${who(X, '朱')}が左の小盤の右下に打つと、${who(O, '藍')}は<b>右下の小盤</b>へ送られる`,
            `そこは藍があと1つで三目。点線の輪に打たれて<b>取られてしまう</b>`,
            '打つ前に、<b>送り先の小盤</b>も見ておきましょう'
        ])}</div>`;
    }
};

export const pic = (name) => SCENES[name]();

