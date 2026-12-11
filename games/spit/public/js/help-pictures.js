/**
 * 遊び方の図：画面と同じトランプ・列（art.js の cardHtml・columnHtml・backHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：layout / match / wrap / chain / flip / count
 * 出せるかどうかは、ゲームの判定（adjacent）で決める
 */

import { cardHtml, backHtml, columnHtml } from './art.js';
import { adjacent, COLUMNS } from './game.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const mark = (ok, text) => `<span class="pic-mark ${ok ? 'ok' : 'ng'}">${ok ? '○' : '✕'} ${text}</span>`;
const one = (card, text, cls = '') => `<div class="pic-card">${cardHtml(card, { cls })}${text}</div>`;
const stack = (cards, text) => `<div class="pic-card"><span class="pic-row tight">${cards.map(c => cardHtml(c)).join('')}</span>${note(text)}</div>`;

const SCENES = {
    // 並べ方：5列（1〜5枚、一番上だけ表）と、真ん中の2つの山
    layout: () => {
        const tops = ['4S', 'JD', '8H', '2C', 'QS'];
        const cols = tops.map((top, i) => columnHtml({ count: i + 1, top }, { side: 'me' })).join('');
        return pic(`<div class="pic-card"><span class="pic-cols">${cols}</span>${note('自分の5列（左から1〜5枚）')}</div>${caption([`${COLUMNS}列は、左から1枚・2枚・3枚・4枚・5枚`, '一番上の札だけ見える。出すと、下の札が表になる', '真ん中の2つの山に出していく'])}`);
    },

    // 出せる札：場の山の一番上と、数字が1つ違い
    match: () => {
        const top = '7H';
        const cards = [['6S', '1つ小さい'], ['8C', '1つ大きい'], ['7D', '同じ数字'], ['TS', '2つ違い']];
        return pic(`${one(top, note('場の山'))}${arrow}${cards.map(([card, text]) => {
            const ok = adjacent(card, top);
            return one(card, mark(ok, text), ok ? 'pic-pick' : 'pic-ng');
        }).join('')}${caption(['数字が1つ違う札だけ出せる', 'スートは関係ない'])}`);
    },

    // A と K はつながる
    wrap: () => {
        const top = 'KS';
        return pic(`${one(top, note('場の山'))}${arrow}${one('AH', mark(adjacent('AH', top), 'A は K の次'), 'pic-pick')}${one('QD', mark(adjacent('QD', top), 'Q は K の前'), 'pic-pick')}${caption(['A と K はつながっている（A → 2 … Q → K → A）'])}`);
    },

    // 続けて出す：1回の番に、何枚でも
    chain: () => {
        const mine = ['4S', '3D', '5H'];
        return pic(`${one('5C', note('場の山'))}${arrow}${one(mine[0], note('①'), 'pic-pick')}${arrow}${one(mine[1], note('②'), 'pic-pick')}${caption(['1回の番に、続けて何枚でも出せる', '出せる札がなくなると、相手の番', '止めたいときは「番を終える」。相手が出せない形で止めると有利'])}`);
    },

    // 行き詰まり：2人続けてパスしたら、山札をめくる
    flip: () => pic(`<div class="pic-card">${backHtml()}${note('自分の山札')}</div>${arrow}${one('6D', note('左の山に'))}${one('JC', note('右の山に'))}<div class="pic-card">${backHtml()}${note('相手の山札')}</div>${caption(['2人が続けて出せなければ、それぞれの山札の一番上をめくって、場の山に重ねる', '左の山には自分の札、右の山には相手の札が重なる'])}`),

    // 勝ち負け：先に出し切る。山札も尽きたら残りの札
    count: () => pic(`<div class="pic-card"><span class="pic-empty" aria-hidden="true"></span>${note('列が全部空')}</div>${arrow}<div class="pic-card"><span class="pic-score best">勝ち</span>${note('先に出し切る')}</div>${stack(['2C', '9H', 'KD'], '残り')}${caption(['行き詰まって山札もなくなったら、列と山札に残った札が少ない人の勝ち'])}`)
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
