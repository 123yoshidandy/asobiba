/**
 * 詰め問題の画面の中身。HTML の文字列を返すだけ
 */

import { PUZZLES } from './puzzle-data.js';
import { PUZZLES2 } from './puzzle2-data.js';
import { isOpenPuzzle, isOpenPuzzle2, puzzleNo, UNLOCK2 } from './puzzle.js';
import { ROLL_MIN, ROLL_MAX } from './damage.js';
import { strike, accuracyOf } from './traits.js';

const rowsHtml = (list, solved, isOpen) => list.map(p => {
    const open = isOpen(p.id);
    return `<button type="button" class="slot gym-row" data-puzzle="${p.id}"${open ? '' : ' disabled'}>
        <span class="slot-main"><span class="slot-name">${puzzleNo(p.id)}　${p.title}</span><span class="slot-sub">${p.own.length}匹で相手${p.foe.length}体</span></span>
        <span class="gym-state">${solved.has(p.id) ? '✓ 解いた' : open ? '' : '未開放'}</span></button>`;
}).join('');

// 2手詰めは、1手詰めの下の別の節
export function puzzleListHtml(solved, solved2 = new Set()) {
    const locked = solved.size < UNLOCK2 ? `<p class="ucond">自分 → 相手 → 自分 の2回のフェイズで解く問題です。上の問題をあと${UNLOCK2 - solved.size}問解くと開きます。</p>` : '';
    return `<p class="gym-total">解いた問題 ${solved.size}／${PUZZLES.length}</p>${rowsHtml(PUZZLES, solved, id => isOpenPuzzle(id, solved))}
        <p class="gym-total">2手詰め　解いた ${solved2.size}／${PUZZLES2.length}</p>${locked}${rowsHtml(PUZZLES2, solved2, id => isOpenPuzzle2(id, solved, solved2))}`;
}

// 攻撃の前の見込み。詰めは乱数がないので、決まった値を出す。view の席0の unit が、今の位置から撃つ
export function puzzleForecast(view, unit, move, target) {
    const u = view.sides[0].units[unit];
    const t = view.sides[1].units[target];
    const moveId = u.moves[move];
    if (accuracyOf(view, u, t, moveId) <= 50) return ['この技は外れる（命中50%以下）'];
    const hit = strike(view, 0, u, t, moveId, (ROLL_MIN + ROLL_MAX) / 2);
    const rest = Math.max(0, t.hp - hit.damage);
    const effect = hit.eff === 0 ? 'こうかなし' : hit.eff > 1 ? 'ばつぐん' : hit.eff < 1 ? 'いまひとつ' : '等倍';
    return [
        `ダメージ ${hit.damage}（決まった値）・${effect}`,
        [rest ? `残り HP ${rest}` : 'たおせる', ...(hit.tags?.length ? [`${hit.tags.join('・')}こみ`] : [])].join('・')
    ];
}
