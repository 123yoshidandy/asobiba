/**
 * CPU とヒント。見えている地図と兵だけを使う（これから振るさいころは見ない）
 * CPU の迷いは、シード・手数・席から作った別の乱数で決める（ゲームの乱数は使わない）
 */

import { createRandom } from './random.js';
import { CPU_LEVEL_LABELS, createNormalizeLevel } from './cpu-levels.js';
import { COUNT, ISLANDS, MEMBERS, NEIGHBORS, TERRITORIES } from './map.js';

export const LEVELS = CPU_LEVEL_LABELS;
export const PROFILES = { easy: { id: 'easy' }, normal: { id: 'normal' }, strong: { id: 'strong' } };
export const normalizeLevel = createNormalizeLevel();

const cpuRandom = (game, seat) => createRandom((game.options.seed ^ Math.imul(game.commands.length + 1, 0x9e3779b1) ^ (seat << 7)) >>> 0);

export const cpuActors = (game) => game.actors().filter(s => game.players[s].isCPU);

// ---- 勝ち目の表：攻め側の兵 a（残す1人を含む）が、守り d を取れる見込み ----

// さいころの数ごとの、守りが失う数の割合
const ROLLS = (() => {
    const all = (n) => (n === 0 ? [[]] : all(n - 1).flatMap(r => [1, 2, 3, 4, 5, 6].map(v => [...r, v])));
    const table = {};
    for (const a of [1, 2, 3]) {
        for (const d of [1, 2]) {
            const pairs = Math.min(a, d);
            const count = Array(pairs + 1).fill(0);
            const defs = all(d).map(r => r.sort((x, y) => y - x));
            for (const att of all(a).map(r => r.sort((x, y) => y - x))) {
                for (const def of defs) count[[...Array(pairs).keys()].filter(i => att[i] > def[i]).length]++;
            }
            const total = 6 ** (a + d);
            table[`${a}${d}`] = count.map(c => c / total);
        }
    }
    return table;
})();

const SIZE = 40;
const ODDS = [];
for (let a = 0; a < SIZE; a++) {
    ODDS.push(Array(SIZE).fill(0));
    ODDS[a][0] = 1;
    for (let d = 1; d < SIZE && a >= 2; d++) {
        const dice = Math.min(3, a - 1);
        const guard = Math.min(2, d);
        const pairs = Math.min(dice, guard);
        ODDS[a][d] = ROLLS[`${dice}${guard}`].reduce((sum, p, wins) => sum + p * ODDS[a - (pairs - wins)][d - wins], 0);
    }
}
export function winOdds(a, d) {
    const scale = Math.max(1, Math.max(a, d) / (SIZE - 1));
    return ODDS[Math.floor(a / scale)][Math.ceil(d / scale)];
}

// ---- 調べる ----

const enemies = (game, seat, spot) => NEIGHBORS[spot].filter(i => game.owner[i] !== seat);
const threat = (game, seat, spot) => enemies(game, seat, spot).reduce((sum, i) => sum + game.armies[i] - 1, 0);
const best = (list, score) => list.reduce((a, b) => (a === null || score(b) > score(a) ? b : a), null);

// その領地を取る値打ち
function value(game, seat, spot) {
    const island = TERRITORIES[spot].island;
    const others = MEMBERS[island].filter(i => i !== spot);
    const mine = others.filter(i => game.owner[i] === seat).length;
    let v = 1 + mine / others.length;
    if (mine === others.length) v += ISLANDS[island].bonus;
    const foe = game.owner[spot];
    if (game.ownsIsland(foe, island)) v += ISLANDS[island].bonus * 0.8;
    if (game.countOf(foe) === 1) v += 4;
    return v;
}

function attacks(game, seat) {
    const list = [];
    for (let from = 0; from < COUNT; from++) {
        if (game.owner[from] !== seat || game.armies[from] < 2) continue;
        for (const to of enemies(game, seat, from)) list.push({ from, to, odds: winOdds(game.armies[from], game.armies[to]) });
    }
    return list;
}

// ---- 強さごとの打ち方 ----

function easyCommand(game, seat, rand) {
    const own = game.spotsOf(seat);
    const pick = (list) => list[Math.floor(rand() * list.length)];
    if (game.phase === 'place') {
        const border = own.filter(i => enemies(game, seat, i).length);
        return { type: 'place', to: pick(border.length && rand() < 0.7 ? border : own), n: game.reserve };
    }
    if (game.phase === 'occupy') return { type: 'occupy', n: game.pending.min + Math.floor(rand() * (game.pending.max - game.pending.min + 1)) };
    if (game.phase === 'move') return { type: 'skip' };
    const list = attacks(game, seat).filter(a => a.odds > 0.4);
    if (!list.length || rand() < 0.25) return { type: 'endAttack' };
    const { from, to } = pick(list);
    return { type: 'attack', from, to, all: true };
}

// 守りの手薄な敵の隣に置く
function normalPlace(game, seat, rand) {
    const border = game.spotsOf(seat).filter(i => enemies(game, seat, i).length);
    const score = (i) => game.armies[i] - Math.min(...enemies(game, seat, i).map(e => game.armies[e])) + rand() * 4;
    return { type: 'place', to: best(border, score), n: game.reserve };
}

// 取れそうで値打ちの高い相手の隣に置く。そろっている島の守りが危なければ、先にそこを厚くする
function strongPlace(game, seat, rand) {
    const border = game.spotsOf(seat).filter(i => enemies(game, seat, i).length);
    const weak = border.filter(i => game.ownsIsland(seat, TERRITORIES[i].island) && threat(game, seat, i) > game.armies[i] + 1);
    if (weak.length && game.countOf(seat) + 2 < game.goal) {
        const spot = best(weak, i => threat(game, seat, i) - game.armies[i]);
        return { type: 'place', to: spot, n: Math.ceil(game.reserve / 2) };
    }
    const score = (i) => Math.max(...enemies(game, seat, i).map(e => value(game, seat, e) * winOdds(game.armies[i] + game.reserve, game.armies[e]))) + game.armies[i] * 0.04 + rand() * 0.1;
    return { type: 'place', to: best(border, score), n: game.reserve };
}

function strongAttack(game, seat) {
    const need = game.goal - game.countOf(seat);
    const list = attacks(game, seat).filter(a => game.armies[a.from] >= 3 || a.odds > 0.7);
    // あと少しで勝ちなら、分が悪くても攻める
    const floor = need <= 2 ? 0.2 : 0.55;
    const good = list.filter(a => a.odds >= floor || (game.armies[a.from] > 3 && game.armies[a.from] > game.armies[a.to] + 2));
    const chosen = best(good, a => a.odds * (value(game, seat, a.to) + 1));
    return chosen ? { type: 'attack', from: chosen.from, to: chosen.to, all: true } : { type: 'endAttack' };
}

function normalAttack(game, seat, rand) {
    const good = attacks(game, seat).filter(a => game.armies[a.from] >= game.armies[a.to] + 2);
    const chosen = best(good, a => a.odds + rand() * 0.3);
    return chosen ? { type: 'attack', from: chosen.from, to: chosen.to, all: true } : { type: 'endAttack' };
}

// 取ったあと、敵が多い側に兵を寄せる
function occupy(game, seat) {
    const { from, to, min, max } = game.pending;
    const here = threat(game, seat, from);
    const there = threat(game, seat, to) + enemies(game, seat, to).length;
    const total = game.armies[from] + game.armies[to];
    const n = here + there === 0 ? max : here === 0 && !enemies(game, seat, from).length ? max : Math.round(total * there / (here + there));
    return { type: 'occupy', n: Math.min(max, Math.max(min, n)) };
}

// 内側の兵を、いちばん危ない前線へ
function fortify(game, seat) {
    const inner = game.spotsOf(seat).filter(i => !enemies(game, seat, i).length && game.armies[i] > 1);
    for (const from of inner.sort((a, b) => game.armies[b] - game.armies[a])) {
        const targets = game.reach(from).filter(i => enemies(game, seat, i).length);
        const to = best(targets, i => threat(game, seat, i) - game.armies[i]);
        if (to !== null) return { type: 'move', from, to, n: game.armies[from] - 1 };
    }
    return { type: 'skip' };
}

export function chooseCommand(game, seat, profile) {
    const rand = cpuRandom(game, seat);
    if (profile.id === 'easy') return easyCommand(game, seat, rand);
    const strong = profile.id === 'strong';
    if (game.phase === 'place') return strong ? strongPlace(game, seat, rand) : normalPlace(game, seat, rand);
    if (game.phase === 'attack') return strong ? strongAttack(game, seat) : normalAttack(game, seat, rand);
    if (game.phase === 'occupy') return occupy(game, seat);
    return fortify(game, seat);
}

// ヒント：自分の番でなければ null。強さは固定
export function suggest(game, seat) {
    if (game.actors()[0] !== seat) return null;
    return chooseCommand(game, seat, PROFILES.strong);
}

export function runCpuStep(game, seat, profile = PROFILES.normal) {
    if (seat === undefined) return false;
    if (game.applyCommand(seat, chooseCommand(game, seat, profile))) return true;
    // 断られたら、必ず進む手を打つ
    const fallback = {
        place: { type: 'place', to: game.owner.indexOf(seat), n: game.reserve },
        attack: { type: 'endAttack' },
        occupy: { type: 'occupy', n: game.pending?.min },
        move: { type: 'skip' }
    }[game.phase];
    return game.applyCommand(seat, fallback);
}
