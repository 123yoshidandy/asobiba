/**
 * 記録の画面の中身。HTML の文字列を返すだけ
 */

import { SPECIES, MOVES, CONDITIONS2, ACTIONS5 } from './data.js';
import { ITEMS } from './traits.js';
import { GYMS, isOpen, starCount } from './gym.js';
import { goals, gymLabel, ruleTally } from './gym-view.js';
import { PUZZLES } from './puzzle-data.js';
import { PUZZLES2 } from './puzzle2-data.js';
import { isOpenPuzzle, isOpenPuzzle2, puzzleNo, UNLOCK2 } from './puzzle.js';
import { sameWin } from './record.js';
import { milestoneText } from './factory-view.js';
import { LOCKED_TEXT, bestLine } from './league-view.js';

const stars = (bits = 0) => [1, 2, 4].map(b => (bits & b ? '★' : '☆')).join('');
const memberText = (t) => {
    const rules = t.rules.map((r, i) => `${'①②③'[i]}${CONDITIONS2[r.cond]}→${ACTIONS5[r.act]}`).join(' ');
    return `<li><b>${SPECIES[t.id].name}</b><span>${t.moves.map(m => MOVES[m].name).join('・')}</span>
        <span>持ち物 ${t.item ? ITEMS[t.item].name : 'なし'}</span><span>${rules || 'ルールなし'}</span></li>`;
};

// 突破した相手の下に出す、勝った編成。team：編成 | false（今は使えない）| undefined（残っていない）
const teamHtml = (id, team, kind, label) => `<details class="species-fold record-team"><summary>${label}：${team.map(t => SPECIES[t.id].short).join(' ')}</summary>
        <button type="button" class="act" data-use="${id}" data-kind="${kind}">この編成を使う</button><ul>${team.map(memberText).join('')}</ul></details>`;

function winHtml(id, team) {
    if (team === undefined) return '<p class="ucond record-note">勝った編成は残っていません（もう一度勝つと残ります）。</p>';
    if (team === false) return '<p class="ucond record-note">残っている編成は、今は使えません（もう一度勝つと置き換わります）。</p>';
    return teamHtml(id, team, 'win', '勝った編成');
}

// いちばん続いた挑戦（借り物なので、見るだけ）。longest：loadLongest() の結果。running：続いている挑戦の連勝数
function factoryHtml(best, longest, running) {
    if (!best) return '<p class="ucond">まだ記録がありません。</p>';
    const head = `<p class="ucond">最高 ${best} 連勝</p><p class="ucond">${milestoneText(best)}</p>`;
    const older = !longest || longest.streak < best ? `<p class="ucond record-note">${running >= best ? '今の挑戦で記録を更新しています。終わると、手持ちが残ります。' : `${best}連勝の手持ちは残っていません（前の版の記録です）。`}</p>` : '';
    if (!longest) return head + older;
    const { streak, team, foe } = longest;
    const lost = foe ? `<p class="ucond">${foe.n}戦目で止まった相手（${foe.theme}）：${foe.ids.map(id => SPECIES[id].name).join('・')}</p>` : '<p class="ucond">途中でやめた挑戦です。</p>';
    return `${head}${older}<details class="species-fold record-team"><summary>${streak}連勝した手持ち</summary>
        ${team ? `<ul>${team.map(memberText).join('')}</ul>` : '<p class="ucond">この手持ちは、今は表示できません。</p>'}${lost}</details>`;
}

// リーグ戦の欄。league：loadLeagueBest() の結果（開いていなければ null）
function leagueHtml(league) {
    if (!league) return `<p class="ucond">${LOCKED_TEXT}</p>`;
    const { wins, team } = league;
    const fold = wins && team ? `<details class="species-fold record-team"><summary>最高記録の編成：${team.map(t => SPECIES[t.id].short).join(' ')}</summary><ul>${team.map(memberText).join('')}</ul></details>` : '';
    return `<p class="ucond">${bestLine(league)}</p>${fold}`;
}

// 突破した相手に残っている目標（短い言い方）。全部取っていれば空
const restGoals = (g, got, rule, bind) => [
    got & 2 ? '' : `★${g.keep}体残し`, got & 4 ? '' : `★${g.turns}ターン以内`, rule ? '' : '◎おまかせ', bind ? '' : '■しばり'
].filter(Boolean);

const rowHtml = (attr, name, sub = '', state = '') => `<button type="button" class="slot gym-row" ${attr}>
            <span class="slot-main"><span class="slot-name">${name}</span>${sub ? `<span class="slot-sub">${sub}</span>` : ''}</span>
            <span class="gym-state">${state}</span></button>`;
const moreHtml = (n, unit) => (n ? `<p class="ucond record-note">ほか${n}${unit}</p>` : '');

// ジムの欄：挑める相手だけを並べ、全部取った相手は1つの折りたたみにまとめる
function gymsHtml({ progress, wins, bindTeams, ruleWins, bindWins }) {
    const rows = [], done = [];
    let locked = 0;
    for (const g of GYMS) {
        if (!isOpen(g.id, progress)) {
            locked++;
            continue;
        }
        const got = progress[g.id] ?? 0;
        const rest = got & 1 ? restGoals(g, got, ruleWins.includes(g.id), bindWins.includes(g.id)) : goals(g);
        const bind = bindTeams[g.id];
        const teams = sameWin(wins[g.id], bind) ? teamHtml(g.id, bind, 'bind', '勝った編成（しばり勝ち）')
            : (got & 1 ? winHtml(g.id, wins[g.id]) : '') + (bind ? teamHtml(g.id, bind, 'bind', 'しばりで勝った編成') : '');
        const row = rowHtml(`data-gym="${g.id}"`, `${g.rank}　${g.name}`, rest.length ? `まだ：${rest.join('・')}` : '', stars(got));
        (rest.length ? rows : done).push(row + teams);
    }
    const all = done.length ? `<details class="species-fold record-done"><summary>全部取った相手 ${done.length}人</summary>${done.join('')}</details>` : '';
    return all + rows.join('') + moreHtml(locked, '人');
}

function puzzlesHtml(list, solved, isOpen) {
    const left = list.filter(p => !solved.has(p.id));
    if (!left.length) return '<p class="ucond">全部解きました。</p>';
    const open = left.filter(p => isOpen(p.id));
    return open.map(p => rowHtml(`data-puzzle="${p.id}"`, `${puzzleNo(p.id)}　${p.title}`)).join('') + moreHtml(left.length - open.length, '問');
}

const puzzles2Html = (solved, solved2) => (solved.size < UNLOCK2
    ? `<p class="ucond">詰め問題を${UNLOCK2}問解くと開きます。</p>`
    : puzzlesHtml(PUZZLES2, solved2, id => isOpenPuzzle2(id, solved, solved2)));

// wins：loadWins() の結果。undo：直前に入れた編成のジム（元に戻すボタンを出す）
export function recordHtml({ progress, solved, solved2 = new Set(), best, longest = null, running = 0, wins, bindTeams = {}, ruleWins = [], bindWins = [], undo = null, league = null }) {
    const total = GYMS.reduce((sum, g) => sum + starCount(progress[g.id] ?? 0), 0);
    return `${undo ? `<p class="ucond" role="status">${gymLabel(undo)}に勝った編成を入れました。</p><button type="button" class="act" data-undo>元の編成に戻す</button>` : ''}
        <h3>ジムめぐり　星 ${total}／${GYMS.length * starCount(7)}${ruleTally(progress, ruleWins, bindWins)}</h3>${gymsHtml({ progress, wins, bindTeams, ruleWins, bindWins })}
        <h3>リーグ戦</h3>${leagueHtml(league)}
        <h3>詰め問題　解いた ${solved.size}／${PUZZLES.length}</h3>${puzzlesHtml(PUZZLES, solved, id => isOpenPuzzle(id, solved))}
        <h3>2手詰め　解いた ${solved2.size}／${PUZZLES2.length}</h3>${puzzles2Html(solved, solved2)}
        <h3>バトルファクトリー</h3>${factoryHtml(best, longest, running)}`;
}
