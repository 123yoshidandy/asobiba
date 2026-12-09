/**
 * 遊び方の図：画面と同じ豆のカード（beanCard）・畑（fieldHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は help.js の文字列なので、pic(名前) が HTML の文字列を返し、help.js の中に直接入れる
 *   場面：plant / rule / trade / draw / sell / sellng / end
 */

import { beanCard, fieldHtml, sym, amountHtml } from './art.js';
import { BEANS, DRAW_END, DRAW_FACE_UP, FIELD_PRICE, canHarvestField, coinsFor, setupFor } from './cards.js';

const bean = (type, extra = '') => beanCard(type, { cls: `small ${extra}`, table: false });
const field = (f, extra = '') => `<div class="field pic-field ${extra}">${fieldHtml(f) || '<span class="empty-field">空き</span>'}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const note = (text) => `<span class="pic-note">${text}</span>`;
const ok = (text) => `<span class="pic-mark ok">○ ${text}</span>`;
const ng = (text) => `<span class="pic-mark ng">✕ ${text}</span>`;
const row = (body, extra = '') => `<div class="pic${extra ? ` ${extra}` : ''}">${body}</div>`;
const line = (body) => `<div class="pic-line">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(l => `<div>${l}</div>`).join('')}</div>`;

const SCENES = {
    // 植える：手札の一番前（左）から
    plant: () => row(`<div class="pic-stack"><div class="pic-hand">${bean('chili', 'pic-front')}${bean('blue')}${bean('blue')}${bean('soy')}</div>${note('手札（左が一番前）')}</div>${arrow}${field({ type: 'chili', n: 1 })}${caption(['一番前の1枚を植える', '続けてもう1枚植えてもよい'])}`),

    // 畑の決まり：同じ種類の畑にだけ植えられる（なければ空いた畑。遊び方の文に書いてある）
    rule: () => row(`<div class="pic-stack">${line(`${bean('chili')}${arrow}${field({ type: 'chili', n: 2 })}${ok('同じ種類')}`)}${line(`${bean('blue')}<span class="pic-arrow ng" aria-hidden="true">✕</span>${field({ type: 'chili', n: 2 })}${ng('別の種類')}`)}</div>`),

    // 表にして取引：山から2枚を表にし、手番の人が手札と一緒に出して交換する
    trade: () => row(`<div class="pic-stack"><div class="pic-hand pic-face">${bean('stink')}${bean('red')}</div>${note(`山から${DRAW_FACE_UP}枚を表に`)}</div><span class="pic-arrow" aria-hidden="true">⇄</span><div class="pic-stack">${bean('blue')}${note('相手の手札')}</div>${caption(['交換でも、あげるだけでもよい', 'もらった豆は全部植える'])}`),

    // 引く：手番の最後に、山から3枚を手札の後ろへ
    draw: () => row(`<div class="pic-stack"><div class="pic-hand">${bean('soy')}${bean('blue')}${Array.from({ length: DRAW_END }, (_, i) => bean(['chili', 'red', 'stink'][i], 'pic-new')).join('')}</div><div class="pic-hand-note"><span>手札の前</span><span>引いた${DRAW_END}枚は後ろへ</span></div></div>`),

    // 売る：表の枚数で金になる（金は coinsFor と同じ）
    sell: () => {
        const n = BEANS.chili.steps[1];
        return row(`${field({ type: 'chili', n })}${arrow}${amountHtml('coin', coinsFor('chili', n))}${caption([`チリ${n}枚 ${arrow} ${coinsFor('chili', n)}金`, '畑の豆は全部売る'])}`);
    },

    // 1枚だけの畑は、ほかに2枚以上の畑があれば売れない（canHarvestField と同じ判定）
    sellng: () => {
        const fields = [{ type: 'blue', n: 1 }, { type: 'chili', n: 3 }];
        const mark = (i) => (canHarvestField(fields, i) ? ok('売れる') : ng('売れない'));
        return row(`${fields.map((f, i) => `<div class="pic-stack">${field(f)}${mark(i)}</div>`).join('')}${caption(['1枚だけの畑は、ほかに2枚以上の畑があるうちは売れない'])}`);
    },

    // 終わり：山が3回なくなったら（3人は2回）
    end: () => {
        const n = setupFor(4).exhaustLimit;
        const decks = Array.from({ length: n }, (_, i) => `<span class="pic-deck">${sym('card')}<b>${i + 1}回目</b></span>`).join('');
        return row(`${decks}${caption([`山が${n}回なくなったら終わり（3人は${setupFor(3).exhaustLimit}回）`, '畑を売って、金が多い人の勝ち'])}`);
    },

    // 3つ目の畑：4〜5人は3金で買える
    buy: () => row(`<span class="pic-field-buy">${sym('field')}<span>畑を買う<br>${FIELD_PRICE}金</span></span>${caption(['4〜5人は、3つ目の畑を買える'])}`)
};

export const pic = (name) => SCENES[name]();
