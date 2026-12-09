/**
 * 遊び方の図：画面と同じ小さなカード・段階のアイコン・商品の印で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は help.js の文字列なので、pic(名前) が HTML の文字列を返し、help.js の中に直接入れる
 *   場面：phases / explore / develop / settle / goods / trade / end
 */

import { cardOf, GOODS, GOOD_NAMES, TRADE_VALUE } from './cards.js';
import { shortText } from './card-text.js';
import { phaseIcon, goodDot, chipIcon, swordIcon, GOOD_COLORS } from './art.js';
import { PHASE_NAMES, TABLEAU_END, CHIPS_PER_PLAYER } from './game.js';

// main.js の cardHtml と同じ形（図の中なのでボタンにはしない）
const cardHtml = (key, { cls = '', good = false } = {}) => {
    const c = cardOf(key);
    const kind = c.type === 'dev' ? 'dev' : c.good ?? 'none';
    const classes = ['card', `k-${kind}`, c.type, c.flags?.includes('military') ? 'military' : '', c.flags?.includes('windfall') ? 'windfall' : '', c.cost === 6 && c.type === 'dev' ? 'six' : '', cls].join(' ');
    return `<div class="${classes}">
        <span class="c-top"><span class="c-cost">${c.cost}</span><span class="c-vp">${c.vp}${c.bonus ? '+' : ''}</span></span>
        <span class="c-name">${c.name}</span>
        <span class="c-pw">${shortText(key).map(t => `<span>${t}</span>`).join('')}</span>
        ${good ? `<span class="good-cube" style="--g:${GOOD_COLORS[c.good]}"></span>` : ''}
    </div>`;
};

const card = (key, note = '', opts = {}) => `<div class="pic-card">${cardHtml(key, opts)}${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
// できない・捨てるカード：薄くして ✕ を重ねる（色だけで区別しない）
const offCard = (key, note = '') => `<div class="pic-card"><div class="pic-off-wrap">${cardHtml(key, { cls: 'pic-off' })}<span class="pic-mark ng">✕</span></div>${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
const arrow = (text = '→') => `<span class="pic-arrow" aria-hidden="true">${text}</span>`;
const panel = (body) => `<div class="pic-panel" aria-hidden="true">${body}</div>`;
const row = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;

const military = (key) => cardOf(key).powers.find(p => p.phase === 3 && p.code.length === 1 && p.code[0] === 'EXTRA_MILITARY').value;

const SCENES = {
    // 段階：だれかが選んだ段階だけを、決まった順に全員で行う
    phases: () => {
        const order = ['explore', 'develop', 'settle', 'consume', 'produce'];
        const chosen = { develop: 'あなた', settle: '相手' };
        return row(`${panel(order.map(ph => `<div class="pic-phase ${chosen[ph] ? 'on' : 'off'}">${phaseIcon(ph)}<span>${PHASE_NAMES[ph]}</span><span class="pic-note">${chosen[ph] ?? 'なし'}</span></div>`).join(''))}${caption([
            `あなたが${PHASE_NAMES.develop}、相手が${PHASE_NAMES.settle}を選んだら、この2つだけを全員で行う`,
            'ボーナスは選んだ人だけ'
        ])}`);
    },

    // 探索：2枚引いて1枚残す
    explore: () => row(`${panel(`${card('publicWorks', '残す', { cls: 'pic-pick' })}${offCard('cometZone', '捨てる')}`)}${caption([
        '2枚引いて、1枚を手札に残す',
        '残りは捨てる'
    ])}`),

    // 開発：費用の枚数だけ、ほかの手札を捨てて払う
    develop: () => {
        const dev = cardOf('colonyShip');
        return row(`${panel(`${card('colonyShip', '置く', { cls: 'pic-pick' })}${arrow('＋')}${offCard('gemWorld', '払う')}${offCard('expeditionForce', '払う')}`)}${caption([
            `費用${dev.cost}なら、ほかの手札を${dev.cost}枚捨てる`,
            `開発を選んだ人は${dev.cost - 1}枚でよい`
        ])}`);
    },

    // 入植：軍事の世界は、軍事力が防御以上なら払わずに置ける
    settle: () => {
        const power = military('newSparta');
        const world = cardOf('rebelMiners');
        return row(`${panel(`${card('newSparta', '場')}<span class="pic-vs">${swordIcon}${power} ≧ ${world.cost}</span>${card('rebelMiners', '置ける', { cls: 'pic-pick' })}`)}${caption([
            `赤い枠は軍事の世界。軍事力 ${swordIcon}${power} が防御 ${world.cost} 以上なので、手札で払わずに置ける`
        ])}`);
    },

    // 商品：生産の世界は生産で、ウィンドフォールの世界（点線の枠）は置いたときに商品が載る
    goods: () => row(`${panel(`${card('gemWorld', '生産', { good: true })}${card('rebelFuelCache', 'ウィンドフォール', { good: true })}`)}${caption([
        '右下の四角が載った商品（1つの世界に1つまで）',
        '点線の枠はウィンドフォールの世界'
    ])}`),

    // 交易：商品を1つ売ると、種類ごとの枚数を引く
    trade: () => row(`${panel(GOODS.map(g => `<div class="pic-good">${goodDot(g)}<span>${GOOD_NAMES[g]}</span><b>${TRADE_VALUE[g]}枚</b></div>`).join(''))}${caption([
        '交易で商品を1つ売ると、種類ごとの枚数を引く'
    ])}`),

    // ゲームの終わり：場札が12枚か、勝利点チップが尽きる
    end: () => row(`${panel(`<span class="pic-stat">場 ${TABLEAU_END}/${TABLEAU_END}</span><span class="pic-or">または</span><span class="pic-stat">${chipIcon} 0</span>`)}${caption([
        `だれかの場札が${TABLEAU_END}枚か、チップ（人数×${CHIPS_PER_PLAYER}）が尽きる`,
        '→ そのラウンドの終わりで終了'
    ])}`)
};

export const pic = (name) => SCENES[name]();
