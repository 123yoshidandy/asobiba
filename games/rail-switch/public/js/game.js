/**
 * 分岐の駅のルール（DOM に触れない）
 * 60 分の 1 秒の固定の刻みで進める。電車の順番は、始めるときに seed から全部決める
 * どの回も、分かれ目を間に合うように切り替えれば、まちがいもぶつかりもなく終われるように並べる
 * 操作（applyCommand）：{ type: 'switch', node } 分かれ目の向きを変える
 */

import { createRandom } from './random.js';
import { STAGES, WIDTH, HEIGHT } from './stages.js';

export { STAGES, WIDTH, HEIGHT };
export const FPS = 60;
export const LEVELS = ['easy', 'normal', 'strong'];
export const LEVEL_LABELS = { easy: 'やさしい', normal: 'ふつう', strong: 'むずかしい' };
// speed：速さの倍率 / lives：まちがえられる回数 / react：同じ分かれ目を逆にするまでの最短の秒 / gap：間隔の倍率
export const RULES = {
    easy: { speed: 0.78, lives: 6, react: 2.4, gap: 1.3 },
    normal: { speed: 1, lives: 4, react: 1.5, gap: 1 },
    strong: { speed: 1.4, lives: 3, react: 0.9, gap: 0.72 }
};
export const SPACING = 56;      // 電車どうしが予定であける長さ
export const CRASH = 24;        // これより近づくと、ぶつかる
export const PREVIEW = 2.5 * FPS;

export const normalizeLevel = (level) => (LEVELS.includes(level) ? level : 'normal');
export const normalizeStage = (stage) => (Number.isInteger(stage) && stage >= 0 && stage < STAGES.length ? stage : 0);

const cache = [];

// 端末とサーバーで同じ結果になるように、掛け算と平方根だけで求める
const distance = (a, b) => Math.sqrt((a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]));

// 面の線路を、辺の長さと分かれ目の一覧にする
export function track(index) {
    if (cache[index]) return cache[index];
    const stage = STAGES[index];
    const edges = stage.edges.map(([from, to, ...via]) => {
        const points = [stage.nodes[from], ...via, stage.nodes[to]];
        const lengths = points.slice(1).map((p, i) => distance(p, points[i]));
        return { from, to, points, lengths, length: lengths.reduce((a, b) => a + b, 0) };
    });
    const out = {};
    edges.forEach((edge, i) => { (out[edge.from] ??= []).push(i); });
    const into = new Set(edges.map(e => e.to));
    const entrances = Object.keys(stage.nodes).filter(n => !into.has(n));
    const switches = Object.keys(out).filter(n => out[n].length > 1);
    // 入口から駅までの行き方。passes は通る点と、そこまでの長さ・進む向き
    const routes = [];
    const walk = (node, at, passes) => {
        if (!out[node]) {
            routes.push({ entrance: passes[0]?.node ?? node, station: node, length: at, passes: [...passes, { node, at, dir: 0 }] });
            return;
        }
        out[node].forEach((e, dir) => walk(edges[e].to, at + edges[e].length, [...passes, { node, at, dir }]));
    };
    entrances.forEach(node => walk(node, 0, []));
    cache[index] = { edges, out, entrances, switches, routes, nodes: stage.nodes, stations: stage.stations };
    return cache[index];
}

// 辺の上の、長さ dist の位置
export function pointOn(edge, dist) {
    let rest = Math.max(0, dist);
    for (let i = 0; i < edge.lengths.length; i++) {
        if (rest <= edge.lengths[i] || i === edge.lengths.length - 1) {
            const t = Math.min(1, rest / (edge.lengths[i] || 1));
            const [a, b] = [edge.points[i], edge.points[i + 1]];
            return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        }
        rest -= edge.lengths[i];
    }
    return edge.points[0];
}

export const speedOf = (state) => STAGES[state.stage].speed * RULES[state.level].speed;

// 2本の予定が、近すぎるか。同じ点を通る時刻の差と、分かれ目で向きを変える余裕を見る
function clashes(a, ta, b, tb, speed, react, switches) {
    return a.passes.some(p => b.passes.some(q => {
        if (p.node !== q.node) return false;
        const diff = Math.abs(ta + p.at / speed - (tb + q.at / speed));
        return diff < SPACING / speed || (switches.includes(p.node) && p.dir !== q.dir && diff < react);
    }));
}

function schedule(stageIndex, level, seed) {
    const stage = STAGES[stageIndex];
    const rule = RULES[level];
    const map = track(stageIndex);
    const speed = stage.speed * rule.speed;
    const rand = createRandom(seed);
    const pick = (list) => list[Math.floor(rand() * list.length)];
    const planned = [];
    let time = 2.5;
    let last = null;
    for (let id = 0; id < stage.count; id++) {
        const entrance = pick(map.entrances);
        const reach = [...new Set(map.routes.filter(r => r.entrance === entrance).map(r => r.station))];
        let dest = pick(reach);
        if (dest === last && reach.length > 1) dest = pick(reach);
        last = dest;
        const options = map.routes.map((r, i) => [r, i]).filter(([r]) => r.entrance === entrance && r.station === dest)
            .sort((a, b) => a[0].length - b[0].length);
        let chosen = null;
        for (let tries = 0; !chosen && tries < 300; tries++) {
            chosen = options.find(([r]) => planned.every(p => !clashes(r, time, map.routes[p.plan], p.time, speed, rule.react, map.switches))) ?? null;
            if (!chosen) time += 0.2;
        }
        planned.push({ id, entrance, dest, plan: (chosen ?? options[0])[1], time });
        time += stage.gap * rule.gap * (0.75 + rand() * 0.5);
    }
    return planned.map(p => ({ id: p.id, entrance: p.entrance, dest: p.dest, plan: p.plan, spawn: Math.round(p.time * FPS) }));
}

export function createGame({ level = 'normal', stage = 0, seed = 1 } = {}) {
    const known = normalizeLevel(level);
    const index = normalizeStage(stage);
    return {
        version: 1, level: known, stage: index, seed: seed >>> 0, phase: 'play', frame: 0,
        lives: RULES[known].lives, score: 0, correct: 0, wrong: 0, crashed: 0,
        switches: Object.fromEntries(track(index).switches.map(n => [n, 0])),
        queue: schedule(index, known, seed >>> 0), trains: [], log: []
    };
}

export function trainPosition(state, train) {
    return pointOn(track(state.stage).edges[train.edge], train.dist);
}

function lose(state) {
    state.lives = Math.max(0, state.lives - 1);
}

export function step(state, emit) {
    if (state.phase !== 'play') return;
    state.frame++;
    const map = track(state.stage);
    const move = speedOf(state) / FPS;
    while (state.queue.length && state.queue[0].spawn <= state.frame) {
        const next = state.queue.shift();
        state.trains.push({ id: next.id, dest: next.dest, plan: next.plan, edge: map.out[next.entrance][0], dist: 0, travel: 0 });
        emit?.({ type: 'spawn', dest: next.dest });
    }
    state.trains = state.trains.filter(train => {
        train.dist += move;
        train.travel += move;
        let edge = map.edges[train.edge];
        while (train.dist >= edge.length) {
            const node = edge.to;
            const out = map.out[node];
            if (!out) {
                const ok = node === train.dest;
                if (ok) { state.correct++; state.score += 100; } else { state.wrong++; lose(state); }
                emit?.({ type: ok ? 'arrive' : 'wrong', node, dest: train.dest });
                return false;
            }
            train.dist -= edge.length;
            train.edge = out[state.switches[node] ?? 0];
            edge = map.edges[train.edge];
        }
        return true;
    });
    const spots = state.trains.map(t => trainPosition(state, t));
    const hit = new Set();
    for (let i = 0; i < spots.length; i++) {
        for (let j = i + 1; j < spots.length; j++) {
            if (hit.has(i) || hit.has(j) || distance(spots[i], spots[j]) >= CRASH) continue;
            hit.add(i).add(j);
            state.crashed++;
            lose(state);
            emit?.({ type: 'crash', at: spots[i] });
        }
    }
    if (hit.size) state.trains = state.trains.filter((_, i) => !hit.has(i));
    if (state.lives <= 0 || (!state.queue.length && !state.trains.length)) {
        state.phase = 'over';
        if (state.lives > 0) state.score += state.lives * 50;
        emit?.({ type: 'over' });
    }
}

export function applyCommand(state, command, emit) {
    if (state.phase !== 'play' || command?.type !== 'switch') return false;
    const { node } = command;
    if (!Object.hasOwn(state.switches, node)) return false;
    state.log.push([state.frame, 'switch', node]);
    state.switches[node] = (state.switches[node] + 1) % track(state.stage).out[node].length;
    emit?.({ type: 'switch', node });
    return true;
}

export const outcomeOf = (state) => ({ score: state.score, won: state.phase === 'over' && state.lives > 0, stars: starsOf(state) });

// 星：まちがいとぶつかりがなければ3つ、1回なら2つ
export function starsOf(state) {
    if (state.lives <= 0) return 0;
    const mistakes = state.wrong + state.crashed;
    return mistakes === 0 ? 3 : mistakes === 1 ? 2 : 1;
}

// 記録（[刻み, 'switch', 点] の並び）を、同じ刻みで入れ直す
export function replay({ level, stage, seed }, log, frames) {
    const state = createGame({ level, stage, seed });
    let at = 0;
    for (;;) {
        while (at < log.length && log[at][0] === state.frame) applyCommand(state, { type: 'switch', node: log[at++][2] });
        if (state.frame >= frames || state.phase !== 'play') return state;
        step(state);
    }
}

// 保存を読み直す。壊れた保存と、終わった回は読まない
export function restore(saved) {
    if (saved?.version !== 1 || saved.phase !== 'play' || !LEVELS.includes(saved.level) || normalizeStage(saved.stage) !== saved.stage) return null;
    if (![saved.seed, saved.frame, saved.lives, saved.score, saved.correct, saved.wrong, saved.crashed].every(Number.isFinite)) return null;
    const map = track(saved.stage);
    if (!Array.isArray(saved.trains) || !Array.isArray(saved.queue) || !Array.isArray(saved.log)) return null;
    if (!saved.trains.every(t => map.edges[t?.edge] && Number.isFinite(t.dist) && map.stations.includes(t.dest))) return null;
    if (!saved.queue.every(t => map.entrances.includes(t?.entrance) && map.stations.includes(t.dest) && Number.isFinite(t.spawn))) return null;
    if (!map.switches.every(n => saved.switches?.[n] === 0 || saved.switches?.[n] === 1)) return null;
    return JSON.parse(JSON.stringify(saved));
}
