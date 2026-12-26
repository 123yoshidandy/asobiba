/**
 * ジムめぐりの画面の中身（一覧・相手の紹介・結果の星）。HTML の文字列を返すだけ
 */

import { MAPS2, MOVES, SPECIES, TERRAINS, TYPES } from './data.js';
import { ABILITIES, ABILITY_OF, ITEMS } from './traits.js';
import { GYMS, gymById, isOpen, starCount, starsOf } from './gym.js';
import { BINDS, brokenBind } from './bind.js';
import { sameWin } from './record.js';

const LEVEL = { normal: 'ふつう', strong: 'つよい' };
const stars = (bits = 0) => [1, 2, 4].map(b => (bits & b ? '★' : '☆')).join('');
export const gymLabel = (id) => {
    const g = gymById(id);
    return g ? `${g.rank} ${g.name}` : '';
};
export const goals = (g) => ['勝つ', `${g.keep}体以上残して勝つ`, `${g.turns}ターン以内に勝つ`];

export const RULE_MARK = '<small class="rule-mark">◎ おまかせ勝ち</small>';
export const BIND_MARK = '<small class="rule-mark">■ しばり勝ち</small>';
export const marksOf = (id, ruleWins, bindWins) => (ruleWins.includes(id) ? RULE_MARK : '') + (bindWins.includes(id) ? BIND_MARK : '');
// 一覧の見出しに添える数。まだ誰にも勝っていなければ出さない
export const ruleTally = (progress, ruleWins, bindWins = []) => (ruleWins.length || bindWins.length || GYMS.some(g => progress[g.id] & 1)
    ? `<small class="gym-tally">◎おまかせ ${ruleWins.length}／${GYMS.length}　■しばり ${bindWins.length}／${GYMS.length}</small>` : '');

// 編成がしばりを守れているか（挑む前と、編成の画面に出す）
export function bindStatus(id, team) {
    const broken = brokenBind(id, team);
    if (!broken.length) return '今の編成は守れています';
    return `守れていない：${broken.length === team.length ? '全員' : broken.map(b => SPECIES[b.id].name).join('・')}`;
}

export function listHtml(progress, ruleWins = [], bindWins = []) {
    const total = GYMS.reduce((sum, g) => sum + starCount(progress[g.id] ?? 0), 0);
    const rows = GYMS.map(g => {
        const open = isOpen(g.id, progress);
        return `<button type="button" class="slot gym-row" data-gym="${g.id}"${open ? '' : ' disabled'}>
            <span class="slot-main"><span class="slot-name">${g.rank}　${g.name}</span><span class="slot-sub">${g.title}・CPU ${LEVEL[g.level]}</span></span>
            <span class="gym-state">${open ? stars(progress[g.id]) : '未開放'}${marksOf(g.id, ruleWins, bindWins)}</span></button>`;
    }).join('');
    return `<p class="gym-total">星 ${total}／${GYMS.length * 3}${ruleTally(progress, ruleWins, bindWins)}</p>${rows}`;
}

// 呼び出せる、勝った編成のボタン。teams：{ win, bind }（使える編成があるものだけ出す）。undo：直前に入れた相手
function teamButtons(id, { win, bind }, undo) {
    const use = (kind, label) => `<button type="button" class="act" data-use="${id}" data-kind="${kind}">${label}</button>`;
    const buttons = (sameWin(win, bind) ? use('bind', '勝った編成を使う（しばり勝ち）')
        : (win ? use('win', '前に勝った編成を使う') : '') + (bind ? use('bind', 'しばりで勝った編成を使う') : ''))
        + (undo ? '<button type="button" class="act" data-undo>元の編成に戻す</button>' : '');
    return buttons ? `<div class="foe-use">${buttons}</div>` : '';
}

// マップの名前と、特別な地形の説明
export function mapHtml(g) {
    const map = MAPS2[g.map];
    const land = Object.entries(TERRAINS).filter(([k]) => map[k].length).map(([, t]) => `<li><b>${t.mark}</b> ${t.name}：${t.text}</li>`).join('');
    return `<h3>マップ「${map.name}」</h3><ul class="foe-goals">${land || '<li>特別な地形はありません</li>'}</ul>`;
}

// 相手の紹介：戦う前に、手持ち・技・マップ・星の条件を見せる
export function foeHtml(id, progress, ruleWins = [], bindWins = [], mine = null, teams = {}, undo = false) {
    const g = gymById(id);
    const got = progress[g.id] ?? 0;
    const team = g.team.map(t => {
        const sp = SPECIES[t.id];
        return `<li><span class="foe-name">${sp.name}</span> ${sp.types.map(x => `<span class="type" style="background:${TYPES[x].color}">${TYPES[x].name}</span>`).join('')}
            <span class="foe-moves">${t.moves.map(m => MOVES[m].name).join('・')}</span>
            <span class="foe-moves">特性 ${ABILITIES[ABILITY_OF[t.id]].name}・持ち物 ${t.item ? ITEMS[t.item].name : 'なし'}</span></li>`;
    }).join('');
    return `<p class="foe-title">${g.title}</p><p class="foe-quote">「${g.quote}」</p><p class="foe-theme">${g.theme}</p>
        <h3>星の条件</h3><ul class="foe-goals">${goals(g).map((text, i) => `<li>${got & (1 << i) ? '★' : '☆'} ${text}</li>`).join('')}</ul>
        <h3>追加の目標</h3><ul class="foe-goals"><li>◎ おまかせ勝ち：手で動かさずに勝つ${ruleWins.includes(g.id) ? '（取得ずみ）' : ''}</li>
        <li>■ しばり勝ち：${BINDS[g.id].text}${bindWins.includes(g.id) ? '（取得ずみ）' : ''}</li></ul>
        ${mine ? `<p class="ucond bind-status">${bindStatus(g.id, mine)}</p>` : ''}${teamButtons(g.id, teams, undo)}
        <h3>相手の手持ち（CPU ${LEVEL[g.level]}）</h3><ul class="foe-team">${team}</ul>
        ${mapHtml(g)}`;
}

// 結果のシートに出す、今回の星
export function resultHtml(id, result, rounds) {
    const g = gymById(id);
    const bits = starsOf(g, result, rounds);
    return `<ul class="foe-goals">${goals(g).map((text, i) => `<li>${bits & (1 << i) ? '★' : '☆'} ${text}</li>`).join('')}</ul>`;
}
