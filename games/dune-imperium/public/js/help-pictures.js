/**
 * 遊び方の図：盤面と同じ部品（手札のカード・盤の場所・エージェント・資源の玉・剣の印）で、小さな場面を描く
 * help.js の文字列の中に ${pic('agent')} のように直接書く（docs/help-pictures.md）
 *   場面：agent / combat / reveal / battle / influence / sell
 * カードと場所の部品は ui.js から使う（ui.js とは互いに読み込み合うが、どちらも呼ぶのは画面を作ったあとなので問題ない）
 */

import { cardHtml, shortText, shortCost, SWORD, COLORS } from './ui.js';
import Game from './game.js';
import { CARD_BY_ID, SPACE_BY_ID, FACTION_SHORT, MAX_INFLUENCE, SELL_RATES } from './cards.js';

const ME = 0, OTHER = 1;

// 図の中では押せないので、ボタンを span にする
const card = (id, cls = '') => cardHtml(id, { cls }).replace('<button type="button"', '<span').replace(/<\/button>\s*$/, '</span>');

// 盤の場所（ui.js の renderBoard の tile と同じ形。who：置いた人）
function space(id, { who = [], cls = '' } = {}) {
    const s = SPACE_BY_ID[id];
    const cost = s.cost ? `<span class="sp-cost">${shortCost(s.cost)}</span>` : '';
    const agents = who.map(seat => `<i class="agent on" style="--c:${COLORS[seat]}"></i>`).join('');
    return `<span class="sp ic-${s.icon}${s.combat ? ' combat' : ''}${who.length ? ' taken' : ''} ${cls}">
        <span class="sp-name">${s.name}</span>
        <span class="sp-gain">${cost}${shortText(s.effects)}</span>
        ${s.combat ? SWORD : ''}<span class="sp-occ">${agents}</span></span>`;
}

const troops = (seat, n) => `<span class="pic-troops">${Array.from({ length: n }, () => `<i class="pic-troop" style="--c:${COLORS[seat]}"></i>`).join('')}</span>`;
const rs = (k) => `<i class="rs ${k}"></i>`;
const panel = (body, cls = '') => `<div class="pic-panel ${cls}">${body}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const OK = '<span class="pic-mark ok" aria-label="送れる">○</span>';
const NG = '<span class="pic-mark ng" aria-label="送れない">✕</span>';
const line = (body, text) => `<div class="pic-line">${body}<span>${text}</span></div>`;

// 公開した手札の説得と剣の合計
const revealSum = (ids, key) => ids.reduce((sum, id) => sum + CARD_BY_ID[id].reveal.reduce((s, e) => s + (e[key] ?? 0), 0), 0);

const SCENES = {
    // エージェントを送る：カードの印と同じ印の、空いている場所へ
    agent: () => `<div class="pic pic-stack">
        ${line(`${panel(`${card('recon', 'pic-sel')}${arrow}${space('arrakeen', { who: [ME] })}`)}${OK}`, '印（都）が同じ')}
        ${line(`${panel(space('carthag', { who: [OTHER] }))}${NG}`, '同じ印でも、ほかの人がいる場所には送れない')}</div>`,

    // 紛争の場所：その番に得た部隊と、駐屯地の部隊を2つまで
    combat: () => {
        const gained = SPACE_BY_ID.hardy.effects.find(e => e.troops).troops;
        return `<div class="pic">${panel(`${space('hardy', { who: [ME] })}${arrow}<span class="pic-conflict">${SWORD}紛争${troops(ME, gained + 2)}</span>`)}
            ${caption([`得た部隊${gained}つ＋駐屯地から2つ`, `= 紛争に<b>${gained + 2}つ</b>`])}</div>`;
    },

    // 公開：説得で買い、剣は戦力へ
    reveal: () => {
        const hand = ['convincing', 'dagger', 'dunePlanet'];
        return `<div class="pic">${panel(hand.map(id => card(id)).join(''))}
            ${caption([`説得 <b>${revealSum(hand, 'persuasion')}</b> でカードを買う`, `剣 <b>${revealSum(hand, 'swords')}</b> は紛争の戦力に`])}</div>`;
    },

    // 戦い：部隊1つにつき2と、剣の合計
    battle: () => {
        const players = [{ troopsIn: 3, swords: 1 }, { troopsIn: 3, swords: 0 }];
        const strength = (seat) => Game.prototype.strength.call({ players }, seat);
        const row = (seat) => `<div class="pic-fighter">${troops(seat, players[seat].troopsIn)}${players[seat].swords ? `<span class="swd">剣${players[seat].swords}</span>` : ''}<b class="pic-str" style="--c:${COLORS[seat]}">${strength(seat)}</b></div>`;
        return `<div class="pic">${panel(`<span class="pic-conflict pic-col">${SWORD}${row(ME)}${row(OTHER)}</span>`)}
            ${caption([`3 × 2 + 1 = <b>${strength(ME)}</b>（1位）`, `3 × 2 = <b>${strength(OTHER)}</b>（2位）`, '剣が多くても、部隊がいなければ0'])}</div>`;
    },

    // 影響力：2で1点、4で褒美、4以上で一番なら同盟
    influence: () => {
        const cells = Array.from({ length: MAX_INFLUENCE + 1 }, (_, i) => {
            const note = { 2: '1点', 4: '褒美' }[i] ?? '';
            const mark = i === 4 ? `<i class="mk ally" style="--c:${COLORS[ME]}">${i}</i>` : '';
            return `<span class="pic-step${note ? ' pic-key' : ''}"><span class="pic-num">${i}</span>${mark}<span class="pic-note">${note}</span></span>`;
        }).join('');
        return `<div class="pic">${panel(`<span class="ic ic-fremen">${FACTION_SHORT.fremen[0]}</span><span class="pic-track">${cells}</span>`)}
            ${caption(['影響力4以上で一番なら同盟（金の輪）', '同盟は1点。追い越されると移る'])}</div>`;
    },

    // メランジの売却
    sell: () => `<div class="pic">${panel(`<span class="pic-rates">${Object.entries(SELL_RATES).map(([spice, solari]) => `<span>${rs('spice')}${spice} → ${rs('solari')}<b>${solari}</b></span>`).join('')}</span>`)}
        ${caption(['スパイスの数を選んで、ソラリに換える'])}</div>`
};

export const pic = (name) => SCENES[name]();
