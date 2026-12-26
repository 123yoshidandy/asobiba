/**
 * リーグ戦：1つの編成のまま、四天王4人 → チャンピオンと5連戦する。ジムのチャンピオンを突破すると開く
 * 相手の手持ち・マップ・持ち物はジムと同じで、読みは相手の返しまで読む「つよい」（options.gym を付けない。星も付かない）
 * 挑戦の状態 { v, seed, phase, wins, team, before, battle }
 *   phase：ready（次の相手）→ battle（対戦中。記録を battle に持つ）→ ready … 5人破れば clear、負けか引き分けは over
 * team は始めたときの編成の写し（技・持ち物・戦術ルール）。変えられるのは並び順だけ
 * 進める関数は新しい状態を返し、その段階でできないときは null（二度押しで2回進まない）
 */

import { RULES_VERSION } from './data.js';
import { normalizeTeam } from './game.js';
import { gymById, loadProgress } from './gym.js';
import { mix } from './factory.js';
import { swapOrder } from './team-board.js';
import { loadJson, saveJson } from './safe-storage.js';

export const LEAGUE_KEY = 'pokemon-battle.league';
export const LEAGUE_BEST_KEY = 'pokemon-battle.league-best';
export const FOES = ['e1', 'e2', 'e3', 'e4', 'champion'].map(gymById);

export const isLeagueOpen = (progress = loadProgress()) => !!(progress.champion & 1);

// 始める。編成が正しくなければ null。before は挑む前の最高の人数
export function newLeague(seed, team, before = 0) {
    const copy = normalizeTeam(team, RULES_VERSION);
    return copy && { v: 1, seed: seed >>> 0, phase: 'ready', wins: 0, team: copy, before, battle: null };
}

// 次の対戦を始める形（コントローラーに渡す）
export function leagueSetup(run, name) {
    if (run?.phase !== 'ready') return null;
    const n = run.wins + 1;
    const foe = FOES[run.wins];
    return {
        players: [{ name, isCPU: false }, { name: foe.name, isCPU: true }],
        options: { seed: mix(run.seed, n), first: 0, level: 'strong', rules: RULES_VERSION, map: foe.map, league: n },
        team: structuredClone(run.team),
        foeTeam: structuredClone(foe.team)
    };
}

// 対戦中の記録を残し、決着していれば次の段階へ（1回だけ）
export function settleLeague(run, record, result) {
    if (run?.phase !== 'battle' && run?.phase !== 'ready') return null;
    const n = run.wins + 1;
    if (record.options.league !== n || record.options.seed !== mix(run.seed, n)) return null;
    if (!result) return { ...run, phase: 'battle', battle: record };
    if (result.winner !== 0) return { ...run, phase: 'over', battle: null };
    return { ...run, phase: n === FOES.length ? 'clear' : 'ready', wins: n, battle: null };
}

// 次の対戦の前に、手持ちの a 番目と b 番目の並びを入れ替える
export function reorderLeague(run, a, b) {
    if (run?.phase !== 'ready' || a === b || !run.team[a] || !run.team[b]) return null;
    return { ...run, team: swapOrder(run.team, a, b) };
}

// 保存した状態を確かめる。壊れていれば null
export function checkLeague(saved) {
    if (saved?.v !== 1 || !Number.isInteger(saved.seed) || !Number.isInteger(saved.wins) || saved.wins < 0) return null;
    if (!['ready', 'battle', 'over', 'clear'].includes(saved.phase)) return null;
    if (saved.phase === 'clear' ? saved.wins !== FOES.length : saved.wins >= FOES.length) return null;
    if (!normalizeTeam(saved.team, RULES_VERSION)) return null;
    if (saved.phase === 'battle' && !(Array.isArray(saved.battle?.commands) && saved.battle.options?.league === saved.wins + 1)) return null;
    return saved;
}

export function loadLeague() {
    try {
        return checkLeague(loadJson(LEAGUE_KEY, null));
    } catch {
        return null;
    }
}

export const saveLeague = (run) => saveJson(LEAGUE_KEY, run);

// 残すもの { wins: 最高の人数, clears: 制覇した回数, team: 最高記録のときの編成（今は使えなければ null） }
export function loadLeagueBest() {
    const none = { wins: 0, clears: 0, team: null };
    try {
        const saved = loadJson(LEAGUE_BEST_KEY, null);
        const count = (n, max) => Number.isInteger(n) && n >= 0 && n <= max;
        if (saved?.v !== 1 || !count(saved.wins, FOES.length) || !count(saved.clears, Number.MAX_SAFE_INTEGER)) return none;
        return { wins: saved.wins, clears: saved.clears, team: normalizeTeam(saved.team, RULES_VERSION) };
    } catch {
        return none;
    }
}

// 勝ったあとの状態で1回だけ呼ぶ。編成は、人数が伸びたときと制覇したときに残し替える
export function recordLeagueWin(run) {
    const best = loadLeagueBest();
    const clear = run.phase === 'clear';
    const better = clear || run.wins > best.wins;
    saveJson(LEAGUE_BEST_KEY, {
        v: 1,
        wins: Math.max(best.wins, run.wins),
        clears: best.clears + (clear ? 1 : 0),
        team: better ? run.team : best.team
    });
}
