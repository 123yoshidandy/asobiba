/**
 * 遊び方の図：画面と同じカード（effectIcon と番号）と、得点表の通り（sheetSvg を viewBox で切り取る）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は help.js の文字列なので、pic(名前) が HTML の文字列を返し、help.js の中に直接入れる
 *   場面：pick / order / surveyor / temp / bis / plan / estate / end
 */

import { effectIcon, sheetSvg, planSizesHtml, HOUSE_W } from './art.js';
import { EFFECT_NAMES, PLANS, ESTATE_VALUES, BIS_PENALTY, REFUSAL_PENALTY, MAX_REFUSALS, MAX_NUMBER } from './cards.js';
import { createSheet, writeHouse } from './sheet.js';

// art.js と同じ（上の通りの、家の左端と、屋根の上の余白）
const PAD = 4;
const TOP = 12;
const HOUSE_H = 34;
const houseX = (h) => PAD + h * HOUSE_W;

// 上の通りに番号を並べた紙。nums は左からの番号（null は空き家、'5b' はビス）
function sheetOf(nums, fences = []) {
    const sheet = createSheet();
    nums.forEach((v, h) => {
        if (v === null) return;
        const bis = String(v).endsWith('b');
        writeHouse(sheet, 0, h, parseInt(v, 10), { bis });
    });
    fences.forEach(i => { sheet.fences[0][i] = true; });
    return sheet;
}

// 上の通りの家 0〜count-1 を切り取る。fresh は光らせる家、extra は上に重ねる SVG
function street(nums, { count = nums.length, fences = [], fresh = [], extra = '' } = {}) {
    const svg = sheetSvg(sheetOf(nums, fences), { fresh: new Set(fresh.map(h => `0:${h}`)) });
    const x = houseX(0) - 3;
    const w = count * HOUSE_W + 6;
    const y = PAD - 2;
    const h = TOP + HOUSE_H + 7;
    return svg
        .replace(/viewBox="[^"]*"/, `viewBox="${x} ${y} ${w} ${h}" width="${w}" height="${h}"`)
        .replace('role="img" aria-label="得点表の通り"', 'aria-hidden="true"')
        .replace('</svg>', `${extra}</svg>`);
}

// 家 h の上に重ねる ✕（置けない）
const ngMark = (h) => `<g class="pic-ng-mark"><circle cx="${houseX(h) + 15}" cy="${PAD + TOP + 20}" r="10"/><path d="M${houseX(h) + 10},${PAD + TOP + 15} l10,10 m0,-10 l-10,10"/></g>`;

// ui.js の renderCards と同じ形のカード（効果の絵と番号）
const card = (n, e, extra = '') => `<span class="card pic-card${extra ? ` ${extra}` : ''}">${effectIcon(e)}<span class="card-num">${n}</span></span>`;
const icon = (e) => `<span class="pic-icon">${effectIcon(e)}</span>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const row = (body, extra = '') => `<div class="pic${extra ? ` ${extra}` : ''}">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const stack = (body, note) => `<div class="pic-stack">${body}${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
const num = (n, extra = '') => `<i class="pic-num${extra ? ` ${extra}` : ''}">${n}</i>`;

const plan = PLANS.find(p => p.sizes.join() === '3,3,4');
const estate3 = ESTATE_VALUES[2];

const SCENES = {
    // 1手の流れ：3組から1組を選ぶ
    pick: () => row(`<div class="pic-cards">${card(3, 'surveyor')}${card(8, 'park', 'pic-chosen')}${card(12, 'temp')}</div>${caption([
        `全員が同じ3組から、1組を選ぶ（例：8 と${icon('park')}${EFFECT_NAMES.park}）`
    ])}`),

    // 番号は左から右へ大きく。間は空けてよい
    order: () => row(`${stack(street([3, 5, null, 8, null, 11, null], { fresh: [3], extra: ngMark(6) }), '8 を書いた')}${caption([
        '5 と 11 の間なら書ける',
        '11 の右に 8 は ✕'
    ])}`),

    // 測量士：フェンスで区切った家が全部建つと家並み
    surveyor: () => row(`${stack(street([1, 2, 4, 6, null, 9], { fences: [2] }), 'フェンスの左の3軒')}${caption([
        `${icon('surveyor')}フェンスで区切った3軒が`,
        '全部建つと、家並みが1つ完成'
    ])}`),

    // 派遣：番号を ±1・±2
    temp: () => row(`${card(8, 'temp')}${arrow}<span class="pic-nums">${[6, 7, 8, 9, 10].map(v => num(v, v === 8 ? 'base' : '')).join('')}</span>${caption([
        `8 を 6〜10 のどれかにして書く（0〜${MAX_NUMBER}）`
    ])}`),

    // ビス：隣と同じ番号の家をもう1軒
    bis: () => row(`${stack(street([3, 5, '5b', null, null], { fresh: [2] }), '隣の 5 を写す')}${caption([
        `${icon('bis')}ビス：5 の隣にもう1軒`,
        `1つ目 −${BIS_PENALTY[1]}、2つ目まで −${BIS_PENALTY[2]}、3つ目まで −${BIS_PENALTY[3]}`
    ])}`),

    // 都市計画：家並みの大きさがそろったら押す
    plan: () => row(`<div class="pic-plan">${planSizesHtml(plan.sizes)}<span class="pic-plan-pts"><b>${plan.points[0]}</b> / ${plan.points[1]}点</span></div>${caption([
        `${plan.sizes.join('軒・')}軒の家並みがそろったら押す`,
        `最初の手なら ${plan.points[0]}点、後なら ${plan.points[1]}点`
    ])}`),

    // 家並みの点：大きさの値 × 数。不動産屋で値が上がる
    estate: () => row(`<div class="pic-track"><span class="pic-note">3軒の値</span>${estate3.map((v, i) => num(v, i === 0 ? 'off' : i === 1 ? 'now' : '')).join('')}</div>${caption([
        `${icon('estate')}不動産屋で1つ進めると、1つ ${estate3[1]}点`,
        `3軒の家並みが2つで ${estate3[1]} × 2 = ${estate3[1] * 2}点`
    ])}`),

    // 断り：3つで終わり
    end: () => row(`<div class="pic-track">${Array.from({ length: MAX_REFUSALS }, (_, i) => stack(`<i class="pic-refuse">✕</i>`, `${REFUSAL_PENALTY[i + 1] ? '−' : ''}${REFUSAL_PENALTY[i + 1]}点`)).join('')}</div>${caption([
        '書けないと断りが1つ増える',
        `${MAX_REFUSALS}つ目で終わり（計 −${REFUSAL_PENALTY[MAX_REFUSALS]}点）`
    ])}`)
};

export const pic = (name) => SCENES[name]();
