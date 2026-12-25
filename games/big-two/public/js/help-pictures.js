/**
 * 遊び方の図：画面と同じトランプ（art.js の cardHtml）で、小さな場面を描く（docs/help-pictures.md）
 *   場面：strength / opening / follow / fives / score / tienShapes / tienChop
 * 出せる・出せないの印や点は、ゲームの判定（analyzePlay・whyNot・penaltyOf）から計算する
 */

import { cardHtml } from './art.js';
import { analyzePlay, analyzeTien, whyNotTien, whyNot, shapeText, penaltyOf, penaltyMultiplier } from './game.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const row = (cards, cls = '') => `<span class="pic-row ${cls}">${cards.map(c => cardHtml(c, { cls: 'sm' })).join('')}</span>`;
const group = (cards, text = '', mark = '') => `<div class="pic-card">${row(cards)}${mark}${note(text)}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;

// 場の札 field に、cards を出せるかを計算して、印を付ける
const tryCards = (field, cards, ngText) => {
    const ok = whyNot(analyzePlay(cards), analyzePlay(field)) === null;
    const mark = ok ? '<span class="pic-mark ok">○ 出せる</span>' : `<span class="pic-mark ng">✕ ${ngText}</span>`;
    return `<div class="pic-card">${row(cards, ok ? '' : 'ng')}${mark}</div>`;
};

const FIVES = [
    ['4D', '5C', '6H', '7S', '8D'],
    ['3H', '6H', '9H', 'JH', 'KH'],
    ['QD', 'QC', 'QS', '5D', '5H'],
    ['9D', '9C', '9H', '9S', '4C'],
    ['8S', '9S', 'TS', 'JS', 'QS']
];

const SCENES = {
    strength: () => pic(`<div class="pic-card">${row(['3D', '4H', '5S'])}${note('弱い')}</div><span class="pic-arrow" aria-hidden="true">…</span><div class="pic-card">${row(['KC', 'AS', '2D'])}${note('強い')}</div><div class="pic-card">${row(['7D', '7C', '7H', '7S'])}${note('同じ数字は右ほど強い')}</div>`),
    opening: () => pic(`${group(['3D'], '1枚で')}${group(['3D', '3S'], 'ペアで')}${group(['3D', '4C', '5H', '6D', '7S'], 'ストレートで')}${caption(['どれも、最初の札を含んでいる'])}`),
    follow: () => {
        const field = ['7D', '7H'];
        return pic(`${group(field, '場')}${arrow}${tryCards(field, ['9D', '9C'], '出せない')}${tryCards(field, ['7C', '7S'], '弱い')}${tryCards(field, ['5C', '5S'], '弱い')}${tryCards(field, ['KD'], '枚数が違う')}${caption(['同じ数字なら、♠ を含むペアが強い'])}`);
    },
    fives: () => pic(`${FIVES.map((cards, i) => `<div class="pic-card">${row(cards)}${note(`${i + 1}. ${shapeText(analyzePlay(cards))}${i === 0 ? '（弱い）' : i === FIVES.length - 1 ? '（強い）' : ''}`)}</div>`).join('')}`),
    tienShapes: () => pic([['5S', '5H'], ['6D', '7C', '8S'], ['9S', '9C', 'TD', 'TH', 'JS', 'JD']].map(cards => `<div class="pic-card">${row(cards)}${note(shapeText(analyzeTien(cards)))}</div>`).join('')),
    tienChop: () => {
        const two = analyzeTien(['2H']);
        const tries = [['8S', '8C', '8D', '8H'], ['4S', '4D', '5C', '5H', '6S', '6C'], ['AH']];
        return pic(`${group(['2H'], '場')}${arrow}${tries.map(cards => {
            const ok = whyNotTien(analyzeTien(cards), two) === null;
            return `<div class="pic-card">${row(cards, ok ? '' : 'ng')}<span class="pic-mark ${ok ? 'ok' : 'ng'}">${ok ? '○ 切れる' : '✕ 弱い'}</span></div>`;
        }).join('')}`);
    },
    score: () => pic(`${[4, 10, 13].map(n => `<div class="pic-card"><span class="pic-chip">残り${n}枚</span>${note(`${penaltyOf(n)}点${penaltyMultiplier(n) > 1 ? `（${penaltyMultiplier(n)}倍）` : ''}`)}</div>`).join('')}`)
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
