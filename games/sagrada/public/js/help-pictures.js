/**
 * 遊び方の図：画面と同じ窓とダイス（art.js の windowHtml・dieHtml。.window・.cell・.die のクラス）で、小さな場面を描く
 * ui.js の遊び方の文字列に ${pic('…')} で入れる（docs/help-pictures.md）
 * 置けるマス・点は、ゲームと同じ legalCells・canPlace・privateScore から引く
 *   場面：score / round / first / touch / adjacent
 */

import { dieHtml, windowHtml, colorChip } from './art.js';
import { COLOR_INFO, CELLS, COLS, PATTERNS } from './data.js';
import { legalCells, canPlace, privateScore } from './rules.js';

const PATTERN = PATTERNS.findIndex(p => p.name === 'Sun Catcher'); // 制約の少ない窓枠（_B2_Y _4_R_ __5Y_ G3__P）
const die = (color, value) => ({ color, value });
const at = (list) => {
    const window = Array(CELLS).fill(null);
    list.forEach(([i, d]) => { window[i] = d; });
    return window;
};
const label = (d) => `${COLOR_INFO[d.color].name}の${d.value}`;

// 制約のない窓の、左上 rows×cols マスの切り取り（並べ方の決まりを見せる）
const BLANK = { cells: Array(CELLS).fill(null) };
function crop(window, { rows = 2, cols = 2, mark = null } = {}) {
    const cells = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const i = r * COLS + c;
        const d = window[i];
        cells.push(`<div class="cell${i === mark ? ' sel' : ''}">${d ? dieHtml(d) : ''}</div>`);
    }
    return `<div class="window pic-win" style="grid-template-columns: repeat(${cols}, var(--cell))">${cells.join('')}</div>`;
}

const panel = (body, note = '') => `<div class="pic-panel">${body}${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const OK = '<span class="pic-tag ok">○ 置ける</span>';
const NG = '<span class="pic-tag ng">✕ 置けない</span>';

const SCENES = {
    // 個人の目標：自分の色のダイスの目の合計。空きマスは減点
    score: () => {
        const window = at([[0, die('purple', 5)], [1, die('yellow', 2)], [5, die('green', 1)], [6, die('purple', 3)], [2, die('purple', 6)]]);
        const values = window.filter(d => d && d.color === 'purple').map(d => d.value);
        const shown = [0, 1, 2, COLS, COLS + 1, COLS + 2]; // 切り取った 2×3 のマス
        return `<div class="pic">${panel(crop(window, { rows: 2, cols: 3 }), `個人の目標 ${colorChip('purple')}`)}${caption([
            `紫の目 ${values.join(' + ')} = <b>${privateScore(window, 'purple')}点</b>`,
            `空きマス ${shown.filter(i => !window[i]).length}つ → <b>−${shown.filter(i => !window[i]).length}点</b>`
        ])}</div>`;
    },

    // ラウンド：人数×2＋1個を振り、行って戻る順で1人2回ずつ選ぶ
    round: () => {
        const pool = [die('red', 4), die('blue', 2), die('yellow', 6), die('green', 3), die('purple', 1)];
        return `<div class="pic">${panel(`<div class="pic-pool">${pool.map(d => dieHtml(d, { cls: 'small' })).join('')}</div>`, '2人なら 2×2＋1 = 5個')}${caption([
            '順番：A → B → B → A',
            '残った1個はラウンドトラックへ'
        ])}</div>`;
    },

    // 最初のダイスは縁か角。色・目のマスは合うダイスだけ
    first: () => {
        const d = die('blue', 4);
        const marks = new Set(legalCells(Array(CELLS).fill(null), PATTERNS[PATTERN], d));
        return `<div class="pic">${panel(windowHtml(Array(CELLS).fill(null), PATTERN, { cls: 'pic-win', marks }))}${caption([
            `最初の${dieHtml(d, { cls: 'tiny' })}${label(d)}は、光る縁のマスに`,
            `縁のうち、${COLOR_INFO[d.color].name}・${d.value}・白のマスだけ`
        ])}</div>`;
    },

    // 2個目からは、すでにあるダイスに縦横斜めで接するマス
    touch: () => {
        const window = at([[0, die('yellow', 6)], [1, die('blue', 1)]]);
        const d = die('red', 5);
        const marks = new Set(legalCells(window, PATTERNS[PATTERN], d));
        return `<div class="pic">${panel(windowHtml(window, PATTERN, { cls: 'pic-win', marks }))}${caption([
            `${dieHtml(d, { cls: 'tiny' })}${label(d)}を置けるのは、接していて`,
            `制約に合う光る${marks.size}マスだけ`
        ])}</div>`;
    },

    // 縦横に同じ色・同じ目を並べない（斜めはよい）
    adjacent: () => {
        const base = [0, die('red', 3)];
        const tries = [[1, die('red', 5), '同じ色'], [1, die('blue', 3), '同じ目'], [COLS + 1, die('red', 5), '斜め']];
        return `<div class="pic pic-adj">${tries.map(([i, d, text]) => {
            const ok = canPlace(at([base]), BLANK, i, d);
            return panel(crop(at([base, [i, d]]), { mark: i }), `${ok ? OK : NG}<br>${text}`);
        }).join('')}</div>`;
    }
};

export const pic = (name) => SCENES[name]();
