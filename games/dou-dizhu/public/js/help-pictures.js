/**
 * 遊び方の図：画面と同じトランプ（art.js の cardHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：strength / bid / roles / shapes / runs / follow / bomb / score
 * 出せる・出せないの印や点は、ゲームの判定（analyzePlay・whyNot・beats・settleScore など）から計算する
 */

import { cardHtml, backHtml } from './art.js';
import {
    HAND_SIZE, BOTTOM_SIZE, MAX_BID, analyzePlay, whyNot, beats, shapeText, settleScore, SMALL_JOKER, BIG_JOKER
} from './game.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const row = (cards, cls = '') => `<span class="pic-row ${cls}">${cards.map(c => cardHtml(c, { cls: 'sm' })).join('')}</span>`;
const group = (cards, text = '', mark = '') => `<div class="pic-card">${row(cards)}${mark}${note(text)}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const okMark = (text) => `<span class="pic-mark ok">○ ${text}</span>`;
const ngMark = (text) => `<span class="pic-mark ng">✕ ${text}</span>`;
const shapeOf = (cards) => shapeText(analyzePlay(cards));

// 場の札 field に、cards を出せるかを計算して、印を付ける
const tryCards = (field, cards, okText, ngText) => {
    const ok = whyNot(analyzePlay(cards), analyzePlay(field)) === null;
    return `<div class="pic-card">${row(cards, ok ? '' : 'ng')}${ok ? okMark(okText) : ngMark(ngText)}</div>`;
};

const bidChip = (name, text, cls = '') => `<div class="pic-card"><span class="pic-chip ${cls}">${text}</span>${note(name)}</div>`;

const SCENES = {
    // 強さ：3 が弱く、2 が強い。ジョーカーが最強
    strength: () => pic(`<div class="pic-card">${row(['3S', '4H', '5D'])}${note('弱い')}</div><span class="pic-arrow" aria-hidden="true">…</span><div class="pic-card">${row(['KC', 'AS', '2H', SMALL_JOKER, BIG_JOKER])}${note('強い')}</div>${caption(['3 &lt; 4 &lt; … &lt; K &lt; A &lt; 2 &lt; 小ジョーカー &lt; 大ジョーカー', 'マークに強い弱いはない'])}`),

    // 叫び：順に1回ずつ。いちばん高い人が地主。3点でそこで決まる
    bid: () => pic(`${bidChip('1番目', 'パス', 'pass')}${arrow}${bidChip('2番目', '2点')}${arrow}${bidChip('3番目', `${MAX_BID}点`, 'top')}${caption([`${MAX_BID}点が出たら、そこで決まる`, `3番目の人が地主（${MAX_BID}点）`])}`),

    // 地主：伏せていた3枚をもらって20枚
    roles: () => pic(`<div class="pic-card"><span class="pic-row">${Array.from({ length: BOTTOM_SIZE }, () => backHtml('sm')).join('')}</span>${note('伏せた3枚')}</div>${arrow}<div class="pic-card"><span class="pic-chip land">地主</span>${note(`${HAND_SIZE} + ${BOTTOM_SIZE} = ${HAND_SIZE + BOTTOM_SIZE}枚`)}</div><div class="pic-card"><span class="pic-chip farm">農民 ×2</span>${note(`${HAND_SIZE}枚ずつ`)}</div>${caption(['地主札は、全員に見せる', '農民は協力して地主と戦う'])}`),

    // 形：単騎・ペア・3枚・3枚＋1枚・3枚＋ペア
    shapes: () => {
        const shapes = [['7S'], ['9S', '9H'], ['5S', '5H', '5D'], ['KS', 'KH', 'KD', '4C'], ['QS', 'QH', 'QD', '8C', '8D']];
        return pic(`${shapes.map(cards => group(cards, shapeOf(cards))).join('')}${caption(['3枚に付ける1枚やペアは、3枚と別の数字'])}`);
    },

    // 並べる形：順子・連続ペア・飛行機
    runs: () => {
        const straight = ['4S', '5H', '6D', '7C', '8S'];
        const pairs = ['5S', '5H', '6S', '6H', '7S', '7H'];
        const plane = ['8S', '8H', '8D', '9S', '9H', '9D', '3C', '6D'];
        return pic(`${group(straight, shapeOf(straight))}${group(pairs, shapeOf(pairs))}${group(plane, shapeOf(plane))}${caption(['順子・連続ペア・飛行機の列は、3 から A まで（2 とジョーカーは入れない）'])}`);
    },

    // 場に合わせる：同じ形・同じ枚数で、強い札
    follow: () => {
        const field = ['7S', '7H'];
        return pic(`${group(field, '場')}${arrow}${tryCards(field, ['9D', '9C'], '出せる', '出せない')}${tryCards(field, ['5S', '5D'], '出せる', '弱い')}${tryCards(field, ['KD'], '出せる', '枚数が違う')}${caption(['場がペアなら、7 より強いペアを出す'])}`);
    },

    // 爆弾・ロケット：どの形にも勝つ
    bomb: () => {
        const field = ['AS', 'AH'];
        const bomb = ['6S', '6H', '6D', '6C'];
        const rocket = [SMALL_JOKER, BIG_JOKER];
        const bombWins = beats(analyzePlay(bomb), analyzePlay(field));
        const rocketWins = beats(analyzePlay(rocket), analyzePlay(bomb));
        return pic(`${group(field, '場')}${arrow}<div class="pic-card">${row(bomb)}${bombWins ? okMark('爆弾は勝てる') : ngMark('勝てない')}</div>${arrow}<div class="pic-card">${row(rocket)}${rocketWins ? okMark('ロケットは爆弾にも勝つ') : ngMark('勝てない')}</div>${caption(['爆弾か ロケットを出すと、点が2倍'])}`);
    },

    // 得点：叫びの点 × 倍率。地主は2倍、農民は1倍ずつ
    score: () => {
        const base = 2;
        const win = settleScore({ base, bombs: 1, landlordWon: true });
        const lose = settleScore({ base, bombs: 0, landlordWon: false });
        return pic(`<div class="pic-card"><span class="pic-chip">${base}点 × ${win.multiplier}倍</span>${note('爆弾1回')}</div>${arrow}<div class="pic-card"><span class="pic-chip land">地主 ${win.landlord > 0 ? '+' : ''}${win.landlord}</span><span class="pic-chip farm">農民 ${win.farmer}ずつ</span>${note('地主が勝つと')}</div>${caption([`農民が勝つと、逆になる（爆弾なしなら 地主 ${lose.landlord}・農民 +${lose.farmer}ずつ）`])}`);
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
