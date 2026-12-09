/**
 * 遊び方の図：画面と同じ手札のカード（main.js の renderHand と同じ形）と、資源・コイン・盾・点の記号（card-text.js）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は help.js の文字列なので、pic(名前) が HTML の文字列を返し、help.js の中に直接入れる
 *   場面：turn / pass / trade / chain / military / science
 */

import { res, coin, shield, vp, sci, costHtml, effectHtml, COLOR_HEX } from './card-text.js';
import { CARD_BY_KEY, MILITARY_WIN } from './cards.js';

// main.js の renderHand と同じ形の手札のカード（押せないように div にする）
const card = (key, { note = '', status = '', extra = '' } = {}) => {
    const c = CARD_BY_KEY[key];
    return `<div class="pic-card"><div class="hand-card pic-hand ${extra}" style="--c:${COLOR_HEX[c.color]}">
        <span class="hc-top"><span class="hc-name">${c.name}</span><span class="hc-cost">${costHtml(c)}</span></span>
        <span class="hc-bottom"><span class="hc-effect">${effectHtml(c)}</span>${status}</span>
    </div>${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
};
const arrow = (ch = '→') => `<span class="pic-arrow" aria-hidden="true">${ch}</span>`;
const row = (body, extra = '') => `<div class="pic${extra ? ` ${extra}` : ''}">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const act = (label, body) => `<div class="pic-act"><span class="pic-tag">${label}</span>${body}</div>`;
const city = (name, body, extra = '') => `<div class="pic-city${extra ? ` ${extra}` : ''}"><b>${name}</b><span>${body}</span></div>`;

// 科学の例（city.js の科学の点と同じ数え方）
const SCI = { c: 2, g: 1, t: 1 };
const sciSets = Math.min(SCI.c, SCI.g, SCI.t);
const sciTotal = SCI.c ** 2 + SCI.g ** 2 + SCI.t ** 2 + 7 * sciSets;

const SCENES = {
    // 手番：1枚選んで、建てる・段階・捨てるのどれか
    turn: () => row(`${card('baths', { note: '選んだ1枚', extra: 'selected' })}${arrow()}<div class="pic-acts">
        ${act('建てる', `<span>${res('S')} を払う</span>`)}
        ${act('段階', '<span>伏せて1段</span>')}
        ${act('捨てる', `<span>${coin(3)} もらう</span>`)}
    </div>`),

    // 手札を渡す向き：第1・第3時代は左、第2時代は右
    pass: () => row(`<div class="pic-pass">
        <div class="pic-pass-row"><span class="pic-note">第1・第3時代</span>${city('左の隣', '')}${arrow('←')}${city('あなた', '手札', 'me')}</div>
        <div class="pic-pass-row"><span class="pic-note">第2時代</span>${city('あなた', '手札', 'me')}${arrow()}${city('右の隣', '')}</div>
    </div>${caption(['6回選んだら', '最後の1枚は捨てる'])}`),

    // 交易：足りない資源は、隣が生産していれば2コインで買う
    trade: () => row(`${card('baths', { note: '石が要る' })}<div class="pic-stack">${city('右の隣', `生産 ${res('S')}`)}<span class="pic-note">${coin(2)} 払って ${res('S')} を使う</span></div>${caption([
        `隣の ${res('S')} は減らない`,
        `交易所・市場があれば ${coin(1)}`
    ])}`),

    // 連鎖：前の時代の決まった建物があれば無料
    chain: () => row(`${card('baths', { note: '第1時代に建てた' })}${arrow()}${card('aqueduct', { note: '第2時代', status: '<span class="st st-free">連鎖で無料</span>' })}`, 'pic-tight'),

    // 軍事：両隣と盾を比べる（第2時代の例）
    military: () => row(`<div class="pic-versus">${city('左の隣', shield(1))}<b>VS</b>${city('あなた', shield(2), 'me')}<b>VS</b>${city('右の隣', shield(3))}</div>${caption([
        `左に勝ち ${vp(MILITARY_WIN[2])}（第2時代）`,
        `右に負け <span class="pic-tag out">-1点</span>`
    ])}`),

    // 科学：同じ記号の数の2乗の合計と、3種そろうごとに7点
    science: () => row(`<div class="pic-sci">${sci('c')}${sci('c')}${sci('g')}${sci('t')}</div>${caption([
        `${SCI.c}×${SCI.c} ＋ ${SCI.g}×${SCI.g} ＋ ${SCI.t}×${SCI.t} ＝ ${SCI.c ** 2 + SCI.g ** 2 + SCI.t ** 2}点`,
        `3種そろい ${sciSets}組 ＋${7 * sciSets}点 → 合計 ${vp(sciTotal)}`
    ])}`)
};

export const pic = (name) => SCENES[name]();
