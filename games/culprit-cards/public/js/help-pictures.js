/**
 * 遊び方の図：画面と同じ札の形で、決まった見本を描く（今の対局の札は使わない）
 * index.html の [data-pic] の中に描く。場面：culprit（犯人を出せるとき）/ alibi（探偵とアリバイ）
 */
import { CARDS } from './game.js';

export const EXAMPLES = {
    early: ['culprit', 'trade', 'witness', 'alibi'],
    last: ['culprit'],
    hidden: ['culprit', 'alibi']
};
// ui.js の cardHtml と同じ形
const card = (id, cls = '') => `<div class="card ${id} ${cls}"><b>${CARDS[id].name}</b><small>${CARDS[id].text}</small></div>`;
const names = (hand) => hand.map(id => CARDS[id].name).join('、');
const panel = (label, html) => `<div class="fig-panel" role="img" aria-label="${label}">${html}</div>`;

export const SCENES = {
    culprit: () => `<div class="fig">${panel(`手札が${names(EXAMPLES.last)}の1枚`, EXAMPLES.last.map(id => card(id, 'playable')).join(''))}
        <div class="fig-cap">○ 手札が<b>犯人1枚だけ</b>になったら出せて、勝ち</div>
        ${panel(`手札が${names(EXAMPLES.early)}の4枚`, EXAMPLES.early.map((id, i) => card(id, i ? '' : 'dim')).join(''))}
        <div class="fig-cap">✕ ほかの札があるうちは、犯人は出せません</div></div>`,
    alibi: () => `<div class="fig">${panel(`指された人の手札は${names(EXAMPLES.hidden)}`, EXAMPLES.hidden.map(id => card(id)).join(''))}
        <div class="fig-cap">この人を探偵が指しても「<b>違います</b>」<br>番犬が犯人の札をめくれば、当たりです</div></div>`
};

export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const draw = SCENES[node.dataset.pic];
        if (draw) node.innerHTML = draw();
    });
}
