/**
 * CPU 同士を多数回対戦させて、強さごとの勝率・決着のしかた・進まなくなった試合を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [最初のシード] [決まりの版（省くと2）]
 *   強さの組（やさしい・ふつう・つよい）ごとに、先手と後手を入れ替えて半分ずつ遊ぶ
 *         node scripts/cpu-match.mjs gym [相手の番号（カンマ区切り。省くと全員）] [試合数（省くと600）] [最初のシード]
 *   ジムめぐりの相手ごとの勝率。自分の側は、シードごとに「つよい」が選ぶいろいろな編成で、どちらも1手読み（README の難しさの表）
 *         node scripts/cpu-match.mjs league [試合数（省くと100）] [最初のシード]
 *   リーグ戦の相手ごとの勝率と、5人通しの割合。決まった10編成を、1手読みと返しまで読む「つよい」の2通りで動かす
 */

import Game from '../public/js/game.js';
import { GYMS, gymById, starsOf } from '../public/js/gym.js';
import { RULES_VERSION, SPECIES, START_RULES } from '../public/js/data.js';
import { pickItems } from '../public/js/traits.js';
import { defaultTeam } from '../public/js/team.js';
import { FOES, newLeague, leagueSetup } from '../public/js/league.js';
import { chooseCommand, bestAction, searchAction, LEVELS, LEVEL_NAMES } from '../public/js/cpu-player.js';

const MAX_STEPS = 2000;

// levels[seat] の強さで、終局まで打つ
export function playMatch({ levels, seed, first = 0, rules = 1 }) {
    const game = new Game([{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }], { seed, first, rules });
    let steps = 0;
    while (!game.isOver() && steps < MAX_STEPS) {
        const seat = game.actors()[0];
        const command = chooseCommand(game, seat, levels[seat]);
        if (!command || !game.applyCommand(seat, command)) break;
        steps++;
    }
    return game;
}

// a と b の強さで games 試合。a の勝ち・負け・引き分けと、KO・判定の数、進まなくなった数
export function runMatches({ a, b, games, seedBase = 1, rules = RULES_VERSION }) {
    const r = { wins: 0, losses: 0, draws: 0, ko: 0, time: 0, stuck: 0, rounds: 0 };
    for (let n = 0; n < games; n++) {
        const aSeat = n % 2;
        const levels = aSeat === 0 ? [a, b] : [b, a];
        const game = playMatch({ levels, seed: seedBase + Math.floor(n / 2), first: 0, rules });
        if (!game.isOver()) {
            r.stuck++;
            continue;
        }
        const w = game.result.winner;
        if (w === null) r.draws++;
        else if (w === aSeat) r.wins++;
        else r.losses++;
        r[game.result.reason]++;
        r.rounds += game.round;
    }
    // scripts/cpu-strength.mjs が読む形
    r.winsA = r.wins;
    r.winsB = r.losses;
    return r;
}

// ジムめぐりの相手と games 試合。win は勝率、keep・fast は勝った試合のうち星の条件を満たした割合
// team を渡すと、その編成（技・持ち物・戦術ルール）で挑む
export function measureGym(gym, { games = 600, seedBase = 910000, team = null } = {}) {
    let wins = 0, keep = 0, fast = 0;
    for (let n = 0; n < games; n++) {
        const game = new Game([{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }], { seed: seedBase + n, first: 0, level: gym.level, rules: RULES_VERSION, map: gym.map, gym: gym.id });
        const send = (seat, command) => {
            if (!game.applyCommand(seat, command)) throw new Error(`${gym.id} ${game.lastError}`);
        };
        send(0, team ? { type: 'team', team: structuredClone(team) } : chooseCommand(game, 0, 'strong'));
        send(1, { type: 'team', team: structuredClone(gym.team) });
        for (let i = 0; i < MAX_STEPS && !game.isOver(); i++) {
            const seat = game.actors()[0];
            send(seat, chooseCommand(game, seat, seat === 0 ? 'strong' : gym.level));
        }
        const stars = starsOf(gym, game.result, game.round);
        if (stars & 1) wins++;
        if (stars & 2) keep++;
        if (stars & 4) fast++;
    }
    return { win: wins / games, keep: wins ? keep / wins : 0, fast: wins ? fast / wins : 0, games };
}

// README「ジムめぐり」の表の編成（技と持ち物はおすすめ）
const TABLE_TEAMS = [
    ['表・四天王1向け', ['arcanine', 'breloom', 'charizard', 'alakazam', 'jolteon', 'venusaur']],
    ['表・四天王2向け', ['venusaur', 'sylveon', 'blissey', 'togekiss', 'sceptile', 'gyarados']],
    ['表・四天王3向け', ['golem', 'milotic', 'excadrill', 'tyranitar', 'snorlax', 'mamoswine']],
    ['表・四天王4向け', ['excadrill', 'venusaur', 'dragonite', 'jolteon', 'machamp', 'arcanine']],
    ['表・チャンピオン向け', ['gengar', 'lapras', 'dragonite', 'sylveon', 'charizard', 'mamoswine']]
];
const recommended = (ids) => {
    const items = pickItems(ids);
    return ids.map((id, i) => ({ id, moves: [...SPECIES[id].set], rules: START_RULES.map(r => ({ ...r })), item: items[i] }));
};

// 表の5編成・はじめの編成・「つよい」が選ぶ4編成
export function leagueTeams() {
    const picked = [1, 2, 3, 4].map(seed => {
        const game = new Game([{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }], { seed, first: 0, rules: RULES_VERSION });
        const team = chooseCommand(game, 0, 'strong').team;
        return [`おまかせ編成${seed}`, team.map(m => ({ ...m, rules: START_RULES.map(r => ({ ...r })) }))];
    });
    return [...TABLE_TEAMS.map(([name, ids]) => [name, recommended(ids)]), ['はじめの編成', defaultTeam()], ...picked];
}

// 同じ編成で games 回の挑戦。相手ごとの勝率は、途中で負けても5戦とも遊んで数える。clear は5人全部に勝った割合
export function measureLeague(team, { games = 100, seedBase = 1, pick = searchAction } = {}) {
    const wins = FOES.map(() => 0);
    let clear = 0;
    for (let k = 0; k < games; k++) {
        const run = newLeague(seedBase + k, team);
        let all = true;
        FOES.forEach((foe, i) => {
            const setup = leagueSetup({ ...run, wins: i }, 'A');
            const game = new Game(setup.players, setup.options);
            const send = (seat, command) => {
                if (!game.applyCommand(seat, command)) throw new Error(`${foe.id} ${game.lastError}`);
            };
            send(0, { type: 'team', team: setup.team });
            send(1, { type: 'team', team: setup.foeTeam });
            for (let n = 0; n < MAX_STEPS && !game.isOver(); n++) {
                const seat = game.actors()[0];
                send(seat, seat === 0 ? pick(game, seat) ?? { type: 'end' } : chooseCommand(game, seat, setup.options.level));
            }
            if (game.result?.winner === 0) wins[i]++;
            else all = false;
        });
        if (all) clear++;
    }
    return { rates: wins.map(w => w / games), clear: clear / games, games };
}

// 版3の「つよい」（相手の返しまで読む）と、1手だけを見る考え方の対戦。先手後手と席を4局で一巡させる
export function compareSearch({ games, seedBase = 1, candidates }) {
    let wins = 0;
    const times = [];
    for (let k = 0; k < games; k++) {
        const me = k % 2;
        const game = new Game([{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }], { seed: seedBase + (k >> 2), rules: 3, first: (k >> 1) % 2 });
        while (!game.isOver()) {
            const seat = game.actors()[0];
            let command;
            if (game.phase === 'setup') command = chooseCommand(game, seat, 'strong');
            else if (seat === me) {
                const t = performance.now();
                command = searchAction(game, seat, candidates) ?? { type: 'end' };
                times.push(performance.now() - t);
            } else command = bestAction(game, seat) ?? { type: 'end' };
            if (!game.applyCommand(seat, command)) throw new Error(game.lastError);
        }
        wins += game.result.winner === me ? 1 : game.result.winner === null ? 0.5 : 0;
    }
    times.sort((a, b) => a - b);
    const at = (rate) => times[Math.min(times.length - 1, Math.floor(times.length * rate))];
    return { rate: wins / games, games, median: at(0.5), p90: at(0.9), max: at(1) };
}

if (import.meta.url === `file://${process.argv[1]}` && process.argv[2] === 'search') {
    const r = compareSearch({ games: Number(process.argv[3] ?? 400), seedBase: Number(process.argv[4] ?? 1), candidates: process.argv[5] ? Number(process.argv[5]) : undefined });
    console.log(`先を読む つよい 対 1手だけ：勝率 ${(r.rate * 100).toFixed(1)}%（${r.games} 戦）`);
    console.log(`1手の時間 ms：中央 ${r.median.toFixed(1)}・90% ${r.p90.toFixed(1)}・最大 ${r.max.toFixed(1)}`);
} else if (import.meta.url === `file://${process.argv[1]}` && process.argv[2] === 'league') {
    const games = Number(process.argv[3] ?? 100);
    const seedBase = Number(process.argv[4] ?? 1);
    const percent = (v) => `${Math.round(v * 100)}%`;
    console.log(`リーグ戦・${games}回ずつ・シード${seedBase}〜`);
    console.log(`| 編成 | 自分の読み | ${FOES.map(f => f.rank).join(' | ')} | 5人通し |`);
    console.log(`|---|---|${FOES.map(() => '---').join('|')}|---|`);
    for (const [name, team] of leagueTeams()) {
        for (const [label, pick] of [['1手', bestAction], ['返しまで', searchAction]]) {
            const r = measureLeague(team, { games, seedBase, pick });
            console.log(`| ${name} | ${label} | ${r.rates.map(percent).join(' | ')} | ${percent(r.clear)} |`);
        }
    }
} else if (import.meta.url === `file://${process.argv[1]}` && process.argv[2] === 'gym') {
    const ids = process.argv[3] && process.argv[3] !== 'all' ? process.argv[3].split(',') : GYMS.map(g => g.id);
    const options = { games: Number(process.argv[4] ?? 600), seedBase: Number(process.argv[5] ?? 910000) };
    const percent = (v) => `${Math.round(v * 100)}%`;
    for (const id of ids) {
        const gym = gymById(id);
        const r = measureGym(gym, options);
        console.log(`${id} ${gym.name}：勝率 ${percent(r.win)}（${r.games}戦）・勝った中で、残す星 ${percent(r.keep)}・ターンの星 ${percent(r.fast)}`);
    }
} else if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 40);
    const seedBase = Number(process.argv[3] ?? 1);
    const rules = Number(process.argv[4] ?? 3);
    const pairs = [['normal', 'easy'], ['strong', 'easy'], ['strong', 'normal'], ['strong', 'strong']];
    let stuck = 0;
    for (const [a, b] of pairs) {
        const started = Date.now();
        const r = runMatches({ a, b, games, seedBase, rules });
        stuck += r.stuck;
        const done = games - r.stuck;
        console.log(`${LEVEL_NAMES[a]} 対 ${LEVEL_NAMES[b]}・${games}試合（${((Date.now() - started) / 1000).toFixed(1)}秒）`
            + `：${r.wins}勝 ${r.losses}敗 ${r.draws}分（勝率 ${(100 * r.wins / Math.max(1, done)).toFixed(0)}%）`
            + ` KO ${r.ko}・判定 ${r.time}・平均 ${(r.rounds / Math.max(1, done)).toFixed(1)}ターン${r.stuck ? `・進まなくなった ${r.stuck}` : ''}`);
    }
    if (stuck) process.exitCode = 1;
    console.log(`強さ：${LEVELS.map(l => LEVEL_NAMES[l]).join(' < ')}`);
}
