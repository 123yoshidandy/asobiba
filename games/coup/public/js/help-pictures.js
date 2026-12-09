/**
 * 遊び方の図：画面と同じ札（cardHtml・backHtml）・役割の札（roleTag）・コイン（coinHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：claim / caught / proved / block / coup / lose
 */

import { cardHtml, backHtml, roleTag, coinHtml } from './art.js';
import { ROLES, ACTIONS, MUST_COUP } from './roles.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const face = (role, text = '', cls = '') => `<div class="pic-card">${cardHtml(role, { cls: `small ${cls}` })}${note(text)}</div>`;
const back = (text = '') => `<div class="pic-card">${backHtml('small')}${note(text)}</div>`;
// 名乗り：行動の名前と、名乗る役割の札（ui.js の st-action と同じ並び）
const say = (action, text = '') => `<div class="pic-card"><span class="pic-say"><b>${ACTIONS[action].name}</b>${roleTag(ACTIONS[action].claim)}${ACTIONS[action].cost ? coinHtml(`−${ACTIONS[action].cost}`) : ''}</span>${note(text)}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const mark = (text) => `<span class="pic-mark ng">✕ ${text}</span>`;

const SCENES = {
    // はったり：札を持っていなくても名乗れる
    claim: () => pic(`${back()}${back('伏せた2枚')}${arrow}${say('tax', '名乗る')}${caption([`持っていなくても名乗れる（はったり）`, `${ROLES.duke.name}の札がなくても「税」と言える`])}`),

    // チャレンジ（嘘だった）：名乗った人が1枚失い、行動は失敗する
    caught: () => pic(`${say('tax')}${arrow}${face('captain', `${ROLES.duke.name}ではない`)}${arrow}${face('captain', '1枚失う', 'lost')}${caption([`<b>嘘がばれた</b>：名乗った人が1枚失い、行動は失敗（払ったコインは戻る）`])}`),

    // チャレンジ（本当だった）：見せて山に戻して引き直す。チャレンジした人が1枚失う
    proved: () => pic(`${face('duke', '持っていた')}${arrow}${back('山に戻して引き直す')}${face('assassin', 'チャレンジした人', 'lost')}${caption([`<b>本当だった</b>：札を見せて山に戻し、引き直す。チャレンジした人が1枚失う`])}`),

    // ブロック：ブロックされた行動は失敗。払ったコインは戻らない
    block: () => pic(`${say('assassinate')}${arrow}${face('contessa', 'ブロック')}${arrow}${mark('失敗')}${caption([`${ROLES.contessa.name}でブロック。ブロックも名乗りなので、チャレンジできる`, `ブロックされると失敗。払った${ACTIONS.assassinate.cost}コインは<b>戻らない</b>`])}`),

    // クー：防げない。10コイン以上なら、クーしかできない
    coup: () => pic(`<div class="pic-card">${coinHtml(`−${ACTIONS.coup.cost}`, 'big')}${note('クー')}</div>${arrow}${face('captain', '1枚失う', 'lost')}${caption([`クー：${ACTIONS.coup.cost}コインを払って、1人の影響力を1つ失わせる。<b>ブロックできない</b>`, `${MUST_COUP}コイン以上なら、クーしかできない`])}`),

    // 脱落：2枚とも失う
    lose: () => pic(`${face('duke', '', 'lost')}${face('contessa', '', 'lost')}${arrow}<span class="pic-mark ng">脱落</span>${caption(['伏せた2枚の札（影響力）を失うと脱落。最後まで残った人の勝ち'])}`)
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
