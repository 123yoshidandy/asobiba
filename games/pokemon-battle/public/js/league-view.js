/**
 * リーグ戦の画面の中身。HTML の文字列を返すだけ
 */

import { boardHtml, boardNote } from './team-board.js';
import { card } from './factory-view.js';
import { mapHtml } from './gym-view.js';
import { FOES } from './league.js';

export const LOCKED_TEXT = 'ジムめぐりのチャンピオンを突破すると開きます。';
const title = (g) => `${g.rank} ${g.name}`;
const teamList = (team) => `<ul class="foe-team">${team.map(m => card(m)).join('')}</ul>`;

export const bestLine = (best) => `最高記録 ${best.wins}人突破・制覇 ${best.clears}回`;

// ジムめぐりの一覧に置く行。run は続いている挑戦（なければ null）
export function leagueRowHtml(open, run, best) {
    const running = run && (run.phase === 'ready' || run.phase === 'battle');
    const sub = !open ? LOCKED_TEXT : running ? `挑戦中：${run.wins}人突破` : '1つの編成で5連戦';
    const state = !open ? '未開放' : best.clears ? `制覇 ${best.clears}回` : best.wins ? `最高${best.wins}人` : '';
    return `<button type="button" class="slot gym-row" data-league${open ? '' : ' disabled'}>
        <span class="slot-main"><span class="slot-name">リーグ戦</span><span class="slot-sub">${sub}</span></span>
        <span class="gym-state">${state}</span></button>`;
}

export function leagueIntroHtml(team, best) {
    return `<p>四天王4人とチャンピオンに、続けて挑みます。相手の手持ちとマップはジムめぐりと同じで、返しまで読んで指してきます。</p>
        <p>始めたときの編成（技・持ち物・戦術ルール）で最後まで戦います。対戦の間に変えられるのは並び順だけです。負けるか引き分けると終わりです。</p>
        <p class="foe-title">${bestLine(best)}</p>
        <h3>挑む編成</h3>${teamList(team)}`;
}

// moving：並べ替えで選んだ1匹目
export function leagueReadyHtml(run, moving = null) {
    const foe = FOES[run.wins];
    const rest = FOES.slice(run.wins + 1).map(title).join('、');
    return `<p class="foe-title">${run.wins}人突破・次は${run.wins + 1}人目：${title(foe)}</p><p>${foe.title}。${foe.theme}</p>
        <p class="ucond">${rest ? `そのあと：${rest}` : 'これが最後の相手です。'}</p>
        <h3>自分の手持ち</h3><p class="ucond tb-note" role="status">${boardNote(run.team, moving)}</p>
        <div class="team-board">${boardHtml(run.team, moving)}</div>
        <h3>相手の手持ち</h3>${teamList(foe.team)}
        ${mapHtml(foe)}
        <h3>自分の手持ちの中身</h3>${teamList(run.team)}`;
}

// 終わった挑戦の1〜2行（どこで止まったか・最高記録との差）
export function leagueEndLines(run) {
    if (run.phase === 'clear') return ['5人抜き。リーグ制覇です'];
    const before = run.before ?? 0;
    const diff = run.wins > before ? '新記録です' : run.wins < before ? `最高記録の${before}人突破まで、あと${before - run.wins}人でした`
        : before ? '最高記録と同じです' : 'まだ1人も突破していません';
    const stop = run.quit ? `${run.wins}人突破でやめました` : `${run.wins + 1}人目（${title(FOES[run.wins])}）で止まりました`;
    return [stop, diff];
}

export function leagueOverHtml(run, best) {
    const [head, ...more] = leagueEndLines(run);
    return `<p class="foe-title">${head}</p>${more.map(line => `<p>${line}</p>`).join('')}<p>${bestLine(best)}</p>
        <h3>この挑戦の手持ち</h3>${teamList(run.team)}`;
}
