/**
 * 遊び方の図：画面と同じトランプ（art.js の cardHtml・backHtml・gridHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：goal / start / turn / place / points / column / end
 * 点・そろった列は、ゲームの判定（pointsOf・gridScore・matchedColumns）で決める
 */

import { cardHtml, backHtml, gridHtml } from './art.js';
import { pointsOf, gridScore } from './game.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const one = (card, text, cls = '') => `<div class="pic-card">${cardHtml(card, { cls })}${text}</div>`;
const back = (text) => `<div class="pic-card">${backHtml()}${text}</div>`;
const grid = (cards, text, cls = '') => `<div class="pic-card"><span class="pic-grid ${cls}">${gridHtml(cards, { cls: 'mini' })}</span>${note(text)}</div>`;
const score = (value, cls = '') => `<span class="pic-score ${cls}">${value}点</span>`;
const N = null;

const SCENES = {
    // 目的：6枚の点を少なく
    goal: () => {
        const cards = ['KS', 'KH', '2C', 'AD', '3S', '3H'];
        return pic(`${grid(cards, `${gridScore(cards)}点`)}${caption(['6枚の点を、できるだけ少なく', '点は低いほどよい', '3・6・9ホールの合計で競う'])}`);
    },

    // はじめ：伏せた6枚から、2枚だけ表にする
    start: () => {
        const after = [N, '7D', N, N, N, 'KC'];
        return pic(`${grid([N, N, N, N, N, N], '伏せた6枚')}${arrow}${grid(after, '2枚だけ表')}${caption(['どの2枚を表にするかは、自分で決める'])}`);
    },

    // 自分の番：山札から引くか、捨て札を取る
    turn: () => pic(`${back(note('山札から引く'))}<span class="pic-or">か</span>${one('9H', note('捨て札を取る'))}${caption(['どちらかで1枚手に入れる', '山札から引いた札は、自分だけが見る'])}`),

    // 置き方：入れ替える。山札から引いたときだけ、捨ててめくれる
    place: () => {
        const before = ['5D', N, 'QS', N, '8C', N];
        const swapped = ['5D', N, '3H', N, '8C', N];
        const flipped = ['5D', 'AH', 'QS', N, '8C', N];
        return pic(`${grid(before, '手札の6枚', 'tight')}${one('3H', note('手に入れた札'), 'pic-pick')}${arrow}${grid(swapped, '入れ替える（外した札は捨て札へ）')}`
            + `<div class="pic-sep"></div>${back(note('山札から引いた札'))}${arrow}${grid(flipped, '捨てて、伏せた1枚をめくる')}`
            + caption(['捨て札から取った札は、必ず入れ替える']));
    },

    // 得点：1枚ずつの点
    points: () => {
        const cards = ['KS', '2H', 'AD', '7C', 'QH'];
        return pic(`${cards.map(card => one(card, note(`${pointsOf(card)}点`), pointsOf(card) <= 1 ? 'pic-pick' : '')).join('')}${caption(['K は0点、<b>2は−2点</b>', 'A は1点、3〜10はその数', 'J・Q は10点'])}`);
    },

    // 同じ列：縦に同じ数字が並んだ列は0点
    column: () => {
        const mixed = ['7S', '9D', '4C', '7H', 'KH', '6D'];
        return pic(`${grid(mixed, `${gridScore(mixed)}点（左の列は7と7で0点）`)}${caption(['縦に同じ数字が並ぶと、その列の2枚は0点', '数字だけを見る（スートは問わない）'])}`);
    },

    // 終わり：6枚すべてが表になったら、ほかの人は最後に1手
    end: () => {
        const full = ['KS', '3D', '2C', 'KH', '5S', 'AH'];
        return pic(`${grid(full, `${gridScore(full)}点`)}${caption(['6枚すべてが表になった人が出たら', 'ほかの人は最後に1手ずつ', 'そのあと、全員の札をすべて表にして点を数える'])}`);
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
