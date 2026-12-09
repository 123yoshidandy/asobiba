/**
 * 遊び方の図：画面と同じ部品（兵器の絵 armSvg・戦術の行 .rule-row と .chip・condText / actText の言葉）で、小さな場面を描く
 * help.js の文字列に ${pic('field')} の形で入れる（docs/help-pictures.md）
 *   場面：field / rules / save / height
 */

import { armSvg } from './art.js';
import { ARMS, FIRE_RANGE } from './arms.js';
import { condText, actText } from './rules-text.js';

const OWN = 0, ENEMY = 1;

// 戦術の行（editor.js の ruleRow と同じ形。state：'hit' 動く行・'miss' 条件が合わない・'skip' 見ない）
const row = (no, when, act, state, mark = '') => `<div class="rule-row pic-rule ${state}">
    <span class="no">${no}</span>
    <span class="chips">${when.map((c) => `<span class="chip cond">${condText(c)}</span>`).join('')}<span class="arrow">→</span><span class="chip act">${actText(act)}</span></span>
    ${mark ? `<span class="pic-mark">${mark}</span>` : ''}</div>`;

// 戦場（盤面の幅 200 × 高さ 100 を、横 280 × 縦 100 に縮める）。arms：[種類, 席, x, y]
function field(arms, extra = '') {
    const X = (x) => 20 + x * 1.2, Y = (y) => 4 + y * 0.92;
    const units = arms.map(([type, side, x, y]) => `<g transform="translate(${X(x) - 12} ${Y(y) - 12})">${armSvg(type, side, { size: 24, flip: side === ENEMY })}</g>`).join('');
    return `<svg class="pic-field" viewBox="0 0 280 100" width="280" height="100" aria-hidden="true">
        <rect x="20" y="0" width="240" height="100" rx="4" class="pic-ground"/>
        <rect x="0" y="0" width="20" height="100" rx="4" class="pic-base own"/><rect x="260" y="0" width="20" height="100" rx="4" class="pic-base enemy"/>
        ${extra}${units}</svg>`;
}

const panel = (body, cls = '') => `<div class="pic-panel${cls}">${body}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(r => `<div>${r}</div>`).join('')}</div>`;

const SCENES = {
    // 戦場：左右の陣地から兵器が出て進む。歩兵か爆撃機が敵陣に着くと −100
    field: () => `<div class="pic pic-stack">${panel(field([['tank', OWN, 70, 50], ['infantry', OWN, 190, 30], ['rocket', ENEMY, 120, 70], ['bomber', OWN, 150, 12]],
        '<text x="232" y="16" class="pic-hit">−100</text>'))}${caption([
        '左が自陣、右が敵陣。兵器は敵陣へ進んで撃ち合う',
        `<b>${ARMS.infantry.name}</b>か<b>${ARMS.bomber.name}</b>が敵陣に着くと、敵の体力 −100`
    ])}</div>`,

    // 出撃ルール：上から見て、条件の合った最初の1行だけが動く
    rules: () => `<div class="pic pic-stack">${panel(
        row(1, [{ k: 'threat', cls: 'air', dist: 60, unless: [] }], { k: 'spawn', unit: 'missile', at: 'target' }, 'miss', '✕') +
        row(2, [{ k: 'count', who: 'own', cls: 'infantry', op: 'lt', n: 2 }], { k: 'spawn', unit: 'infantry', at: 'middle' }, 'hit', '動く') +
        row(3, [], { k: 'spawn', unit: 'tank', at: 'weakest' }, 'skip'), ' pic-col')}${caption([
        '判断のたびに上から見て、<b>条件の合った最初の1行</b>だけが動く（3行目は見ない）'
    ])}</div>`,

    // お金が足りない行に当たったら、そこで止めて貯める
    save: () => `<div class="pic pic-stack">${panel(
        row(1, [], { k: 'spawn', unit: 'bomber', at: 'upper' }, 'hit', '貯める') +
        `<div class="pic-money"><span style="width:${(1200 / ARMS.bomber.cost) * 100}%"></span><b>お金 1200 / ${ARMS.bomber.cost}</b></div>`, ' pic-col')}${caption([
        `${ARMS.bomber.name}は ${ARMS.bomber.cost}。足りないので、<b>次の行へは進まず</b>に貯める`
    ])}</div>`,

    // 撃てるのは、同じ高さ（±FIRE_RANGE）の前にいる敵だけ
    height: () => `<div class="pic pic-stack">${panel(field([['tank', OWN, 60, 50], ['tank', ENEMY, 120, 56], ['infantry', ENEMY, 110, 84]],
        `<rect x="20" y="${4 + (50 - FIRE_RANGE) * 0.92}" width="240" height="${FIRE_RANGE * 2 * 0.92}" class="pic-band"/>
        <line x1="104" y1="50" x2="152" y2="55.5" class="pic-shot"/><text x="128" y="88" class="pic-no">✕</text>`))}${caption([
        `同じ高さ（±${FIRE_RANGE}、帯の中）の<b>前にいる敵だけ</b>を撃てる。下の歩兵は撃てない`
    ])}</div>`
};

export const pic = (name) => SCENES[name]();
