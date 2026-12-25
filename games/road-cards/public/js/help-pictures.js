/**
 * 遊び方の図：画面と同じ札（ui.js の cardHtml）で描く。組み合わせと出せるかは game.js の定義と関数で出す
 * index.html の [data-pic] の中に描く。場面：pairs（じゃま・直し・守り）/ goal（ちょうどで着く）
 */
import { CARDS, safetyFor, canUse } from './game.js';

export const HAZARDS = Object.keys(CARDS).filter(id => CARDS[id].attack);
export const fixFor = (hazard) => Object.keys(CARDS).find(id => CARDS[id].fix === hazard);
// ゴールまであと50kmの車
export const GOAL = 700;
export const CAR = { km: 650, green: true, battle: null, limited: false, long: 0, safeties: [] };
export const TRY = ['d50', 'd75'];

export const SCENES = {
    pairs: (cardHtml) => `<div class="pic"><div class="pic-panel pic-pairs">
        <span class="pic-row pic-head"><span>じゃま</span><span>直す</span><span>守る</span></span>${HAZARDS.map(h =>
        `<span class="pic-row" role="img" aria-label="${CARDS[h].name}は、${CARDS[fixFor(h)].name}で直す。${CARDS[safetyFor(h)].name}があれば防げる">${cardHtml(h)}${cardHtml(fixFor(h))}${cardHtml(safetyFor(h))}</span>`).join('')}</div>
        <div class="pic-cap">同じ行の札で直したり、防いだりします</div></div>`,
    goal: (cardHtml) => {
        const ok = TRY.map(id => canUse(id, CAR, GOAL));
        return `<div class="pic"><div class="pic-panel" role="img" aria-label="${CAR.km}km走った車。${TRY.map((id, i) => `${CARDS[id].name}は${ok[i] ? '出せる' : '出せない'}`).join('、')}">${TRY.map((id, i) =>
            `<span class="pic-group">${cardHtml(id, { cls: ok[i] ? 'playable' : 'dim' })}<span class="pic-note">${ok[i] ? '○出せる' : '✕超える'}</span></span>`).join('')}</div>
            <div class="pic-cap">目標${GOAL}kmで、いま${CAR.km}km。ちょうど着く札だけが出せます</div></div>`;
    }
};

export function renderHelpPictures(root, cardHtml) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const draw = SCENES[node.dataset.pic];
        if (draw) node.innerHTML = draw(cardHtml);
    });
}
