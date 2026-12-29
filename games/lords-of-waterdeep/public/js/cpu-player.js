/**
 * CPU
 * 打てる手（置く場所・選ぶもの）を1つずつ、ゲームの写しで試し、その後の自分の状態を点数にして一番よい手を選ぶ
 * - 写しでは、見えない山札（クエスト・陰謀・建物）を CPU 用の乱数で混ぜ直す（山札の順をのぞかない）
 * - ゲームの乱数は使わない（記録の再現がずれないように）
 * - 試した後に出る決めごとは、簡単な決め方（greedy）で答えて先へ進めてから点数を付ける
 *
 * 強さ
 * - easy（やさしい）：始めたばかりの人のように、その場でもらえる点に飛びつき、資源は軽く見る（ロードの目標・クエストに足りない資源・建物の先の値打ちは考えない）。5人戦では、ほとんど無作為に選ぶ
 * - normal（ふつう）：ロードの目標に合うクエストを重く見て、建物とプロットの先の値打ちも数える
 * - strong（つよい）：ふつうと同じ見方で、手元の陰謀カードの値打ちを軽く見る（1.6 → 0.3。使わずに抱えるより、クエストと建物に手を回す）
 *   あわせて、港（陰謀カードを使い、ラウンドの終わりに置き直せる）を高く見る。人数ごとの重み（STRONG_BY_PLAYERS）も重ねる
 */

import { createRandom } from './random.js';
import {
    QUEST_BY_ID, LORD_BY_ID, BUILDING_BY_ID, SPACE_BY_ID, CUBES, RESOURCES, UNIT, units, FAVOR_OPTIONS
} from './cards.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };

// 旧い強さの id（hard・expert・practice など）を今の id に読み替える（保存した設定や遊びかけを読むときに通す）
export const normalizeLevel = createNormalizeLevel();

// クエストの見込みの付け方 [そろっていなくても見込む割合, そろい具合の効き方, 重く見るクエストの数]（easy は normal の判断を使う）
export const TUNING = { normal: [0.2, 1, 4], strong: [0.2, 1, 4] };
// 評価の重み { capacity: 1手あたりの集められる量, building: 建物1つ・残り1回あたりの点, intrigue: 陰謀1枚の点 }
export const WEIGHTS = { normal: { capacity: 2.4, building: 0.9, intrigue: 1.6 }, strong: { capacity: 2.4, building: 0.9, intrigue: 0.3 } };

// つよいの、人数ごとの重み（上の値に重ねる）。「つよい1人・ほかはふつう」の対戦で、人数ごとに合わせた
// harbor：港に置く手への上乗せ／building・intrigue・capacity：WEIGHTS の置き換え／plot：プロットの値打ちの倍率／deny：ほかの人がほしい場所を先に取る重み
const STRONG_BY_PLAYERS = {
    2: { harbor: 6 },
    3: { harbor: 6, building: 1.44, intrigue: 0.9 },
    4: { harbor: 6, building: 2.304, intrigue: 0, capacity: 3.6, plot: 0.625, deny: 0.3 },
    5: { harbor: 6, building: 2.304, intrigue: 0.9, capacity: 3.6, plot: 0.625 }
};

const strongOf = (game, level) => (level === 'strong' ? { ...WEIGHTS.strong, ...STRONG_BY_PLAYERS[game.players.length] } : null);

export function isCpuTurn(game) {
    const [seat] = game.actors();
    return seat !== undefined && game.players[seat].isCPU;
}

// CPU の番なら1手打つ。打てたら true
export function runCpuStep(game) {
    const [seat] = game.actors();
    if (seat === undefined) return false;
    const level = game.players[seat].cpuLevel;
    let command = null;
    try {
        command = chooseCommand(game, seat, level);
    } catch (error) {
        console.error(error);
    }
    if (command && game.applyCommand(seat, command)) return true;
    // 思わぬことで決められなかったら、打てる手を順に試す（必ず前へ進める）
    for (const c of candidates(game, seat)) if (game.applyCommand(seat, c)) return true;
    return false;
}

// ---- 打てる手 ----

function combos(n, types) {
    const out = [];
    const walk = (i, left, acc) => {
        if (i === types.length - 1) {
            out.push({ ...acc, [types[i]]: left });
            return;
        }
        for (let k = left; k >= 0; k--) walk(i + 1, left - k, { ...acc, [types[i]]: k });
    };
    walk(0, n, {});
    return out;
}

export function candidates(game, seat) {
    const head = game.queue[0];
    if (!head) return game.legalSpaces(seat).map(space => ({ type: 'place', space }));
    const p = game.players[seat];
    switch (head.type) {
        case 'pick': return combos(head.n, head.types).map(cubes => ({ type: 'pick', cubes }));
        case 'quest': return game.inn.map((_, index) => ({ type: 'quest', index }));
        case 'buy': return game.hall.filter(h => h && (head.free || BUILDING_BY_ID[h.id].cost <= p.res.g)).map(h => ({ type: 'buy', building: h.id }));
        case 'intrigue': {
            const seen = new Set();
            return p.intrigue.map((id, index) => ({ id, index })).filter(({ id }) => !seen.has(id) && seen.add(id)).map(({ index }) => ({ type: 'intrigue', index }));
        }
        case 'opponent': return game.opponents(seat).map(s => ({ type: 'opponent', seat: s }));
        case 'option': return FAVOR_OPTIONS.map((_, index) => ({ type: 'option', index }));
        case 'target': return game.zoarTargets(seat).map(space => ({ type: 'target', space }));
        case 'complete': return [...game.completable(seat).map(quest => ({ type: 'complete', quest })), { type: 'complete', quest: null }];
        default: return [];
    }
}

// ---- 決める ----

export function chooseCommand(game, seat, level) {
    level = normalizeLevel(level);
    const head = game.queue[0];
    if (head?.type === 'opponent') return chooseOpponent(game, seat, head);
    let list = candidates(game, seat);
    if (list.length <= 1) return list[0] ?? null;
    const salt = hashSalt(game, seat);
    // 達成できるなら必ず達成する（そろった資源を持ち越す得はほとんどない）
    if (head?.type === 'complete') list = list.filter(c => c.quest !== null);
    if (list.length <= 1) return list[0] ?? null;
    if (level === 'easy') return immediateChoice(game, seat, list, salt);
    let best = null;
    let bestScore = -Infinity;
    for (const command of list) {
        let score = simulate(game, seat, command, level, salt);
        if (command.type === 'place' && level === 'strong') score += spaceBonus(game, seat, command.space);
        if (score > bestScore) {
            bestScore = score;
            best = command;
        }
    }
    return best;
}

// やさしいの手：打った直後の点が多いもの。資源は軽く見る。同じくらいなら、その時々で変える
const EASY_RESOURCE_RATE = 0.3;
// 5人戦では、点に飛びつく打ち方でもあまり弱くならないので、この割合で打てる手から無作為に選ぶ
const EASY_RANDOM_RATE_FIVE = 0.85;
function immediateChoice(game, seat, list, salt) {
    const random = createRandom(salt ^ 0x5bd1e995);
    if (game.players.length >= 5 && random() < EASY_RANDOM_RATE_FIVE) return list[Math.floor(random() * list.length)];
    let best = list[0];
    let bestScore = -Infinity;
    for (const command of list) {
        const sim = after(game, seat, command, 'easy', salt);
        if (!sim) continue;
        const p = sim.players[seat];
        const score = p.vp + RESOURCES.reduce((sum, r) => sum + p.res[r] * UNIT[r], 0) * EASY_RESOURCE_RATE + random() * 0.5;
        if (score > bestScore) {
            bestScore = score;
            best = command;
        }
    }
    return best;
}

// 渡すもの（金貨など）は一番点の低い相手へ、義務クエストは一番点の高い相手へ
function chooseOpponent(game, seat, head) {
    const others = game.opponents(seat).map(s => game.players[s]);
    if (head.mandatory) {
        const free = others.filter(p => !game.hasMandatory(p.id));
        const pool = free.length ? free : others;
        return { type: 'opponent', seat: pool.reduce((a, b) => (b.vp > a.vp ? b : a)).id };
    }
    return { type: 'opponent', seat: others.reduce((a, b) => (b.vp < a.vp ? b : a)).id };
}

function hashSalt(game, seat) {
    let h = 2166136261 ^ (game.commands.length * 2654435761) ^ (seat * 40503) ^ (game.round * 97);
    h = Math.imul(h ^ (h >>> 13), 0x5bd1e995);
    return (h ^ (h >>> 15)) >>> 0;
}

function simulate(game, seat, command, level, salt) {
    const sim = after(game, seat, command, level, salt);
    return sim ? evaluate(sim, seat, level) : -Infinity;
}

// その手を打ったあとの、ゲームの写し（打てなければ null）
function after(game, seat, command, level, salt) {
    const sim = game.clone();
    // 見えない山札を混ぜ直す（どの手を試すときも同じ並びにして、公平に比べる）
    sim.rngState = salt;
    sim.shuffle(sim.questDeck);
    sim.shuffle(sim.intrigueDeck);
    sim.shuffle(sim.buildingDeck);
    if (!sim.applyCommand(seat, command)) return null;
    settle(sim, level);
    return sim;
}

// 決めごとを簡単な決め方で答えて、だれかが置く番まで進める
function settle(game, level) {
    for (let guard = 0; guard < 40 && game.queue.length; guard++) {
        const head = game.queue[0];
        const command = greedy(game, head.seat, head, level);
        if (command && game.applyCommand(head.seat, command)) continue;
        const fallback = candidates(game, head.seat).find(c => game.applyCommand(head.seat, c));
        if (!fallback) return;
    }
}

// ---- 簡単な決め方（試した後の先へ進めるのに使う） ----

function greedy(game, seat, head, level) {
    const p = game.players[seat];
    switch (head.type) {
        case 'pick': {
            const need = needs(game, seat, level);
            const cubes = {};
            for (let i = 0; i < head.n; i++) {
                const best = head.types.reduce((a, b) => ((need[b] ?? 0) * UNIT[b] + UNIT[b] * 0.1 > (need[a] ?? 0) * UNIT[a] + UNIT[a] * 0.1 ? b : a));
                cubes[best] = (cubes[best] ?? 0) + 1;
                need[best] = Math.max(0, (need[best] ?? 0) - 1);
            }
            return { type: 'pick', cubes };
        }
        case 'quest': {
            let best = 0;
            let bestScore = -Infinity;
            game.inn.forEach((id, index) => {
                const q = QUEST_BY_ID[id];
                const value = questValue(game, seat, q, level);
                const missing = units(shortfall(p.res, q.req));
                const score = value / Math.max(2, units(q.req)) - missing * 0.15;
                if (score > bestScore) {
                    bestScore = score;
                    best = index;
                }
            });
            return { type: 'quest', index: best };
        }
        case 'buy': {
            const options = game.hall.filter(h => h && (head.free || BUILDING_BY_ID[h.id].cost <= p.res.g));
            if (!options.length) return null;
            const best = options.reduce((a, b) => (b.vp + BUILDING_BY_ID[b.id].cost > a.vp + BUILDING_BY_ID[a.id].cost ? b : a));
            return { type: 'buy', building: best.id };
        }
        case 'intrigue': return { type: 'intrigue', index: 0 };
        case 'opponent': return chooseOpponent(game, seat, head);
        case 'option': {
            const need = needs(game, seat, level);
            let best = 0;
            let bestScore = -Infinity;
            FAVOR_OPTIONS.forEach((g, index) => {
                const score = RESOURCES.reduce((s, r) => s + Math.min(g[r] ?? 0, need[r] ?? 0) * UNIT[r] + (g[r] ?? 0) * UNIT[r] * 0.3, 0);
                if (score > bestScore) {
                    bestScore = score;
                    best = index;
                }
            });
            return { type: 'option', index: best };
        }
        case 'target': {
            const [space] = game.zoarTargets(seat);
            return space ? { type: 'target', space } : null;
        }
        case 'complete': {
            const list = game.completable(seat);
            if (!list.length) return { type: 'complete', quest: null };
            const best = list.reduce((a, b) => (questValue(game, seat, QUEST_BY_ID[b], level) > questValue(game, seat, QUEST_BY_ID[a], level) ? b : a));
            return { type: 'complete', quest: best };
        }
        default: return null;
    }
}

// ---- 点数 ----

const shortfall = (res, req) => Object.fromEntries(RESOURCES.map(r => [r, Math.max(0, (req[r] ?? 0) - (res[r] ?? 0))]));

// 受けているクエストを達成するのに足りない資源（価値の高いクエストから順に割り当てた残り）
function needs(game, seat, level) {
    const p = game.players[seat];
    const res = { ...p.res };
    const need = { f: 0, r: 0, w: 0, c: 0, g: 0 };
    rankQuests(game, seat, level).slice(0, 3).forEach(({ q }) => {
        RESOURCES.forEach(r => {
            const req = q.req[r] ?? 0;
            const take = Math.min(res[r], req);
            res[r] -= take;
            need[r] += req - take;
        });
    });
    return need;
}

function rankQuests(game, seat, level) {
    const p = game.players[seat];
    const mandatory = game.hasMandatory(seat);
    return p.quests.map(id => {
        const q = QUEST_BY_ID[id];
        let value = questValue(game, seat, q, level);
        if (mandatory && q.type === 'mandatory') value += 100; // 先に片付けないと、ほかが達成できない
        return { q, value };
    }).sort((a, b) => b.value / Math.max(2, units(b.q.req)) - a.value / Math.max(2, units(a.q.req)));
}

function roundsLeft(game) {
    return Math.max(0, game.rounds - game.round);
}

// 達成したときに得る点の見込み
export function questValue(game, seat, q, level) {
    const p = game.players[seat];
    const left = roundsLeft(game);
    const r = q.reward;
    let value = (r.vp ?? 0) + units(r) * 0.9 + (r.intrigue ?? 0) * 1.5 + (r.quest ?? 0) * 1.5 + (r.building ? 6 : 0);
    if (q.type === 'mandatory') return value + 4;
    p.plots.forEach(id => {
        const plot = QUEST_BY_ID[id].plot;
        if (plot.kind === 'typeVp' && plot.qtype === q.type) value += 2;
    });
    const lord = LORD_BY_ID[p.lord];
    if (lord.types.includes(q.type)) value += 4;
    if (q.plot) value += plotValue(q.plot, left) * (strongOf(game, level)?.plot ?? 1);
    return value;
}

function plotValue(plot, left) {
    switch (plot.kind) {
        case 'typeVp': return left * 0.7;
        case 'extra': return left * (plot.res === 'w' || plot.res === 'c' ? 1.6 : 1.1);
        case 'lieutenant': return (left + 1) * 2.4;
        case 'roundPick': return left * 1.6;
        case 'buildVp': return left * 0.6;
        default: return 0;
    }
}

// これから置ける回数の見込み
function placementsLeft(game, p) {
    let total = game.phase === 'place' || game.phase === 'ambassador' ? p.agentsLeft : 0;
    for (let round = game.round + 1; round <= game.rounds; round++) total += p.agents + (round >= game.bonusRound && game.round < game.bonusRound ? 1 : 0);
    return total;
}

export function evaluate(game, seat, level) {
    const p = game.players[seat];
    if (game.isOver()) return p.vp;
    const lord = LORD_BY_ID[p.lord];
    const left = roundsLeft(game);
    const w = strongOf(game, level) ?? WEIGHTS.normal;
    const capacity = placementsLeft(game, p) * w.capacity;
    let v = p.vp;
    const res = { ...p.res };
    rankQuests(game, seat, level).forEach(({ q, value }, i) => {
        const total = units(q.req);
        let covered = 0;
        RESOURCES.forEach(r => {
            const take = Math.min(res[r], q.req[r] ?? 0);
            res[r] -= take;
            covered += take * UNIT[r];
        });
        const missing = total - covered;
        const frac = total ? covered / total : 1;
        const feasible = missing <= 0 ? 1 : Math.max(0, Math.min(1, 1 - missing / (capacity + 0.01)));
        // 集めた分だけ見込みが増える（直線）
        const [base, exp, keep] = TUNING[level === 'strong' ? 'strong' : 'normal'];
        v += Math.min(value, 60) * (base + (1 - base) * frac ** exp) * feasible * (i < keep ? 1 : 0.35);
    });
    // 割り当てなかった資源（終わりには冒険者1体1点・金貨2で1点になる）
    v += (res.f + res.r) * 0.8 + (res.w + res.c) * 1.2 + res.g * 0.4;
    v += p.intrigue.length * (left > 0 || p.agentsLeft > 0 ? w.intrigue : 0.1);
    const owned = game.buildings.filter(b => b.owner === seat).length;
    v += owned * left * w.building;
    if (lord.buildings) v += owned * 6;
    else v += p.completed.filter(id => lord.types.includes(QUEST_BY_ID[id].type)).length * 4;
    p.plots.forEach(id => { v += plotValue(QUEST_BY_ID[id].plot, left) * (w.plot ?? 1); });
    if (game.ambassador.holder === seat) v += 2;
    if (game.firstPlayer === seat) v += 0.6;
    return v;
}

// ---- つよい：置く場所の上乗せ ----

// ほかの人がその場所で得るものの値打ち（公開されている資源と受けたクエストだけで見積もる。ロードと陰謀カードの中身は見ない）
function publicGain(o, gain) {
    const res = { ...o.res };
    const need = { f: 0, r: 0, w: 0, c: 0, g: 0 };
    o.quests.slice(0, 3).forEach(id => {
        RESOURCES.forEach(r => {
            const req = QUEST_BY_ID[id].req[r] ?? 0;
            const take = Math.min(res[r], req);
            res[r] -= take;
            need[r] += req - take;
        });
    });
    let v = RESOURCES.reduce((sum, r) => sum + (Math.min(gain[r] ?? 0, need[r]) + 0.3 * (gain[r] ?? 0)) * UNIT[r], 0);
    if (gain.pick) v += gain.pick.n * 1.2;
    if (gain.pay) v -= gain.pay * UNIT.g;
    if (gain.quest) v += o.quests.length < 2 ? 4 : 1.5;
    if (gain.intrigue) v += 1.5;
    if (gain.vp) v += gain.vp;
    return v;
}

function spaceBonus(game, seat, space) {
    const w = strongOf(game, 'strong');
    let bonus = space.startsWith('harbor') ? w.harbor ?? 0 : 0;
    if (w.deny) {
        const building = game.buildings.find(b => `b:${b.id}` === space);
        const gain = (building ? BUILDING_BY_ID[building.id] : SPACE_BY_ID[space])?.gain ?? {};
        bonus += w.deny * Math.max(0, ...game.players.filter(o => o.id !== seat).map(o => publicGain(o, gain)));
    }
    return bonus;
}

// ヒント：人の番に、CPU（いちばん強い設定）が選ぶ手を返す。CPU と同じく、その席から見える情報だけで決める
// 状態は変えず、ゲームの乱数も使わないので、記録の再現に影響しない
export function suggest(game, seat) {
    if (!(game.actors()[0] === seat)) return null;
    return chooseCommand(game, seat, 'normal');
}
