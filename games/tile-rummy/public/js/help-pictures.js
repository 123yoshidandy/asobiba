/**
 * 遊び方の図：画面と同じタイル（art.js の tileHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：meld / joker / flow / initial / rearrange / score
 * 組になるか・最初の出しの合計・組み替えが通るか・得点は、ゲームの判定（analyzeSet・checkPlay・scoreGame・handPoints）から計算する
 */

import { tileHtml, backHtml } from './art.js';
import { analyzeSet, arrangeSet, checkPlay, scoreGame, handPoints, HAND_SIZE, INITIAL_POINTS } from './game.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const row = (tiles, { cls = '', values = null } = {}) => `<span class="pic-row ${cls}">${tiles.map((t, i) => tileHtml(t, { cls: 'sm', value: t[0] === 'J' && values ? values[i] : null })).join('')}</span>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const okMark = (text) => `<span class="pic-mark ok">○ ${text}</span>`;
const ngMark = (text) => `<span class="pic-mark ng">✕ ${text}</span>`;
const block = (inner, text = '') => `<div class="pic-tile-block">${inner}${note(text)}</div>`;

// tiles が組になるかを計算して、印を付ける
const tryMeld = (tiles, okText, ngText) => {
    const arranged = arrangeSet(tiles);
    return block(`${row(arranged ?? tiles, { cls: arranged ? '' : 'ng', values: arranged ? analyzeSet(arranged).values : null })}${arranged ? okMark(okText) : ngMark(ngText)}`);
};

const SCENES = {
    // 組：ランとグループ
    meld: () => pic(`${tryMeld(['R4a', 'R5a', 'R6a'], 'ラン', '')}${tryMeld(['B8a', 'B9a', 'B10a', 'B11a'], 'ランは長くてよい', '')}${tryMeld(['B7a', 'G7a', 'O7a'], 'グループ', '')}${tryMeld(['R7a', 'B7a', 'G7a', 'O7a'], 'グループは4枚まで', '')}${tryMeld(['R4a', 'B5a', 'R6a'], '', '色が違う')}${tryMeld(['R12a', 'R13a', 'R1a'], '', '13と1はつながらない')}${tryMeld(['R7a', 'R7b', 'B7a'], '', '同じ色が2枚')}${tryMeld(['R4a', 'R5a'], '', '3枚に満たない')}`),

    // ジョーカー：ランでは位置の数字、グループでは同じ数字
    joker: () => {
        const run = ['R5a', 'J1', 'R7a'];
        const group = ['B9a', 'J2', 'O9a'];
        return pic(`${block(row(run, { values: analyzeSet(run).values }), 'ランの真ん中で 6')}${block(row(group, { values: analyzeSet(group).values }), 'グループで 9')}${caption(['ジョーカーは、どのタイルの代わりにもなる', '手札に残ると、1枚で30点引かれる'])}`);
    },

    // 番の流れ：組んで出すか、山から引く
    flow: () => pic(`${block(`${row(['O3a', 'O4a', 'O5a'])}`, '①手札から組んで出す')}${arrow}${block(`<span class="pic-row">${backHtml('sm')}</span>`, '②出せなければ山から1枚引く')}${caption(['どちらか1つで、番が終わる', `最初は${HAND_SIZE}枚ずつ`])}`),

    // 最初の出し：合計30点以上
    initial: () => {
        const sums = (sets) => sets.reduce((sum, set) => sum + analyzeSet(set).points, 0);
        const big = [['R10a', 'R11a', 'R12a']];
        const small = [['B5a', 'B6a', 'B7a']];
        const two = [['B5a', 'B6a', 'B7a'], ['O4a', 'B4a', 'G4a']];
        const show = (sets, tag) => block(`<span class="pic-stack">${sets.map(set => row(set)).join('')}</span>${sums(sets) >= INITIAL_POINTS ? okMark(`合計${sums(sets)}点`) : ngMark(`合計${sums(sets)}点`)}`, tag);
        return pic(`${show(big, '1つの組で')}${show(small, '足りない')}${show(two, '組を合わせて')}${caption([`最初の出しは、<b>手札だけで作った組の合計が${INITIAL_POINTS}点以上</b>`, '場の組は、この番は動かせない'])}`);
    },

    // 組み替え：ランの端を外して、手札のタイルとグループにする
    rearrange: () => {
        const before = [['R3a', 'R4a', 'R5a', 'R6a']];
        const handTiles = ['B6a', 'O6a'];
        const after = [['R3a', 'R4a', 'R5a'], ['R6a', 'B6a', 'O6a']];
        const check = checkPlay({ table: before, hand: handTiles, melded: true, newTable: after });
        return pic(`${block(`${row(before[0])}<span class="pic-note">手札</span>${row(handTiles)}`, '組み替える前')}${arrow}${block(`<span class="pic-stack">${after.map(set => row(set)).join('')}</span>${check.ok ? okMark('どの組も正しい') : ngMark('')}`, '組み替えたあと')}${caption(['ランの端の 6 を外して、手札の 6 とグループにする', '場にあったタイルは、手札には戻さない'])}`);
    },

    // 点：上がった人が、ほかの人の残りをもらう
    score: () => {
        const hands = { b: ['R5a', 'O12a'], c: ['G3a', 'J1'] };
        const points = [0, handPoints(hands.b), handPoints(hands.c)];
        const result = scoreGame(points, 0);
        return pic(`${block(row(hands.b), `残り ${points[1]}点`)}${block(row(hands.c), `残り ${points[2]}点（ジョーカーは30点）`)}${caption([
            `上がった人が <b>${points[1]}＋${points[2]}＝${result.deltas[0]}点</b> をもらう`,
            'ほかの人は、自分の残りの点を引かれる'
        ])}`);
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
