/**
 * 遊び方の図：画面と同じ部品（施設の札・市場のカード・ランドマーク・サイコロ・コイン）で、小さな場面を描く
 * index.html の [data-pic] の中に描く（docs/help-pictures.md）
 *   場面：goal / roll / build / others / red / purple / order / factory
 */

import { cardHtml, chipHtml, landmarkHtml, dieHtml, coinHtml } from './art.js';
import { ESTABLISHMENTS, LANDMARK_ORDER, STARTING_CARDS, STARTING_COINS } from './cards.js';

const E = ESTABLISHMENTS;
// 札（mark：'hit' で働く、'off' で働かない）
const chip = (key, mark = '') => mark === 'off'
    ? `<span class="pic-off">${chipHtml(key, 1)}<span class="pic-x" aria-hidden="true">✕</span></span>`
    : chipHtml(key, 1).replace('class="chip ', `class="chip ${mark} `);
const coin = (v) => coinHtml(v);
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const note = (text) => `<span class="pic-note">${text}</span>`;
const row = (body) => `<div class="pic-row">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;

const SCENES = {
    // 目的：はじめは麦畑とパン屋と3コイン。ランドマーク4つを完成させれば勝ち
    goal: () => `<div class="pic pic-stack">
        ${row(`${note('はじめ')}${Object.keys(STARTING_CARDS).map(k => chip(k)).join('')}${coin(STARTING_COINS)}`)}
        ${row(`${note('ゴール')}${LANDMARK_ORDER.map((k, i) => landmarkHtml(k, i === 0)).join('')}`)}
        ${caption(['ランドマーク4つを建てきれば勝ち（駅は建てた所）'])}</div>`,

    // 手番：振る → 出た目の施設が働く
    roll: () => `<div class="pic">${dieHtml(2)}${arrow}<div class="pic-panel">${chip('wheat')}${chip('ranch', 'hit')}${chip('bakery', 'hit')}</div>${caption([
        '2の札が働く',
        `牧場 ${coin(`+${E.ranch.gain}`)}・パン屋 ${coin(`+${E.bakery.gain}`)}`
    ])}</div>`,

    // 建てる：コインを払って、市場から1つ
    build: () => `<div class="pic"><div class="pic-panel pic-market">${cardHtml('cafe')}${cardHtml('forest', { cls: 'pic-pick' })}${cardHtml('mine', { cls: 'pic-dim' })}</div>${caption([
        `手持ち ${coin(3)} なら`,
        `森林（${coin(E.forest.cost)}）まで建てられる`,
        `鉱山（${coin(E.mine.cost)}）は足りない`
    ])}</div>`,

    // ほかの人の番：青は働く、緑は働かない
    others: () => `<div class="pic pic-stack">
        ${row(`${note('相手が')}${dieHtml(2)}${note('を出した')}`)}
        ${row(`${chip('ranch', 'hit')}<span>青：誰の番でも ${coin(`+${E.ranch.gain}`)}</span>`)}
        ${row(`${chip('bakery', 'off')}<span>緑：自分の番だけ。働かない</span>`)}</div>`,

    // 赤：ほかの人が出したら、その人から
    red: () => `<div class="pic pic-stack">
        ${row(`${note('相手が')}${dieHtml(3)}${note('を出した')}`)}
        ${row(`${chip('cafe', 'hit')}<span>赤：相手から ${coin(E.cafe.gain)} もらう</span>`)}</div>`,

    // 紫：自分の番だけ、ほかの人から
    purple: () => `<div class="pic">${dieHtml(6)}${arrow}${chip('stadium', 'hit')}${caption([
        `スタジアム：ほかの全員から ${coin(E.stadium.gain)} ずつ`,
        '紫は同じものを1つまで'
    ])}</div>`,

    // 順番：赤が先。払えない分は払わずに済む
    order: () => `<div class="pic pic-stack">
        ${row(`${note('自分が')}${dieHtml(3)}${note(`を出した（手持ち ${coin(0)}）`)}`)}
        ${row(`${note('① 赤')}${chip('cafe', 'off')}<span>相手のカフェ：払えないので 0</span>`)}
        ${row(`${note('② 緑')}${chip('bakery', 'hit')}<span>自分のパン屋 ${coin(`+${E.bakery.gain}`)}</span>`)}</div>`,

    // 工場：自分の牧場1つにつき3コイン
    factory: () => `<div class="pic">${dieHtml(4)}${dieHtml(3)}${arrow}${chip('cheese', 'hit')}<div class="pic-panel">${chip('ranch')}${chip('ranch')}</div>${caption([
        '4+3=7（駅で2個振る）',
        `チーズ工場：牧場1つにつき ${coin(E.cheese.gain)}`,
        `牧場2つなら ${E.cheese.gain}×2 = ${coin(E.cheese.gain * 2)}`
    ])}</div>`
};

// root の中の [data-pic] に図を描く
export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const draw = SCENES[node.dataset.pic];
        if (draw) node.innerHTML = draw();
    });
}
