/**
 * バトルファクトリーの画面の中身。HTML の文字列を返すだけ
 */

import { MOVES, SPECIES, TYPES, TEAM_SIZE } from './data.js';
import { ABILITIES, ABILITY_OF, ITEMS } from './traits.js';
import { boardHtml, boardNote } from './team-board.js';
import { BOSS_EVERY, MILESTONES, opponent, beaten, canSwap } from './factory.js';

const chips = (types) => types.map(t => `<span class="type" style="background:${TYPES[t].color}">${TYPES[t].name}</span>`).join('');

// 1匹の札。押せるものは data-*、押せないものは disabled
export function card(m, { attr = '', on = false, off = false } = {}) {
    const sp = SPECIES[m.id];
    const body = `<span class="foe-name">${sp.name}</span> ${chips(sp.types)}
        <span class="foe-moves">${m.moves.map(x => MOVES[x].name).join('・')}</span>
        <span class="foe-moves">特性 ${ABILITIES[ABILITY_OF[m.id]].name}・持ち物 ${m.item ? ITEMS[m.item].name : 'なし'}</span>`;
    return attr
        ? `<li><button type="button" class="rental${on ? ' on' : ''}" ${attr} aria-pressed="${on}"${off ? ' disabled' : ''}>${body}</button></li>`
        : `<li>${body}</li>`;
}

// 次の相手の手がかり：テーマと、6匹のうち2匹
function hint(run) {
    const foe = opponent(run.seed, run.streak + 1);
    const names = foe.team.slice(0, 2).map(m => SPECIES[m.id].name).join('・');
    return `<p class="foe-title">次は${foe.n}戦目${foe.boss ? '（強敵）' : ''}：${foe.theme}</p>
        <p>手持ちに ${names} がいるようだ。</p>`;
}

// 届いたことのある節目（最高連勝から決まる）
export const milestoneText = (best) => `節目 ${MILESTONES.map(n => `${best >= n ? '◆' : '◇'}${n}連勝`).join('　')}`;

// 挑戦が終わったときの1行。before：挑む前の最高記録（分からなければ undefined）
export function overLine(streak, before) {
    if (before !== undefined && streak > before) {
        const reached = MILESTONES.filter(n => n > before && n <= streak).at(-1);
        return reached ? `新記録。節目の${reached}連勝に届きました` : '新記録です';
    }
    const next = MILESTONES.find(n => n > streak);
    return next ? `次の節目の${next}連勝まで、あと${next - streak}勝でした` : 'すべての節目を越えました';
}

export function introHtml(best) {
    return `<p>借りた6匹で、何連勝できるかに挑みます。勝つたびに、倒した相手の1匹と自分の1匹を入れ替えられます。</p>
        <p>${BOSS_EVERY}戦目ごとに強敵が出ます。負けるか引き分けると終わりです。</p>
        <p class="foe-title">最高記録 ${best} 連勝</p><p>${milestoneText(best)}</p>`;
}

export function draftHtml(list, picks) {
    return `<p>${list.length}匹から${TEAM_SIZE}匹を借ります（${picks.length}/${TEAM_SIZE}）。押した順が並び（開始の位置）になります。持ち物が重なると、後の1匹が持ち直します。</p>
        <ul class="foe-team">${list.map((m, i) => card(m, { attr: `data-pick="${i}"`, on: picks.includes(i) })).join('')}</ul>`;
}

// moving：並べ替えで選んだ1匹目
export function readyHtml(run, best, moving = null) {
    return `<p class="foe-title">${run.streak} 連勝中（最高 ${best}）</p>${hint(run)}
        <h3>自分の手持ち</h3><p class="ucond tb-note" role="status">${boardNote(run.team, moving)}</p>
        <div class="team-board">${boardHtml(run.team, moving)}</div><ul class="foe-team">${run.team.map(m => card(m)).join('')}</ul>`;
}

export function swapHtml(run, own, foe) {
    const foes = beaten(run);
    const mine = run.team.map((m, i) => card(m, { attr: `data-own="${i}"`, on: own === i })).join('');
    const theirs = foes.map((m, i) => card(m, {
        attr: `data-foe="${i}"`,
        on: foe === i,
        off: own !== null && !canSwap(run.team, own, m)
    })).join('');
    return `<p class="foe-title">${run.streak} 連勝！</p>${hint(run)}
        <p>入れ替えるなら、自分の1匹と相手の1匹を選びます。</p>
        <h3>自分の手持ち</h3><ul class="foe-team">${mine}</ul>
        <h3>倒した相手</h3><ul class="foe-team">${theirs}</ul>`;
}

export function overHtml(run, best) {
    return `<p class="foe-title">挑戦はここまで</p><p>${run.streak} 連勝（最高記録 ${best} 連勝）</p><p>${overLine(run.streak, run.before)}</p>
        <h3>最後の手持ち</h3><ul class="foe-team">${run.team.map(m => card(m)).join('')}</ul>`;
}
