/**
 * 遊び方の図：画面と同じ盤・駒・振り駒（board-view.js・art.js）で、小さな場面を描く
 * index.html の [data-pic] の中に描く（docs/help-pictures.md）。場面：throw / board / rank / sleep / corner
 */

import { FACES, FACE_IDS, COURSES, ALL_BACK_POINTS } from './course.js';
import { goldSvg, komaSvg, SEAT_COLORS } from './art.js';
import { boardSvg, tokenPosition } from './board-view.js';

const panel = (body, note = '') => `<div class="pic-panel">${note ? `<span class="pic-note">${note}</span>` : ''}${body}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;

const mini = (homes, tokens, width = 180) => `<div class="board mini" style="width:${width}px">${boardSvg(homes)}${tokens.map(t => {
    const p = tokenPosition(t.seat, t.pos, t.asleep);
    return `<span class="token" style="left:${p.left}%;top:${p.top}%">${komaSvg(t.label, SEAT_COLORS[t.seat], { asleep: t.asleep })}</span>`;
}).join('')}</div>`;

const SCENES = {
    throw: () => `<div class="pic pic-stack"><div class="pic-faces">${FACE_IDS.map(id =>
        `<span class="face-demo">${goldSvg(id)}<b>${FACES[id].label}</b><small>${FACES[id].points}</small></span>`).join('')}</div>
        ${caption([`4枚の点を足して進む。4枚とも裏なら ${ALL_BACK_POINTS}`, '駒が重なったり、落ちたりすると、進めない'])}</div>`,

    board: () => `<div class="pic pic-stack">${panel(mini([0, 16], [{ seat: 0, pos: 3, label: '歩' }, { seat: 1, pos: 16, label: '歩' }]), '色の付いた角が、それぞれの陣地')}
        ${caption(['右下の角から、上→左→下→右と回る', '自分の陣地に戻ると、1周'])}</div>`,

    rank: () => `<div class="pic pic-stack"><div class="pic-ranks">${COURSES.full.ranks.map(r => `<span class="rank-demo">${komaSvg(r, SEAT_COLORS[0])}</span>`).join('<i>→</i>')}</div>
        ${caption([`<b>通し</b>：${COURSES.full.ranks.join('・')} の順。王で1周すると上がり`, `<b>短め</b>：${COURSES.short.ranks.join('・')} まで`])}</div>`,

    sleep: () => `<div class="pic pic-stack">${panel(mini([0, 16], [{ seat: 0, pos: 7, label: '香' }, { seat: 1, pos: 4, label: '歩', asleep: true }]), '追い越された歩は、ひと休み')}
        ${caption(['寝た駒は内側に置き、次の番は休み', '別の駒が通ると、すぐに起きる', '角にいる駒は寝かせられない'])}</div>`,

    corner: () => `<div class="pic pic-stack">${panel(mini([0, 16], [{ seat: 0, pos: 16, label: '歩' }]), '相手の角に止まると…')}
        ${caption(['次の角（左下）まで、そのまま飛ぶ', '自分の陣地の角では飛ばない'])}</div>`
};

export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const draw = SCENES[node.dataset.pic];
        if (draw) node.innerHTML = draw();
    });
}
