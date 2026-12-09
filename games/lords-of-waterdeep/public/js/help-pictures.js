/**
 * 遊び方の図：画面と同じ部品（場所の札・クエストのカード・冒険者の立方体・エージェントの印）で、小さな場面を描く
 * help.js の文字列の中に ${pic('place')} のように入れる（docs/help-pictures.md）
 *   場面：place / complete / build / lord / mandatory / end
 */

import { QUEST_BY_ID, SPACE_BY_ID, BUILDING_BY_ID, LORD_BY_ID, QUEST_TYPE_NAME, RESOURCES, MANDATORY } from './cards.js';

// ui.js の COLORS と同じ（席の色）
const COLORS = ['#d9473b', '#4a86e8', '#3c9f4b', '#e2b72a', '#2bb3b3'];
const ME = 0;
const OTHER = 1;
const LORD_VP = 4; // game.js の終わりの計算（ロードの種類のクエスト1枚につき4点）

// ui.js の cube・resHtml・questCard と同じ形（ui.js は help.js を読み込むので、ここに写す）
const cube = (k) => `<i class="cb ${k}"></i>`;
const resHtml = (req) => RESOURCES.filter(r => req[r]).map(r => `<span class="amt">${cube(r)}<b>${req[r]}</b></span>`).join('');
function questCard(id, { ready = false, lord = null, cls = '' } = {}) {
    const q = QUEST_BY_ID[id];
    const reward = `${q.reward.vp ? `<span class="amt"><b>${q.reward.vp}点</b></span>` : ''} ${resHtml(q.reward)}`;
    const classes = ['qc', q.type, ready ? 'ready' : '', lord?.types.includes(q.type) ? 'lord' : '', cls].filter(Boolean).join(' ');
    return `<div class="${classes}"><div class="qn">${q.name}</div><div class="qreq gain">${resHtml(q.req)}</div><div class="qrew">${reward}</div></div>`;
}
// 場所の札（ui.js の renderBoard の tile と同じ形）
// dim：false なら、置かれていても薄くしない（図で見せたい札）
function tile(name, gain, { seat = null, cls = 'basic', owner = null, dim = true } = {}) {
    const style = owner !== null ? ` style="--c:${COLORS[owner]}"` : '';
    const who = seat !== null ? `<span class="who" style="--c:${COLORS[seat]}"></span>` : '';
    return `<div class="tile ${cls}${seat !== null && dim ? ' taken' : ''}"${style}><span class="tile-name">${name}</span><span class="tile-gain gain">${gain}</span>${who}</div>`;
}

const panel = (body, cls = '') => `<div class="pic-panel ${cls}" aria-hidden="true">${body}</div>`;
const labeled = (body, note) => `<span class="pic-labeled">${body}<span class="pic-note">${note}</span></span>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const NG = '<span class="pic-mark ng" aria-label="できない">✕</span>';
const cubes = (k, n) => Array.from({ length: n }, () => cube(k)).join('');

const field = SPACE_BY_ID.field;
const tavern = SPACE_BY_ID.tavern;
const HORN = BUILDING_BY_ID.horn;
const LORD = LORD_BY_ID.khelben;
const QUEST = 'w03';

const SCENES = {
    // エージェントを空いている場所に置いて、効果を受ける
    place: () => `<div class="pic">
        ${panel(`<span class="pic-ng">${tile(field.short, resHtml(field.gain), { seat: OTHER })}${NG}</span>${tile(tavern.short, resHtml(tavern.gain), { seat: ME, cls: 'basic pic-ok', dim: false })}`)}
        ${caption(['だれかがいる場所には置けない', `空いた場所に置いて${resHtml(tavern.gain)}を得る`])}
    </div>`,

    // そろった冒険者と金貨を払って、クエストを達成する
    complete: () => {
        const q = QUEST_BY_ID[QUEST];
        return `<div class="pic">
            ${panel(`${labeled(`<span class="pic-cubes">${Object.entries(q.req).map(([k, n]) => cubes(k, n)).join('')}</span>`, '払う')}${arrow}${labeled(questCard(QUEST, { ready: true }), 'そろった')}`)}
            ${caption(['緑の枠は、いま達成できるクエスト', `${q.reward.vp}点と${resHtml(q.reward)}を得る`])}
        </div>`;
    },

    // 建物を建てると、ほかの人が使うたびに持ち主も得をする
    build: () => `<div class="pic">
        ${panel(`${labeled(tile(HORN.name, `<span class="cost">${cube('g')}${HORN.cost}</span>${resHtml(HORN.gain)}`, { cls: 'forsale' }), '建てる')}${arrow}${labeled(tile(HORN.name, resHtml(HORN.gain), { cls: 'building', owner: ME, seat: OTHER, dim: false }), '相手が使う')}`)}
        ${caption([`左の色の帯が持ち主`, `相手が使うと、持ち主に${resHtml(HORN.owner)}`])}
    </div>`,

    // ロード：2種類のクエスト1枚ごとに、終わりに4点
    lord: () => `<div class="pic">
        ${panel(['a02', QUEST].map(id => questCard(id, { lord: LORD })).join(''))}
        ${caption([`${LORD.name}なら${LORD.types.map(t => QUEST_TYPE_NAME[t]).join('と')}`, `右上の印のクエスト1枚で、終わりに${LORD_VP}点`])}
    </div>`,

    // 義務クエストがあると、ほかのクエストは達成できない
    mandatory: () => `<div class="pic">
        ${panel(`${questCard(MANDATORY[0].id)}<span class="pic-ng">${questCard(QUEST, { cls: 'pic-dim' })}${NG}</span>`)}
        ${caption(['義務クエスト（赤い帯）を先に達成する'])}
    </div>`,

    // 終わりの点：冒険者1体で1点、金貨2枚で1点
    end: () => `<div class="pic">
        ${panel(`<span class="pic-cubes">${cubes('f', 1)}${cubes('r', 1)}${cubes('w', 1)}${cubes('c', 1)}</span>${arrow}<b class="pic-vp">4点</b><span class="pic-cubes">${cubes('g', 4)}</span>${arrow}<b class="pic-vp">2点</b>`)}
        ${caption(['残った冒険者と金貨も点になる'])}
    </div>`
};

export const pic = (name) => SCENES[name]();
