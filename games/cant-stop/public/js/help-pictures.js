/**
 * 遊び方の図：盤面と同じ部品（列のマス・ランナー・マーカー・旗・ダイス）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は help.js の文字列なので、pic(名前) が HTML の文字列を返し、help.js の中に直接入れる
 *   場面：board / turn / pair / runners / stop / bust / claim
 */

import { dieSvg, PLAYER_COLORS } from './board-view.js';
import { COLUMNS, COLUMN_LENGTH, MAX_RUNNERS, COLUMNS_TO_WIN } from './game.js';

const RED = 0, BLUE = 1;

// board-view.js の flag と同じ形（s で縮める）
const flag = (x, y, color, s = 1) => `<g transform="translate(${x} ${y}) scale(${s})"><path d="M-1 0V-20" stroke="#2a2f3a" stroke-width="2.2" stroke-linecap="round"/><path d="M0-20 14-15 0-10Z" fill="${color}" stroke="#1b1f27" stroke-width="1.2" stroke-linejoin="round"/></g>`;

/**
 * 盤の一部（board-view.js の BoardView.render と同じクラスで描く）
 *   cols：描く列 / rows：下から何マス分を描くか（列がそれより長ければ頂上は描かない）
 *   runners：{列: 位置} / base：{列: この手番の前の位置}（その上から runners までを進んだ分として塗る）
 *   markers：[[列, 位置, 席]] / claimed：{列: 席} / lit：光らせる列 / ng：✕を付ける列
 */
function board({ cols, rows, cw = 30, ch = 16, runners = {}, base = {}, markers = [], claimed = {}, lit = [], ng = [] }) {
    const top = 16, labelH = 24;
    const w = cols.length * cw, h = top + rows * ch + labelH;
    const colX = i => i * cw + cw / 2;
    const cellY = pos => top + (rows - pos) * ch + ch / 2;
    const body = cols.map((col, i) => {
        const len = COLUMN_LENGTH[col];
        const owner = claimed[col] ?? null;
        const x = colX(i);
        let cells = '';
        for (let pos = 1; pos <= Math.min(len, rows); pos++) {
            const cls = `cell${pos === len ? ' summit' : ''}${owner !== null ? ' claimed' : ''}${lit.includes(col) ? ' lit' : ''}`;
            const style = owner !== null ? ` style="fill:${PLAYER_COLORS[owner]}"` : '';
            cells += `<rect class="${cls}"${style} x="${x - cw / 2 + 2}" y="${cellY(pos) - ch / 2 + 1.5}" width="${cw - 4}" height="${ch - 3}" rx="4"/>`;
        }
        const top0 = len <= rows ? flag(x - 3, cellY(len) - ch / 2 + 1, owner !== null ? PLAYER_COLORS[owner] : '#f4efe2', Math.min(1, ch / 20)) : '';
        const ly = top + rows * ch + labelH / 2;
        const label = `<circle cx="${x}" cy="${ly}" r="10.5" class="col-label${lit.includes(col) ? ' lit' : ''}"/><text x="${x}" y="${ly + 4.5}" class="col-num">${col}</text>`;
        const from = (base[col] ?? 0) + 1;
        const to = runners[col];
        const trail = to !== undefined && to >= from
            ? `<rect class="trail" x="${x - cw / 2 + 3}" y="${cellY(to) - ch / 2 + 2}" width="${cw - 6}" height="${(to - from + 1) * ch - 4}" rx="4"/>` : '';
        const cross = ng.includes(col)
            ? `<path d="M${x - 9} ${ly - 9}l18 18M${x + 9} ${ly - 9}l-18 18" stroke="#ff3b2f" stroke-width="3.5" stroke-linecap="round"/>` : '';
        return cells + top0 + label + trail + cross;
    }).join('');
    const r = Math.min(6, ch * 0.36);
    const marks = markers.map(([col, pos, p]) => `<circle class="marker" cx="${colX(cols.indexOf(col)) + (p ? 6 : -6)}" cy="${cellY(pos)}" r="${r}" style="fill:${PLAYER_COLORS[p]}"/>`).join('');
    const runs = Object.entries(runners).map(([col, pos]) => `<g transform="translate(${colX(cols.indexOf(Number(col)))} ${cellY(pos)})"><circle r="${r + 1.5}" class="runner-body"/><circle r="${r * 0.4}" cy="-.5" class="runner-dot"/></g>`).join('');
    return `<div class="pic-panel"><svg class="pic-board" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true">${body}${marks}${runs}</svg></div>`;
}

const dice = (values, extra = '') => `<span class="pic-dice${extra ? ` ${extra}` : ''}">${values.map(v => dieSvg(v, 22)).join('')}</span>`;
// 2つずつの組（a・b はダイスの目の組）
const pair = ([a, b], extra = '') => `<span class="pic-pair${extra ? ` ${extra}` : ''}">${dice(a)}<b>${a[0] + a[1]}</b>${dice(b)}<b>${b[0] + b[1]}</b></span>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const runner = '<svg class="pic-runner" viewBox="-10 -10 20 20" width="16" height="16" aria-hidden="true"><circle r="8" class="runner-body"/><circle r="3" cy="-.5" class="runner-dot"/></svg>';

const SCENES = {
    // 盤の見方：出やすい数ほど長い列。頂上を3本取れば勝ち
    board: () => `<div class="pic pic-stack">${board({
        cols: COLUMNS, rows: COLUMN_LENGTH[7], cw: 24, ch: 8,
        claimed: { 4: RED }, markers: [[7, 6, RED], [9, 3, BLUE], [11, 2, RED]]
    })}${caption([
        `7は${COLUMN_LENGTH[7]}マス、2と12は${COLUMN_LENGTH[2]}マス`,
        `頂上を <b>${COLUMNS_TO_WIN}本</b> 取れば勝ち（色の列は取られた列）`
    ])}</div>`,

    // 手番：振る → 組を選ぶ → ランナーが進む
    turn: () => `<div class="pic">${pair([[2, 6], [5, 3]], 'pic-pick')}${arrow}${board({ cols: [7, 8, 9], rows: 4, runners: { 8: 2 }, lit: [8] })}${caption([
        `8と8を選んだ → 8の列を2マス`,
        `${runner} ランナーは${MAX_RUNNERS}つまで`
    ])}</div>`,

    // 組の選び方：4つのダイスの分け方は3通り
    pair: () => `<div class="pic"><div class="pic-pairs">${pair([[2, 5], [3, 6]])}${pair([[2, 3], [5, 6]])}${pair([[2, 6], [5, 3]], 'pic-pick')}</div>${caption([
        '分け方は3通り',
        'どれか1つを選ぶ',
        '下の組なら8の列を2マス'
    ])}</div>`,

    // ランナーが3つとも出ていると、ほかの列には進めない
    runners: () => `<div class="pic">${board({ cols: [5, 6, 7, 8, 9], rows: 4, runners: { 5: 1, 6: 2, 7: 1 }, ng: [9] })}${caption([
        `${runner} ${MAX_RUNNERS}つとも出ている`,
        'ランナーのない9には進めない'
    ])}</div>`,

    // 止める：ランナーの位置に自分のマーカーを置く
    stop: () => `<div class="pic">${board({ cols: [6, 7], rows: 4, runners: { 6: 3, 7: 2 }, base: { 6: 1 }, markers: [[6, 1, RED]] })}${arrow}${board({ cols: [6, 7], rows: 4, markers: [[6, 3, RED], [7, 2, RED]] })}${caption([
        '<b>止める</b>：ランナーの所に',
        'マーカーを置く'
    ])}</div>`,

    // バースト：どの組でも進めない。この手番で進んだ分を失う
    bust: () => `<div class="pic pic-stack"><div class="pic-row">${dice([1, 1, 2, 2], 'pic-bust')}${caption([
        '和は2・3・4しか作れない',
        '6・7・8にランナーが3つ'
    ])}</div><div class="pic-row">${board({ cols: [6, 7, 8], rows: 4, runners: { 6: 2, 7: 3, 8: 2 }, base: { 7: 1 }, markers: [[7, 1, RED]] })}${arrow}${board({ cols: [6, 7, 8], rows: 4, markers: [[7, 1, RED]] })}<span class="pic-tag bust">バースト</span></div>${caption(['進んだ分はなくなる。前のマーカーは残る'])}</div>`,

    // 列を取る：頂上に着いて止めると、その列は自分のもの。ほかの人のマーカーは取り除く
    claim: () => `<div class="pic">${board({ cols: [2, 3], rows: COLUMN_LENGTH[3], ch: 14, runners: { 2: COLUMN_LENGTH[2] }, base: { 2: 1 }, markers: [[2, 1, RED], [2, 2, BLUE], [3, 2, BLUE]] })}${arrow}${board({ cols: [2, 3], rows: COLUMN_LENGTH[3], ch: 14, claimed: { 2: RED }, markers: [[3, 2, BLUE]] })}${caption([
        '頂上で止めると、列を取る',
        'ほかの人のマーカーは取り除く'
    ])}</div>`
};

export const pic = (name) => SCENES[name]();
