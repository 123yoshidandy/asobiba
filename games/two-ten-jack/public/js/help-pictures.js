/**
 * 遊び方の図：画面と同じ札（ui.js の cardHtml。点の札には点が付く）で描く。出せる札と勝ちは game.js の関数で出す
 * index.html の [data-pic] の中に描く。場面：points（点のある札）/ follow（出し方）
 */
import { DECK, pointsOf, legalCards, winnerIndex, cardName } from './game.js';

const ORDER = 'HCSD';
export const POINT_CARDS = DECK.filter(c => pointsOf(c) !== 0)
    .sort((a, b) => ORDER.indexOf(a[0]) - ORDER.indexOf(b[0]) || Number(a.slice(1)) - Number(b.slice(1)));
// スペードの10が先に出され、スペードがない手から切り札を出す例
export const LEAD = 'S10';
export const HAND = ['H3', 'C11', 'D14'];

export const SCENES = {
    points: (cardHtml) => `<div class="pic">${[...ORDER].map(suit => {
        const cards = POINT_CARDS.filter(c => c[0] === suit);
        const label = cards.map(c => `${cardName(c)} ${pointsOf(c) > 0 ? '+' : ''}${pointsOf(c)}点`).join('、');
        return `<div class="pic-panel pic-tight" role="img" aria-label="${label}">${cards.map(c => cardHtml(c)).join('')}</div>`;
    }).join('')}<div class="pic-cap">札の下の数字が点です。ほかの札は0点</div></div>`,
    follow: (cardHtml) => {
        const trick = [{ seat: 0, card: LEAD }];
        const legal = legalCards(HAND, trick);
        const full = [...trick, { seat: 1, card: legal[0] }];
        const taker = full[winnerIndex(full)].card;
        return `<div class="pic"><div class="pic-panel" role="img" aria-label="相手の${cardName(LEAD)}に、手札から出せるのは${legal.map(cardName).join('、')}だけ">
            <span class="pic-group">${cardHtml(LEAD)}<span class="pic-note">相手が先</span></span><b class="pic-arrow">→</b>${HAND.map(c =>
            `<span class="pic-group">${cardHtml(c, { cls: legal.includes(c) ? 'playable' : 'dim' })}<span class="pic-note">${legal.includes(c) ? '○出せる' : '✕'}</span></span>`).join('')}</div>
            <div class="pic-cap">スペードがないので、切り札のハートを必ず出します。${cardName(taker)}が勝って、${cardName(LEAD)}の+${pointsOf(LEAD)}点を取ります</div></div>`;
    }
};

export function renderHelpPictures(root, cardHtml) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const draw = SCENES[node.dataset.pic];
        if (draw) node.innerHTML = draw(cardHtml);
    });
}
