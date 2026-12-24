/**
 * 盤のマスの絵（SVG と HTML）
 * 1マスに地雷が複数の盤は、旗と地雷に個数（2・3）の札を付ける
 * 旗・地雷・はてなは SVG。数字は文字（色だけに頼らないよう、数字そのものを出す）
 * 画面の盤（ui.js）と、遊び方の図（help-pictures.js）が、同じ部品を使う
 */

import { flagValue, isFlag } from './game.js';

const badge = (n) => (n > 1 ? `<b class="qty">${n}</b>` : '');

export const FLAG_SVG = '<svg class="ico flag" viewBox="0 0 24 24" aria-hidden="true"><path class="pole" d="M7 3.5v17" /><path class="cloth" d="M7.6 4.2 18.6 8.4 7.6 12.8z"/><path class="base" d="M3.8 20.6h6.4"/></svg>';
export const MINE_SVG = '<svg class="ico mine" viewBox="0 0 24 24" aria-hidden="true"><g class="spikes"><path d="M12 2.5v19M2.5 12h19M5.3 5.3l13.4 13.4M18.7 5.3 5.3 18.7"/></g><circle class="body" cx="12" cy="12" r="6.2"/><circle class="shine" cx="9.8" cy="9.8" r="1.7"/></svg>';
export const WRONG_SVG = '<svg class="ico wrong" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5 5 19"/></svg>';

/**
 * マス1つの状態を表す1つの文字列（ui.js が、前と同じなら描き直さないために使う）と、中身の HTML
 * cell：{ open, n（となりの地雷の数）, mark（0〜4）, mine（地雷か）, count（そのマスの地雷の数。省くと地雷なら 1）, lost（負けた後の見え方か）, won, boom（踏んだマスか） }
 */
export function cellView({ open, n, mark, mine, count = mine ? 1 : 0, lost, won, boom }) {
    const flag = (value) => ({ key: `f${value}`, cls: 'flagged', html: FLAG_SVG + badge(value) });
    if (boom) return { key: `boom${count}`, cls: 'boom', html: MINE_SVG + badge(count) };
    if (open) return n ? { key: `n${n}`, cls: `open n${Math.min(n, 9)}`, html: String(n) } : { key: 'o', cls: 'open', html: '' };
    if (lost && mine && !isFlag(mark)) return { key: `mine${count}`, cls: 'revealed', html: MINE_SVG + badge(count) };
    if (lost && isFlag(mark) && flagValue(mark) !== count) return { key: `wrong${mark}`, cls: 'wrongflag', html: FLAG_SVG + WRONG_SVG + badge(flagValue(mark)) };
    if (won && mine) return flag(count);
    if (isFlag(mark)) return flag(flagValue(mark));
    if (mark === 2) return { key: 'q', cls: 'question', html: '?' };
    return { key: 'c', cls: 'closed', html: '' };
}

// 置いて見せるだけのマス（タイトルの絵・遊び方の図）
export function staticCell(state, extra = '') {
    const view = cellView(state);
    return `<div class="cell static ${view.cls} ${extra}" role="img" aria-label="${cellLabel(state)}">${view.html}</div>`;
}

export function cellLabel({ open, n, mark, mine, boom }) {
    if (boom) return '踏んだ地雷';
    if (open) return n ? `数字の ${n}` : '何もないマス';
    if (mine) return '地雷';
    return ['閉じたマス', '旗', 'はてな', '旗（2個）', '旗（3個）'][mark] ?? '閉じたマス';
}

/**
 * 文字で書いた小さな盤を、HTML にする（遊び方の図とタイトルの絵に使う）
 *   '-' 開いた 0 のマス・'1'〜'8' 数字・'#' 閉じたマス・'F' 旗・'Q' はてな・'M' 地雷（見せる）・'X' 踏んだ地雷・'W' まちがいの旗
 * marks：{ '行,列': 'on' | 'ok' | 'ng' }（印を付けるマス）
 */
export function boardHtml(rows, marks = {}) {
    const cols = rows[0].length;
    const cells = rows.flatMap((row, y) => [...row].map((ch, x) => {
        const extra = marks[`${y},${x}`] ? `pic-${marks[`${y},${x}`]}` : '';
        if (ch === '-') return staticCell({ open: true, n: 0 }, extra);
        if (/[1-8]/.test(ch)) return staticCell({ open: true, n: Number(ch) }, extra);
        if (ch === 'F') return staticCell({ mark: 1 }, extra);
        if (ch === 'Q') return staticCell({ mark: 2 }, extra);
        if (ch === 'M') return staticCell({ lost: true, mine: true }, extra);
        if (ch === 'X') return staticCell({ boom: true }, extra);
        if (ch === 'W') return staticCell({ lost: true, mark: 1 }, extra);
        return staticCell({}, extra);
    }));
    return `<div class="mini-board" style="--mini-cols:${cols}">${cells.join('')}</div>`;
}
