/**
 * 遊び方の図：画面と同じ札（art.js の cardHtml）で、決まった見本を描く（今の対局の札は使わない）
 * index.html の [data-pic] の中に描く。場面：view（見える札）/ doubt（うそだ！）/ special（特別な札の順番）
 */
import { cardHtml } from './art.js';
import { totalOf, cardName } from './cards.js';

// 見本の札。others はほかの人の札、mine は自分の札、center は中央の札
export const EXAMPLES = {
    deal: { mine: 3, others: [10, 5], center: -5 },
    bids: [12, 15],
    special: [20, 5, 'max', 'x2']
};
const all = () => [EXAMPLES.deal.mine, ...EXAMPLES.deal.others, EXAMPLES.deal.center];
const group = (html, note) => `<span class="fig-group">${html}<span class="fig-note">${note}</span></span>`;
const panel = (label, html) => `<div class="fig-panel" role="img" aria-label="${label}">${html}</div>`;

export const SCENES = {
    view: () => `<div class="fig">${panel('自分の札と中央の札は見えず、ほかの2人の札は見える',
        group(cardHtml(null, true), '自分') + EXAMPLES.deal.others.map((c, i) => group(cardHtml(c), `相手${i + 1}`)).join('') + group(cardHtml(null), '中央'))}
        <div class="fig-cap">自分の札「？」と中央の札は見えません</div></div>`,
    doubt: () => {
        const { total } = totalOf(all());
        const [low, high] = EXAMPLES.bids;
        return `<div class="fig">${panel(`開いた札は${all().map(cardName).join('、')}。合計${total}`,
            all().map((c, i) => group(cardHtml(c), ['自分', '相手1', '相手2', '中央'][i])).join(''))}
            <div class="fig-cap">開くと合計<b>${total}</b><br>宣言が${high}なら、足りないので<b>宣言した人</b>が命を失う<br>宣言が${low}なら、足りているので<b>「うそだ」と言った人</b>が失う</div></div>`;
    },
    special: () => {
        const { total } = totalOf(EXAMPLES.special);
        return `<div class="fig">${panel(EXAMPLES.special.map(cardName).join('、'), EXAMPLES.special.map(c => cardHtml(c)).join(''))}
            <div class="fig-cap">先に最大の20を0にして、そのあと2倍：(0＋5)×2＝<b>${total}</b></div></div>`;
    }
};

export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const draw = SCENES[node.dataset.pic];
        if (draw) node.innerHTML = draw();
    });
}
