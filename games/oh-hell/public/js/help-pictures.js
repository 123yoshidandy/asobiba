/**
 * 遊び方の図：画面と同じトランプ（art.js の cardHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：goal / trump / bid / hook / follow / trick / score / rounds
 */

import { cardHtml, backHtml, suitIcon } from './art.js';
import { EXACT_BONUS, maxHand, roundSizes, roundPoints, trickWinner } from './game.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const card = (c, text = '', cls = '') => `<div class="pic-card">${cardHtml(c, { cls })}${note(text)}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const ngNote = (text) => `<span class="pic-mark ng">✕ ${text}</span>`;
const row = (cards, cls = '') => `<span class="pic-row">${cards.map(c => cardHtml(c, { cls })).join('')}</span>`;
const bidChip = (n, cls = '') => `<span class="bidchip ${cls}"><i>宣</i>${n}</span>`;
const who = (name, chip) => `<div class="pic-card">${chip}${note(name)}</div>`;

const SCENES = {
    // 目的：取れそうな数を宣言し、ぴったり取る
    goal: () => pic(`<div class="pic-card">${row(['AS', 'KH', '3C'])}${note('手札')}</div>${arrow}<div class="pic-card">${bidChip(2)}${note('2つ取ると宣言')}</div>${caption(['宣言どおりの数だけ取れたら得点', '多くても少なくても0点'])}`),

    // 切り札：山札の一番上をめくる
    trump: () => pic(`<div class="pic-card">${backHtml()}${note('山札')}</div>${arrow}${card('7S', 'めくった札')}${arrow}<div class="pic-card"><span class="trump-chip big">${suitIcon('S')}</span>${note('切り札はスペード')}</div>${caption(['めくった札のスートが、このラウンドの切り札'])}`),

    // 宣言：親の左隣から時計回り。親は最後
    bid: () => pic(`${who('1番目', bidChip(1))}${who('2番目', bidChip(0))}${who('3番目', bidChip(1))}${who('4番目（親）', bidChip('?', 'none'))}${caption(['親の左隣から順に宣言', '親は最後に宣言する'])}`),

    // 親の制限：合計が手札の枚数と同じになる数は宣言できない
    hook: () => pic(`<div class="pic-card"><span class="pic-row">${bidChip(1)}${bidChip(0)}${bidChip(1)}</span>${note('3人の宣言：合計2')}</div>${arrow}<div class="pic-card"><span class="pic-row">${bidChip(0)}${bidChip(1, 'miss')}${bidChip(2)}</span>${ngNote('1はだめ（合計が3）')}</div>${caption(['手札が3枚のとき、親は合計が3になる数を宣言できない', '必ず、誰かが外れる'])}`),

    // 出す：最初の札と同じスートを出す
    follow: () => pic(`${card('7C', '最初の札')}${arrow}<div class="pic-card"><span class="pic-row">${cardHtml('3C')}${cardHtml('9C')}${cardHtml('KH', { cls: 'pic-ng' })}</span>${ngNote('ハートは出せない')}</div>${caption(['最初の札と同じスート（クラブ）を出す', '持っていなければ、何を出してもよい'])}`),

    // 勝ち札：切り札があれば一番高い切り札。なければ最初のスートで一番高い札
    trick: () => {
        const trick = [{ seat: 0, card: '7C' }, { seat: 1, card: '9C' }, { seat: 2, card: '3S' }, { seat: 3, card: 'KC' }];
        const win = trickWinner(trick, 'S');
        return pic(`${trick.map((t, i) => card(t.card, `${i + 1}番目${t.seat === win ? '（取る）' : ''}`, t.seat === win ? 'pic-win' : '')).join('')}${caption(['切り札（スペード）が出たので、スペードの3が取る', '切り札がなければ、クラブで一番高い K'])}`);
    },

    // 点：ぴったりなら 10点＋取った数。外れたら 0点
    score: () => pic(`<div class="pic-card"><span class="pic-row">${bidChip(2)}<span class="bidchip ok"><i>取</i>2</span></span><span class="pic-score best">+${roundPoints(2, 2)}</span>${note(`ぴったり：${EXACT_BONUS}＋2`)}</div><div class="pic-card"><span class="pic-row">${bidChip(2)}<span class="bidchip over"><i>取</i>3</span></span><span class="pic-score">0</span>${note('多くても0点')}</div>${caption(['宣言と取った数が同じなら、10点＋取った数', '0 と宣言して1つも取らなければ、10点'])}`),

    // ラウンド：手札が1枚から最大まで増え、また1枚まで減る
    rounds: () => {
        const sizes = roundSizes(4, 'full');
        const chips = sizes.map(n => `<b>${n}</b>`).join('');
        return pic(`<div class="pic-card"><span class="pic-sizes">${chips}</span>${note(`4人のとき（最大${maxHand(4)}枚）`)}</div>${caption(['1枚から1枚ずつ増え、最大になったら、また1枚まで減る', '「短縮」は2枚ずつ増減する'])}`);
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
