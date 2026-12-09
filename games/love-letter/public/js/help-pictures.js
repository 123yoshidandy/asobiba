/**
 * 遊び方の図：画面と同じカード（cardFace・cardBack）と好意の印で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は help.js の文字列なので、pic(名前) が HTML の文字列を返し、help.js の中に直接入れる
 *   場面：setup / turn / guard / baron / countess / showdown / spy
 */

import { cardFace, cardBack } from './card-art.js';
import { SPY, GUARD, PRIEST, BARON, HANDMAID, PRINCE, KING, COUNTESS, PRINCESS, cardName } from './cards.js';

const card = (value, note = '', extra = '') => `<div class="pic-card">${cardFace(value, { size: 'mid', extra })}${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
const back = (note = '', extra = '') => `<div class="pic-card">${cardBack(`pic-back ${extra}`)}${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
const mini = (value) => cardFace(value, { size: 'mini' });
// main.js の hearts と同じ形（好意の印）
const hearts = (n) => `<span class="hearts">${Array.from({ length: n }, () => '<i class="on"></i>').join('')}</span>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const row = (body, extra = '') => `<div class="pic${extra ? ` ${extra}` : ''}">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const out = '<span class="pic-tag out">脱落</span>';

const SCENES = {
    // 準備：1枚を見ないで除外、全員に1枚ずつ
    setup: () => row(`${back('山札')}${back('除外', 'pic-aside')}${arrow}${back('あなた')}${back('相手')}`),

    // 手番：1枚引いて、2枚のうち1枚を出す
    turn: () => row(`${card(PRIEST, '手札')}${card(HANDMAID, '引いた', 'pic-new')}${arrow}<div class="pic-stack">${card(HANDMAID, '出す', 'pic-play')}<span class="pic-note">道化は手元に残る</span></div>`),

    // 兵士：兵士以外を言い当てる。当たれば脱落
    guard: () => row(`${card(GUARD, '出す')}${caption([
        `「${mini(PRINCESS)} ${cardName(PRINCESS)}？」と言う`,
        `当たり ${arrow} 相手は${out}`,
        `${mini(GUARD)} 兵士は言えない`
    ])}`),

    // 騎士：手札を比べ、小さい方が脱落
    baron: () => row(`${card(BARON, '出す')}${arrow}<div class="pic-versus">${card(PRINCE, 'あなた')}<b>VS</b>${card(PRIEST, '相手')}</div>${caption([`小さい ${mini(PRIEST)} が${out}`])}`, 'pic-wide'),

    // 大臣：将軍か魔術師と一緒なら、大臣を出す
    countess: () => row(`${card(COUNTESS, '出す', 'pic-play')}${card(KING)}${caption([
        `${mini(KING)} 将軍か ${mini(PRINCE)} 魔術師と`,
        '一緒なら、大臣を出す'
    ])}`),

    // 山札がなくなったら、手札の大きい人の勝ち
    showdown: () => row(`<div class="pic-versus">${card(KING, 'あなた', 'pic-win')}<b>VS</b>${card(BARON, '相手')}</div>${caption([
        '山札がなくなったら手札を見せる',
        `大きい方が ${hearts(1)} 1つ`
    ])}`),

    // スパイ：残った人のうち1人だけが出していれば、もう1つ
    spy: () => row(`${card(SPY, '出した')}${caption([
        '残った人のうち、出した（捨てた）のが',
        `自分だけなら ${hearts(1)} もう1つ`
    ])}`)
};

export const pic = (name) => SCENES[name]();
