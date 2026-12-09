/**
 * 遊び方の図：画面と同じカード（art.js の cardHtml）と効果の印・権威で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の <div data-pic="名前"> に renderHelpPictures(root) で中身を入れる
 *   場面：goal / play / buy / ally / outpost / scrap
 * カードの中の絵の入れ物も class="pic"（span）なので、図の入れ物は div.pic で区別する（style.css）
 */

import { CARDS, STARTING_AUTHORITY } from './cards.js';
import { cardHtml } from './art.js';

const card = (key, note = '', cls = '') => `<div class="pic-card">${cardHtml(key, { cls })}${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
const arrow = (text = '→') => `<span class="pic-arrow" aria-hidden="true">${text}</span>`;
const panel = (body) => `<div class="pic-panel" aria-hidden="true">${body}</div>`;
const row = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const chip = (kind, n) => `<b class="fx-${kind}">${n}</b>`;
const authority = (n, note) => `<div class="pic-card"><span class="pic-auth">${n}</span><span class="pic-note">${note}</span></div>`;
const ng = '<span class="pic-mark ng">✕</span>';
// できないカード：薄くして ✕ を重ねる（色だけで区別しない）
const offCard = (key, note = '') => `<div class="pic-card"><div class="pic-off-wrap">${cardHtml(key, { cls: 'pic-off' })}${ng}</div>${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;

// カードの主の効果の数（交易・戦闘）を足す
const sum = (keys, kind) => keys.reduce((total, key) => total + CARDS[key].primary.reduce((s, e) => s + (e[kind] ?? 0), 0), 0);
const firstOf = (effects, kind) => effects.find(e => e[kind] !== undefined)?.[kind];

const SCENES = {
    // 目的：戦闘で相手の権威を減らし、0にしたら勝ち
    goal: () => {
        const hit = firstOf(CARDS.blobFighter.primary, 'combat');
        return row(`${panel(`${chip('c', hit)}${arrow()}${authority(STARTING_AUTHORITY, '相手の権威')}${arrow()}${authority(STARTING_AUTHORITY - hit, '')}`)}${caption([
            `権威は${STARTING_AUTHORITY}から`,
            '戦闘のぶん減り、0で負け'
        ])}`);
    },

    // 手番：手札を出すと、交易と戦闘がたまる
    play: () => {
        const hand = ['scout', 'scout', 'viper'];
        return row(`${panel(`${hand.map(key => card(key)).join('')}${arrow()}<span class="pic-pool">${chip('t', sum(hand, 'trade'))}${chip('c', sum(hand, 'combat'))}</span>`)}${caption([
            `${CARDS.scout.name}は交易 ${chip('t', sum(['scout'], 'trade'))}、${CARDS.viper.name}は戦闘 ${chip('c', sum(['viper'], 'combat'))}`,
            '出すとすぐにたまる'
        ])}`);
    },

    // 獲得：交易で列のカードを獲得する。足りないものは獲得できない
    buy: () => {
        const trade = sum(['scout', 'scout', 'scout'], 'trade');
        return row(`${panel(`<span class="pic-pool">${chip('t', trade)}</span>${arrow()}${card('cutter', '獲得', 'pic-pick')}${offCard('flagship', '足りない')}`)}${caption([
            `交易 ${chip('t', trade)} で、費用${CARDS.cutter.cost}の${CARDS.cutter.name}を獲得（捨て札へ）`,
            `費用${CARDS.flagship.cost}の${CARDS.flagship.name}は ✕`
        ])}`);
    },

    // 同盟：同じ勢力が場にほかにあると、同盟の効果も出る
    ally: () => row(`${panel(`${card('cutter', '', 'pic-ally')}<span class="pic-plus">＋</span>${card('flagship', '', 'pic-ally')}`)}${caption([
        'どちらも交易連合なので、印の付いた同盟の効果も出る',
        `${CARDS.cutter.name}は戦闘 ${chip('c', CARDS.cutter.ally[0].combat)}・${CARDS.flagship.name}は権威 ${chip('a', CARDS.flagship.ally[0].authority)}`
    ])}`),

    // 前哨：前哨がある間は、ほかの基地も権威も攻撃できない
    outpost: () => row(`${panel(`${card('tradingPost', '前哨', 'pic-pick')}${offCard('theHive', '基地')}${authority(STARTING_AUTHORITY, '権威')}`)}${caption([
        `前哨の${CARDS.tradingPost.name}（耐久${CARDS.tradingPost.defense}）を先に壊す`,
        'それまで、ほかの基地も権威も攻撃できない'
    ])}`),

    // 廃棄：場のカードを廃棄すると、廃棄の効果が出る
    scrap: () => row(`${panel(`${card('ram', '場', 'pic-scrap')}${arrow()}<span class="pic-pool">${chip('t', firstOf(CARDS.ram.scrap, 'trade'))}</span>`)}${caption([
        `${CARDS.ram.name}を廃棄すると交易 ${chip('t', firstOf(CARDS.ram.scrap, 'trade'))}`,
        'カードはゲームから取り除く（エクスプローラーは山に戻る）'
    ])}`)
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => {
        const scene = SCENES[el.dataset.pic];
        if (scene) el.innerHTML = scene();
    });
}
