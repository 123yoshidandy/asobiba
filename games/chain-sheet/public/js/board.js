/**
 * 用紙とダイスの描き方（HTML の文字列を作る。DOM に触れない）
 */

import {
    AREAS, AREA_NAMES, RED, RED_COLUMN_POINTS, RED_ROW_BONUS, BLUE, BLUE_ROWS, BLUE_ROW_BONUS, BLUE_POINTS,
    GREEN_NEED, GREEN_POINTS, ORANGE_TIMES, ROW_LENGTH, ROW_BONUS, BONUS_LABELS, BONUS_NAMES, copySheet, mark
} from './sheet.js';

export const DIE_NAMES = { ...AREA_NAMES, white: '白' };
const PIPS = [[], [4], [0, 8], [0, 4, 8], [0, 2, 6, 8], [0, 2, 4, 6, 8], [0, 2, 3, 5, 6, 8]];

export const dieFace = (value) => `<span class="pips" aria-hidden="true">${Array.from({ length: 9 }, (_, i) => `<i${PIPS[value].includes(i) ? ' class="on"' : ''}></i>`).join('')}</span>`;

const tag = (bonus) => (bonus ? `<em class="tag" title="${BONUS_NAMES[bonus]}">${BONUS_LABELS[bonus]}</em>` : '');

// その手で得るボーナス
export function gainOf(sheet, move, value) {
    const got = [];
    mark(copySheet(sheet), move, value, [], got);
    return got;
}

// targets：Map（'area:cell' → 得るボーナスの一覧）
export function sheetHtml(sheet, targets = new Map(), scores = null, stars = 0) {
    const cell = (area, index, done, text, bonus = '') => {
        const got = targets.get(`${area}:${index}`);
        const hit = got ? ` hit` : '';
        const label = `${AREA_NAMES[area]}の${index + 1}ます目${done ? '（済み）' : ''}`;
        return `<button type="button" class="cell${done ? ' done' : ''}${hit}" data-area="${area}" data-cell="${index}" aria-label="${label}"${got ? '' : ' tabindex="-1"'}>`
            + `<span>${text}</span>${got?.length ? `<em class="gain">+${BONUS_LABELS[got[0]]}${got.length > 1 ? '…' : ''}</em>` : bonus}</button>`;
    };
    const head = (area, note) => `<div class="area-head"><b>${AREA_NAMES[area]}</b><small>${note}</small><span class="area-score">${scores ? scores[area] : 0}</span></div>`;
    const bodies = {
        red: () => [0, 1, 2].map((row) => `<div class="row red-row">${[0, 1, 2, 3].map((col) => {
            const i = row * 4 + col;
            return cell('red', i, sheet.red[i], RED[i]);
        }).join('')}<span class="end">${tag(RED_ROW_BONUS[row])}</span></div>`).join(''),
        blue: () => BLUE_ROWS.map((cells, row) => `<div class="row blue-row">${cells.map((i) => cell('blue', i, sheet.blue[i], BLUE[i])).join('')}`
            + `${cells.length < 6 ? '<span></span>' : ''}<span class="end">${tag(BLUE_ROW_BONUS[row])}</span></div>`).join(''),
        green: () => `<div class="row long">${GREEN_NEED.map((need, i) => cell('green', i, i < sheet.green, `${need}↑`, tag(ROW_BONUS.green[i]))).join('')}</div>`,
        orange: () => `<div class="row long">${Array.from({ length: ROW_LENGTH }, (_, i) => cell('orange', i, i < sheet.orange.length,
            i < sheet.orange.length ? sheet.orange[i] * ORANGE_TIMES[i] : (ORANGE_TIMES[i] > 1 ? `×${ORANGE_TIMES[i]}` : ''), tag(ROW_BONUS.orange[i]))).join('')}</div>`,
        purple: () => `<div class="row long">${Array.from({ length: ROW_LENGTH }, (_, i) => cell('purple', i, i < sheet.purple.length,
            i < sheet.purple.length ? sheet.purple[i] : '', tag(ROW_BONUS.purple[i]))).join('')}</div>`
    };
    const notes = {
        red: `出た目に印。列の点 ${RED_COLUMN_POINTS.join('・')}`,
        blue: `青＋白の和。印の数で点（次は ${BLUE_POINTS[sheet.blue.filter(Boolean).length + 1] ?? '—'}）`,
        green: `書いた目以上。印の数で点（次は ${GREEN_POINTS[sheet.green + 1] ?? '—'}）`,
        orange: '目を書いて足す',
        purple: '前より大きい目（6のあとは自由）'
    };
    return AREAS.map((area) => `<section class="area ${area}" data-section="${area}">${head(area, notes[area])}${bodies[area]()}</section>`).join('')
        + `<p class="stars">星 ${sheet.stars}個${sheet.stars ? `（+${stars}点）` : '（一番低い欄の点がもう一度入る）'}</p>`;
}
