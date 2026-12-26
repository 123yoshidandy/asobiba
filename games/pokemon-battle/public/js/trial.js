/**
 * 編成を試す：今の編成を CPU の手持ちと自動で戦わせて、勝率と働きを数える
 * シードは決まった並びで、同じシードを先手と後手で1回ずつ。同じ編成・同じ条件なら同じ結果になる
 * 対戦の成績や「続きから」には触れない
 */

import Game from './game.js';
import { chooseCommand } from './cpu-player.js';
import { RULES_VERSION, SPECIES, TEAM_SIZE } from './data.js';
import { loadJson, saveJson } from './safe-storage.js';
import { gymById } from './gym.js';

export const TRIAL_KEY = 'pokemon-battle.trial';
export const CONTROLS = { tactics: '戦術ルール', strong: 'つよい' };
// 試合の数（偶数）。どれも手元の計算機で10秒以内に終わる数（測ると「つよい」は1試合で0.5〜1秒、ほかは数ミリ秒）
// ジムの相手は1手だけを読むので軽い（「つよい」のジムは 6〜27ミリ秒）。「つよい」のジムは半分にする
export const trialGames = (control, level, gym) => {
    if (gym) return gymById(gym).level === 'strong' ? 100 : 200;
    const strong = (control === 'strong') + (level === 'strong');
    return strong === 2 ? 8 : strong === 1 ? 16 : 200;
};
const SEED_BASE = 9060;
const GYM_SEED_BASE = 7_000_000; // ジムの相手を試すときのシード（本番の対戦は時刻と乱数から作る）
const HISTORY_MAX = 12; // 相手（CPU の強さ・ジム）ごとに残す数

// 履歴で相手を見分ける名前
export const foeKey = ({ level, gym }) => (gym ? `gym:${gym}` : level);

// 1手ずつ yield する1試合。戻り値：{ game, kills, falls, taken }
// gym があれば、本番と同じ相手・マップ・強さ・先手（強さの指定は使わない。どちらの「つよい」も1手だけを読む）
export function* playMatch(team, { control, level: chosen, gym, seedBase }, n) {
    const foe = gym ? gymById(gym) : null;
    const level = foe ? foe.level : chosen;
    const game = new Game(
        [{ name: '自分' }, { name: 'CPU', isCPU: true }],
        foe ? { seed: (seedBase ?? GYM_SEED_BASE) + n, first: 0, level, rules: RULES_VERSION, map: foe.map, gym }
            : { seed: (seedBase ?? SEED_BASE) + Math.floor(n / 2), first: n % 2, level, rules: RULES_VERSION }
    );
    const send = (seat, command) => {
        if (!game.applyCommand(seat, command)) throw new Error(game.lastError ?? '手が打てません');
    };
    send(0, { type: 'team', team: JSON.parse(JSON.stringify(team)) });
    send(1, foe ? { type: 'team', team: structuredClone(foe.team) } : chooseCommand(game, 1, level));
    const kills = Array(TEAM_SIZE).fill(0); // 自分の攻撃で相手をたおした数
    const falls = Array(TEAM_SIZE).fill(null); // 自分が倒れたターン
    const taken = []; // 自分のポケモンをたおした相手
    const heavy = control === 'strong' || level === 'strong';
    for (let step = 0; step < 1000 && !game.isOver(); step++) {
        const seat = game.actors()[0];
        const round = game.round;
        let command;
        if (seat === 0 && control === 'tactics') {
            const unit = game.sides[0].units.findIndex(u => !u.fainted && !u.acted);
            command = unit < 0 ? { type: 'end' } : { type: 'auto', unit };
        } else {
            command = chooseCommand(game, seat, seat === 0 ? 'strong' : level);
        }
        send(seat, command);
        for (const e of game.events) {
            if (e.type !== 'attack' || !e.fainted) continue;
            if (e.seat === 0) kills[e.unit]++;
            else taken.push(game.sides[1].units[e.unit].id);
        }
        game.sides[0].units.forEach((u, i) => { if (u.fainted && falls[i] === null) falls[i] = round; });
        // 読みに時間がかかる条件だけ、1手ごとに区切る（画面の側で回すときに、固まらないように）
        if (heavy) yield;
    }
    return { game, kills, falls, taken };
}

export const emptyStats = (total) => ({
    games: 0, total, wins: 0, losses: 0, draws: 0, fallen: 0,
    units: Array.from({ length: TEAM_SIZE }, () => ({ kills: 0, survived: 0, fallRounds: 0 })),
    foes: {} // 負けた試合で、自分をたおした相手の回数
});

export function addMatch(stats, { game, kills, falls, taken }) {
    const winner = game.result.winner;
    stats.games++;
    if (winner === 0) stats.wins++;
    else if (winner === 1) stats.losses++;
    else stats.draws++;
    stats.fallen += TEAM_SIZE - game.result.left[1];
    stats.units.forEach((u, i) => {
        u.kills += kills[i];
        if (falls[i] === null) u.survived++;
        else u.fallRounds += falls[i];
    });
    if (winner === 1) for (const id of taken) stats.foes[id] = (stats.foes[id] ?? 0) + 1;
    return stats;
}

// setup: { team, control, level, gym?, games, base }。1試合ごとに途中の集計を yield する
// base（前の集計）があれば、その続きの番号から games 試合を足す。一度に試したときと同じ結果になる
export function* runTrial({ team, control, level, gym, games = trialGames(control, level, gym), base = null }) {
    const stats = base ? structuredClone(base) : emptyStats(games);
    const start = stats.games;
    stats.total = start + games;
    for (let n = start; n < stats.total; n++) {
        const match = yield* playMatch(team, { control, level, gym }, n);
        yield structuredClone(addMatch(stats, match));
    }
    return stats;
}

// まとめて比べる編成：今の編成（at が null）と、中身の違う控え（at が枠の番号）。「つよい」は戦術ルールだけ違うものを同じに数える
export function compareEntries(team, stash, control) {
    const seen = new Set();
    return [team, ...stash].flatMap((entry, i) => {
        if (!entry) return [];
        const sig = teamSig(entry, control);
        if (seen.has(sig)) return [];
        seen.add(sig);
        return [{ at: i ? i - 1 : null, team: entry }];
    });
}

// 1編成あたりの試合数：全部で「試す」の2倍まで（偶数）
export const compareGames = (count, control, level, gym) => {
    const one = trialGames(control, level, gym);
    return Math.min(one, Math.floor(one / count) * 2);
};

// いくつかの編成を、同じ相手・同じシードで試す。1戦ずつ順に回すので、途中で止めても条件がそろう
// yield するのは、全部の編成が同じ試合数になるたびの集計の列。途中の区切りは undefined
export function* runCompare({ teams, control, level, gym, games }) {
    const rows = teams.map(() => emptyStats(games));
    for (let n = 0; n < games; n++) {
        for (let i = 0; i < teams.length; i++) {
            addMatch(rows[i], yield* playMatch(teams[i], { control, level, gym }, n));
            if (i < teams.length - 1) yield;
        }
        yield structuredClone(rows);
    }
    return rows;
}

// いちばん働いた1匹と、早く倒れる1匹（番号）
export function standouts(stats) {
    const order = (score) => stats.units.map((u, i) => i).sort((a, b) => {
        const x = score(stats.units[a]), y = score(stats.units[b]);
        return y[0] - x[0] || y[1] - x[1] || a - b;
    });
    const fallRound = (u) => (stats.games > u.survived ? u.fallRounds / (stats.games - u.survived) : Infinity);
    const best = order(u => [u.kills, u.survived])[0];
    const early = order(u => [-u.survived, -fallRound(u)])[0];
    return { best: stats.units[best].kills ? best : null, early: stats.units[early].survived < stats.games ? early : null };
}

export const topFoes = (stats, count = 3) => Object.entries(stats.foes)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, count)
    .map(([id, n]) => ({ id, count: n }));

export const winRate = ({ wins, games }) => (games ? wins / games : 0);

// 勝率の差が、偶然でも起こる範囲か（2つの割合の差の検定。およそ95%の目安）
// いくつもの中でいちばん上を選ぶときは、z を大きくして厳しくする
export function isLuck(a, b, z = 1.96) {
    if (!a.games || !b.games) return true;
    const p = (a.wins + b.wins) / (a.games + b.games);
    const se = Math.sqrt(p * (1 - p) * (1 / a.games + 1 / b.games));
    return Math.abs(winRate(a) - winRate(b)) <= z * se;
}

// 編成の見分け。「つよい」は戦術ルールを使わないので、比べに入れない
export const teamSig = (team, control) => JSON.stringify(team.map(t => [t.id, t.moves, t.item ?? null, control === 'tactics' ? t.rules.map(r => [r.cond, r.act]) : 0]));

const isCount = (v) => Number.isInteger(v) && v >= 0;
const validRecord = (r) => r !== null && typeof r === 'object' && Object.hasOwn(CONTROLS, r.control) && typeof r.level === 'string' && typeof r.sig === 'string'
    && Array.isArray(r.ids) && r.ids.length === TEAM_SIZE && r.ids.every(id => Object.hasOwn(SPECIES, id))
    && isCount(r.ver) && isCount(r.wins) && isCount(r.games) && r.games > 0 && r.wins <= r.games;

export function loadHistory() {
    try {
        const list = loadJson(TRIAL_KEY, []);
        return Array.isArray(list) ? list.filter(validRecord) : [];
    } catch {
        return [];
    }
}

// 同じ条件で、ちがう編成を試した中のいちばん新しいもの
export function previousRecord(history, { team, control, ...foe }) {
    const sig = teamSig(team, control);
    const level = foeKey(foe);
    // 決まりの版がちがう結果は、比べない
    return history.find(r => r.ver === RULES_VERSION && r.control === control && r.level === level && r.sig !== sig) ?? null;
}

// 最後まで試した結果を残す（新しい順）
export function recordTrial({ team, control, ...foe }, stats) {
    const level = foeKey(foe);
    const record = { ver: RULES_VERSION, control, level, sig: teamSig(team, control), ids: team.map(t => t.id), wins: stats.wins, games: stats.games };
    const rest = loadHistory().filter(r => !(r.ver === RULES_VERSION && r.control === control && r.level === level && r.sig === record.sig));
    const count = {};
    saveJson(TRIAL_KEY, [record, ...rest].filter(r => (count[r.level] = (count[r.level] ?? 0) + 1) <= HISTORY_MAX));
}
