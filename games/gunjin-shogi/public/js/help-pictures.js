/**
 * 遊び方の図：盤と同じ部品（マス .cell・駒 pieceSvg）で、小さな場面を描く
 * ui.js の renderHelp の文字列に ${pic('clash')} の形で入れる（docs/help-pictures.md）
 *   場面：flag / board / fly / tank / clash / mine / spy
 * ぶつかった結果は、審判の判定（rules.js の outcomeOf）から計算する。図では相手の駒の名前も見せる（実際の対局では見えない）
 */

import { pieceSvg } from './art.js';
import { TYPES, outcomeOf } from './rules.js';

// 駒の絵（mine：自分の駒、そうでなければ相手の駒）
const pp = (type, mine = true) => `<span class="pic-piece">${pieceSvg(type, { mine })}</span>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const panel = (body, cls = '') => `<div class="pic-panel${cls}">${body}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;

const VERDICT = { win: '◯ 攻め手の勝ち', lose: '✕ 攻め手の負け', tie: '△ 相打ち' };
const verdict = (a, d) => `<span class="pic-verdict ${outcomeOf(a, d)}">${VERDICT[outcomeOf(a, d)]}</span>`;

// ぶつかる1行：攻め手（自分）→ 守り手（相手）と、審判の結果
const clashRow = (a, d) => `<div class="pic-row">${pp(a, true)}${arrow}${pp(d, false)}${verdict(a, d)}</div>`;

// 盤の一部：cols×rows。pieces: { 'x,y': [種類, 自分の駒か] }、target・attack：[x, y] の一覧
function miniBoard({ cols, rows, pieces = {}, target = [], attack = [], zones = null }) {
    const has = (list, x, y) => list.some(([px, py]) => px === x && py === y);
    const cells = [];
    for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
            const p = pieces[`${x},${y}`];
            const cls = ['cell', zones ? zones(y) : '', has(target, x, y) ? 'target' : '', has(attack, x, y) ? 'attack' : ''].filter(Boolean).join(' ');
            const mark = has(attack, x, y) ? '<span class="atk-mark" aria-hidden="true">⚔</span>' : '';
            cells.push(`<span class="${cls}">${p ? `<span class="piece-wrap ${p[1] ? '' : 'foe'}">${pieceSvg(p[0], { mine: p[1] })}</span>` : ''}${mark}</span>`);
        }
    }
    return `<span class="pic-board" style="--cols:${cols}" aria-hidden="true">${cells.join('')}</span>`;
}

const SCENES = {
    // 軍旗：どんな駒がぶつかっても取られる。取られた人の負け
    flag: () => `<div class="pic">${panel(clashRow('shoi', 'gunki'))}${caption([
        '<b>軍旗</b>にぶつかった駒が勝ち。軍旗を取られた人の負け'
    ])}</div>`,

    // 盤の見方：上が相手の陣、真ん中の2段は空き、下が自分の陣
    board: () => `<div class="pic">${panel(miniBoard({ cols: 7, rows: 8, zones: (y) => (y < 3 ? 'z-foe' : y > 4 ? 'z-me' : 'z-mid') }))}${caption([
        '上の3段：相手の陣',
        '真ん中の2段：空き',
        '下の3段：自分の陣（21マスに21枚）'
    ])}</div>`,

    // 飛行機：駒を飛び越えて、縦横に4マスまで
    fly: () => `<div class="pic">${panel(miniBoard({
        cols: 6, rows: 2,
        pieces: { '0,1': ['hikoki', true], '1,1': ['shoi', true], '4,1': [null, false] },
        target: [[2, 1], [3, 1]], attack: [[4, 1]]
    }))}${caption([
        '<b>飛行機</b>：自分の駒も相手の駒も飛び越えて、縦横に4マスまで動ける'
    ])}</div>`,

    // 戦車：前へ2マスまで。横と後ろは1マス
    tank: () => `<div class="pic">${panel(miniBoard({
        cols: 3, rows: 4,
        pieces: { '1,2': ['sensha', true] },
        target: [[1, 0], [1, 1], [0, 2], [2, 2], [1, 3]]
    }))}${caption([
        '<b>戦車</b>：前へ2マスまで。横と後ろへは1マス',
        '<b>騎兵</b>：縦横に2マスまで（飛び越せない）'
    ])}</div>`,

    // ぶつかる：強さを比べる
    clash: () => `<div class="pic pic-stack">${panel(`<div class="pic-rows">${clashRow('taii', 'shoi')}${clashRow('chui', 'shosa')}${clashRow('taisa', 'taisa')}</div>`, ' pic-col')}${caption([
        '強いほうが残り、同じ強さなら相打ち',
        '審判が告げるのは結果だけ。相手の駒の種類は見えない'
    ])}</div>`,

    // 地雷：工兵だけが取れる
    mine: () => `<div class="pic pic-stack">${panel(`<div class="pic-rows">${clashRow('kohei', 'jirai')}${clashRow('taisho', 'jirai')}</div>`, ' pic-col')}${caption([
        `<b>${TYPES.jirai.name}</b>：工兵以外の駒は、ぶつかると負ける（地雷は残る）`
    ])}</div>`,

    // スパイ：自分から大将に攻めたときだけ勝つ
    spy: () => `<div class="pic pic-stack">${panel(`<div class="pic-rows">${clashRow('spy', 'taisho')}${clashRow('taisho', 'spy')}${clashRow('spy', 'chujo')}</div>`, ' pic-col')}${caption([
        '<b>スパイ</b>：自分から大将にぶつかったときだけ勝つ'
    ])}</div>`
};

export const pic = (name) => SCENES[name]();
