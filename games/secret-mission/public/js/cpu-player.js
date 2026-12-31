/**
 * CPU とヒント。その席のビューだけから決める
 * 味方の CPU は、公になった投票と任務の結果だけから疑う（役目は見ない）。裏切り者の CPU は、仲間を知っている
 */

import { CPU_LEVEL_LABELS, createNormalizeLevel } from './cpu-levels.js';
import { createRandom, hashSeed } from './random.js';
import { createGameView } from './game-view.js';
import { SPIES, MAX_REJECTS, needsTarget } from './game.js';

export const LEVELS = CPU_LEVEL_LABELS;
export const normalizeLevel = createNormalizeLevel();

export const cpuActors = (game) => game.actors().filter(seat => game.players[seat].isCPU);

const combos = (items, size) => (size === 0 ? [[]]
    : items.flatMap((item, i) => combos(items.slice(i + 1), size - 1).map(rest => [item, ...rest])));
// 席の集まりは、ビットの和で表す
const maskOf = (seats) => seats.reduce((mask, s) => mask | (1 << s), 0);
const bits = (mask) => { let n = 0; for (let m = mask; m; m &= m - 1) n++; return n; };

/**
 * 強さごとの打ち方
 * noise：考えずに決める割合。power：任務の結果を重く見る度合い。votes：投票の寄り方を読む度合い
 * hide：裏切り者が、2人組の早い任務で成功を出す割合。slip：仲間どうしの打ち合わせをせず、失敗を重ねる割合
 * match：あと1回で決まるときの投票を読む重さ（裏切り者も本音で投票するので、手がかりになる）
 * blend：裏切り者が味方になりすます割合（席と対局のシードから決め、1局の間は変えない）。
 *        なりすますときは、あと1回で決まるときを除いて味方と同じ考え方で投票し、最初の任務は成功を出す
 */
export const STYLES = {
    easy: { noise: 0.5, power: 0.5, votes: 0, hide: 0.5, slip: 0.5 },
    normal: { noise: 0.1, power: 1, votes: 0.3, hide: 0.2, slip: 0.3 },
    strong: { noise: 0, power: 1, votes: 0.6, match: 3, hide: 0.2, slip: 0, blend: 0.4 }
};

// 裏切り者が k 人いる組で、失敗が fails 枚出る見込み（たいてい、要る分だけを出す）
const failChance = (k, fails) => (k === 0 ? (fails ? 0 : 1) : fails > k ? 0 : fails === 0 ? 0.25 ** Math.min(k, 2) : fails === 1 ? 0.75 : 0.25);

// mission 回目の任務の前に、味方か裏切り者のどちらかが、あと1回の任務で勝つ状況だったか
function matchPoint(view, mission = view.results.length) {
    const before = view.results.slice(0, mission);
    const good = before.filter(r => r.success).length;
    return good === 2 || before.length - good === 2;
}

/**
 * 裏切り者の組み合わせごとの確からしさ（公になった失敗の枚数と投票だけから）。me は組に入れない（自分は味方）
 */
export function beliefs(view, me, style = STYLES.strong) {
    const n = view.players.length;
    const others = view.players.map(p => p.id).filter(s => s !== me);
    const results = view.results.map(r => ({ mask: maskOf(r.team), fails: r.fails }));
    const proposals = view.proposals.map(p => ({ ...p, mask: maskOf(p.team) }));
    return combos(others, SPIES[n]).map(spies => {
        const mask = maskOf(spies);
        let weight = 1;
        for (const r of results) weight *= failChance(bits(mask & r.mask), r.fails) ** style.power;
        if (weight && style.votes) {
            let lean = 1;
            for (const p of proposals) {
                const times = style.match && matchPoint(view, p.mission) ? style.match : 1;
                const hasSpy = (mask & p.mask) !== 0;
                for (const s of spies) lean *= (p.votes[s] === hasSpy ? 1.15 : 0.87) ** times;
                // 裏切り者のリーダーは、仲間のいる班を出しやすい
                if (mask & (1 << p.leader)) lean *= hasSpy ? 1.2 : 0.8;
            }
            weight *= lean ** style.votes;
        }
        return { mask, weight };
    });
}

// 席ごとの疑わしさ（裏切り者である見込み。0〜1）
function suspicion(view, list) {
    const total = list.reduce((sum, b) => sum + b.weight, 0) || 1;
    return view.players.map(p => list.reduce((sum, b) => sum + (b.mask & (1 << p.id) ? b.weight : 0), 0) / total);
}

// その班に裏切り者がいない見込み
function cleanChance(list, mask) {
    let total = 0;
    let clean = 0;
    for (const b of list) {
        total += b.weight;
        if (!(b.mask & mask)) clean += b.weight;
    }
    return total ? clean / total : 0;
}

const shuffled = (items, random) => items.map(v => ({ v, k: random() })).sort((a, b) => a.k - b.k).map(x => x.v);
const allSeats = (view) => view.players.map(p => p.id);

// 自分を入れて、裏切り者がいない見込みがいちばん高い班
function cleanestTeam(view, list, size, random) {
    const me = view.you;
    let best = null;
    for (const rest of combos(allSeats(view).filter(s => s !== me), size - 1)) {
        const team = [me, ...rest];
        const chance = cleanChance(list, maskOf(team));
        const value = chance + random() * 1e-6;
        if (!best || value > best.value) best = { team, chance, value };
    }
    return best;
}

function chooseTeam(view, level, random) {
    const me = view.you;
    const style = STYLES[level];
    const size = view.sizes[view.mission];
    const others = allSeats(view).filter(s => s !== me);
    const anyTeam = () => [me, ...shuffled(others, random).slice(0, size - 1)];
    // 裏切り者は、要る人数だけ仲間を入れ、残りは公の目で疑われにくい味方を選ぶ
    if (view.spy) {
        if (level === 'easy') return anyTeam();
        const need = view.needs[view.mission];
        const mates = others.filter(s => view.spies.includes(s));
        const picked = [me, ...shuffled(mates, random).slice(0, need - 1)];
        const score = suspicion(view, beliefs(view, me, style));
        const loyal = shuffled(others.filter(s => !view.spies.includes(s)), random).sort((a, b) => score[a] - score[b]);
        return [...picked, ...loyal.slice(0, size - picked.length)];
    }
    if (random() < style.noise) return anyTeam();
    return cleanestTeam(view, beliefs(view, me, style), size, random).team;
}

// 味方としての投票：公の情報だけから見て、この班が、選べるいちばんきれいな班にどれだけ近いか
function loyalVote(view, style, random) {
    const list = beliefs(view, view.you, style);
    const best = cleanestTeam(view, list, view.team.length, random);
    return cleanChance(list, maskOf(view.team)) >= best.chance * (0.85 - 0.12 * view.rejects);
}

function chooseVote(view, level, random) {
    const me = view.you;
    const style = STYLES[level];
    const last = view.rejects >= MAX_REJECTS - 1;
    if (view.spy) {
        if (last) return level === 'easy' && random() < 0.5;
        const enough = view.team.filter(s => view.spies.includes(s)).length >= view.needs[view.mission];
        // 味方のふりをして、ときどき逆に入れる
        if (level === 'easy') return random() < (enough ? 0.7 : 0.4);
        if (view.blend && !matchPoint(view)) return loyalVote(view, style, random);
        if (view.mission === 0) return random() < 0.7;
        return enough ? random() < 0.9 : random() < 0.2;
    }
    // 次に否決すると負けるので、賛成する
    if (last) return true;
    if (random() < style.noise) return random() < 0.6;
    return loyalVote(view, style, random);
}

function chooseMission(view, level, random) {
    if (!view.spy) return true;
    const style = STYLES[level];
    const need = view.needs[view.mission];
    const mates = view.team.filter(s => view.spies.includes(s));
    const good = view.results.filter(r => r.success).length;
    const bad = view.results.length - good;
    // これで決まるときは、失敗を出す
    if ((bad === 2 || good === 2) && mates.length >= need) return false;
    if (view.blend && view.mission === 0) return true;
    // 2人組の早い任務は、ばれやすいので、味方のふりをすることがある
    if (view.team.length === 2 && view.mission < 2 && random() < style.hide) return true;
    if (random() < style.slip) return level === 'easy' && random() < 0.5;
    // 足りないのに出すと怪しまれるだけ。仲間が多いときは、要る枚数だけが出す
    if (mates.length < need) return true;
    return mates.indexOf(view.you) >= need;
}

function chooseSay(view, level, random) {
    const me = view.you;
    if (view.spoke.includes(me) || random() > 0.25) return null;
    const others = allSeats(view).filter(s => s !== me);
    let kind = view.team.includes(me) ? 'yes' : 'me';
    let target;
    if (view.results.some(r => r.fails)) {
        kind = random() < 0.6 ? 'doubt' : 'no';
    }
    if (needsTarget(kind)) {
        const score = suspicion(view, beliefs(view, me, STYLES[level]));
        const pool = view.spy ? others.filter(s => !view.spies.includes(s)) : others;
        target = pool.reduce((a, b) => (score[b] > score[a] ? b : a), pool[0]);
    }
    return target === undefined ? { type: 'say', kind } : { type: 'say', kind, target };
}

export function decide(view, level, random) {
    if (view.phase === 'team') return { type: 'team', members: chooseTeam(view, level, random) };
    if (view.phase === 'mission') return { type: 'mission', success: chooseMission(view, level, random) };
    return { type: 'vote', approve: chooseVote(view, level, random) };
}

const cpuRandom = (game, seat) => createRandom(hashSeed(`${game.options.seed}:${seat}:${game.commands.length}`));

export function chooseCpuCommand(game, seat, level) {
    const style = normalizeLevel(level);
    const view = createGameView(game, seat);
    // 味方になりすますかは、手ごとに変わらないように決める（裏切り者の手にだけ効く）
    view.blend = hashSeed(`blend:${game.options.seed}:${seat}`) % 1000 < (STYLES[style].blend ?? 0) * 1000;
    return decide(view, style, cpuRandom(game, seat));
}

export function runCpuStep(game, seat, level) {
    // 投票の前に、ときどき一言話す
    if (game.phase === 'vote') {
        const view = createGameView(game, seat);
        const say = chooseSay(view, normalizeLevel(level), createRandom(hashSeed(`say:${game.options.seed}:${seat}:${game.proposals.length}`)));
        if (say && game.applyCommand(seat, say)) return true;
    }
    if (game.applyCommand(seat, chooseCpuCommand(game, seat, level))) return true;
    const fallback = [{ type: 'vote', approve: true }, { type: 'mission', success: true },
        { type: 'team', members: Array.from({ length: game.phase === 'team' ? game.size : 0 }, (_, i) => i) }];
    return fallback.some(command => game.applyCommand(seat, command));
}

export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, 'strong');
}
