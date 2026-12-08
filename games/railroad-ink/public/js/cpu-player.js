/**
 * CPU の判断（DOM に依存しない）。見るのは自分のビューだけ（隠れた情報はないゲーム）
 *
 * 盤の良さを点数にし（evaluate）、描ける目と場所・向きのうち、点数が一番上がるものを1つずつ描く
 * - 出口のつながりの点＋出口に1つだけつながったネットワーク（あとで伸ばせる）に少し加点
 * - 一番長い道・線路、中央の9マス
 * - つながっていない端は、ラウンドが進むほど重く減点する（最後には本当に減点になるため）
 * 特別なタイルは、ダイスの目を描き終えたあと、点が十分に上がるときだけ使う。残りのラウンドで使い切れなくなるなら、必ず使う
 *
 * 強さ：やさしい（easy）・ふつう（normal）・つよい（strong）
 * - やさしい：描ける目・場所・向きから無作為に選ぶ。1手ごとに15%だけ、ふつうの手を選ぶ
 * - つよい：ふつうと同じ評価で、ゆらぎを小さくし、特別なタイルを早めに使う。2手先まで読む（lookahead）
 * CPU の判断にはゲームの乱数を使わない（記録の再現がずれるため）。状態から作った別の乱数を使う
 */

import { createRandom } from './random.js';
import { SIZE, DIR, EXITS, ROUNDS, MAX_SPECIALS, SPECIALS, legalPlacements, index } from './tiles.js';
import { buildGraph, networks, longestRoute, NETWORK_POINTS } from './scoring.js';
import { createGameView } from './game-view.js';
import { normalizeLevel } from './game.js';

export { normalizeLevel };

const EASY_SENSIBLE = 0.15; // やさしい：この確率でだけ、ふつうの手を選ぶ

export const LEVELS = {
    // dead：描いたマスに向いた端の減点の重み。live・liveLate：空いたマスに向いた端の重み（ラウンドが進むほど live + liveLate に近づく）
    // noise：候補の点数に足すゆらぎ（同じ目でも、CPU ごとに違う盤になるように）
    normal: { longest: true, choices: 1, noise: 0.8, specialCost: 3, dead: 1.2, live: 0.15, liveLate: 0.85, reach: 3 },
    // lookahead：点数の上位この数の手について、残りの目をもう1つ描いたあとの一番良い点数で比べ直す（2手先まで読む）
    strong: { longest: true, choices: 1, noise: 0.1, specialCost: 1, dead: 1.5, live: 0.3, liveLate: 0.85, reach: 4, lookahead: 6 }
};

// 2手先まで読む：上位 conf.lookahead 個の手について、残りの目のどれかをもう1つ一番良く描いたときの点数をつける
function lookahead(candidates, cells, view, unplaced, level, conf) {
    candidates.sort((a, b) => b.value - a.value);
    const top = candidates.slice(0, conf.lookahead);
    top.forEach(c => {
        const after = cells.slice();
        after[index(c.x, c.y)] = { kind: view.dice[Number(c.source.slice(1))], o: c.o };
        let best = -Infinity;
        for (const i of unplaced) {
            if (`d${i}` === c.source) continue;
            const kind = view.dice[i];
            for (const p of legalPlacements(after, kind)) {
                const next = after.slice();
                next[index(p.x, p.y)] = { kind, o: p.o };
                best = Math.max(best, evaluate(next, view.round, level));
            }
        }
        if (best > -Infinity) c.value = best;
    });
    return top;
}

// 盤の良さ（round：いまのラウンド）
export function evaluate(cells, round, level = 'normal') {
    const conf = LEVELS[level] ?? LEVELS.normal; // easy は LEVELS に持たず、ふつうの評価を使う
    const graph = buildGraph(cells);
    const nets = networks(graph);
    const netExits = new Array(graph.nodes.length).fill(0);
    let value = 0;
    nets.forEach(n => {
        const k = n.exits.length;
        value += NETWORK_POINTS[Math.min(k, 12)] + (k === 1 ? 1.5 : 0);
        n.members.forEach(m => { netExits[m] = k; });
    });
    if (conf.longest) value += longestRoute(graph, 'road', 300) + longestRoute(graph, 'rail', 300);
    let center = 0;
    for (let y = 2; y <= 4; y++) for (let x = 2; x <= 4; x++) if (cells[index(x, y)]) center++;
    value += center;
    // 端：描いてあるマスに向いた端は必ず減点になる。空いたマスに向いた端は、ラウンドが進むほど重く
    const late = round / ROUNDS;
    const live = graph.ends.filter(e => !e.dead);
    value -= (graph.ends.length - live.length) * conf.dead;
    value -= live.length * (conf.live + conf.liveLate * late * late);
    // まだつながっていない出口へ、出口のあるネットワークの端が近い（2マス以内）ほど加点する（出口へ伸ばす）
    if (late < 1) {
        const connected = new Set(nets.flatMap(n => n.exits));
        EXITS.forEach(exit => {
            if (connected.has(exit.id)) return;
            const ix = exit.x - DIR[exit.dir][0];
            const iy = exit.y - DIR[exit.dir][1];
            if (cells[index(ix, iy)]) return;   // 出口の前がふさがっている
            let best = 0;
            live.forEach(e => {
                const tx = e.target % SIZE;
                const ty = Math.floor(e.target / SIZE);
                const d = Math.abs(tx - ix) + Math.abs(ty - iy);
                if (d > 2) return;   // 遠い出口は数えない（足し合わせると、つなぎ切るより端を開けておく方が得に見えるため）
                const w = netExits[e.node] > 0 ? 1 : 0.4;
                best = Math.max(best, w * conf.reach / ((1 + d) * (1 + d)));
            });
            value += best * (1 - late);
        });
    }
    return value;
}

// rand を渡さないときの迷い。見えている局面から作るので、同じ局面なら同じ手を選ぶ
function viewRandom(view) {
    const s = JSON.stringify(view);
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    return createRandom(h >>> 0);
}

// ビューから、次の操作を1つ決める（描き終えていれば null）
export function chooseCommand(view, level = 'normal', random = viewRandom(view)) {
    const me = view.players[view.you];
    if (view.phase === 'end' || !view.actors.includes(view.you)) return null;
    level = normalizeLevel(level);
    const cells = me.cells;
    const unplaced = [0, 1, 2, 3].filter(i => !me.placed.some(p => p.source === `d${i}`));
    if (level === 'easy') {
        if (random() >= EASY_SENSIBLE) return randomCommand(view, unplaced, random);
        level = 'normal';
    }
    const conf = LEVELS[level];
    const candidates = [];
    for (const i of unplaced) {
        const kind = view.dice[i];
        for (const p of legalPlacements(cells, kind)) {
            const next = cells.slice();
            next[index(p.x, p.y)] = { kind, o: p.o };
            candidates.push({ source: `d${i}`, ...p, value: evaluate(next, view.round, level) });
        }
    }
    if (candidates.length > 0) return pick(conf.lookahead ? lookahead(candidates, cells, view, unplaced, level, conf) : candidates, conf, random);

    // ダイスを描き終えた（描けない目は飛ばす）。特別なタイルを使うか
    const usedThisRound = me.placed.some(p => SPECIALS.includes(p.source));
    const left = MAX_SPECIALS - me.specialsUsed.length;
    if (!usedThisRound && left > 0) {
        const base = evaluate(cells, view.round, level);
        const roundsLeft = ROUNDS - view.round + 1;
        const cost = left >= roundsLeft ? -1 : conf.specialCost;   // 使い切れなくなるなら、必ず使う
        const specials = [];
        SPECIALS.filter(s => !me.specialsUsed.includes(s)).forEach(s => {
            for (const p of legalPlacements(cells, s)) {
                const next = cells.slice();
                next[index(p.x, p.y)] = { kind: s, o: p.o };
                specials.push({ source: s, ...p, value: evaluate(next, view.round, level) });
            }
        });
        if (specials.length > 0) {
            const best = pick(specials, conf, random);
            if (best.value - base > cost) return best;
        }
    }
    return { type: 'end' };
}

// やさしい：まだ描いていないダイスのうち、描けるものから、場所と向きを無作為に選ぶ。どれも描けなければ、ラウンドを終える
function randomCommand(view, unplaced, random) {
    const cells = view.players[view.you].cells;
    const options = [];
    for (const i of unplaced) {
        const places = legalPlacements(cells, view.dice[i]);
        if (places.length > 0) options.push({ source: `d${i}`, places });
    }
    if (!options.length) return { type: 'end' };
    const { source, places } = options[Math.floor(random() * options.length)];
    const p = places[Math.floor(random() * places.length)];
    return { type: 'place', source, x: p.x, y: p.y, o: p.o };
}

// ゆらぎを足して点数の高い順に並べ、上位 choices 個からランダムに選ぶ
function pick(candidates, conf, random) {
    const choices = conf.choices;
    candidates.forEach(c => { c.value += random() * conf.noise; });
    candidates.sort((a, b) => b.value - a.value);
    const top = candidates.slice(0, Math.max(1, choices));
    const c = top[Math.floor(random() * top.length)];
    return { type: 'place', source: c.source, x: c.x, y: c.y, o: c.o, value: c.value };
}

// ---- ゲームを進める ----

// 操作を待っている CPU（いなければ undefined）
export function cpuActor(game) {
    return game.actors().find(seat => game.players[seat].isCPU);
}

export function isCpuTurn(game) {
    return cpuActor(game) !== undefined;
}

// 人の席のおすすめの手（ヒント）。CPU（ふつう）と同じ判断を、その席のビューだけで出す。画面に出すだけで、記録には入れない
export function suggest(game, seat) {
    if (!game.actors().includes(seat)) return null;
    const view = createGameView(game, seat, { events: false, since: Infinity, scores: false });
    const random = createRandom((game.options.seed ^ Math.imul(game.commands.length + 1, 0x9E3779B1) ^ seat) >>> 0);
    const command = chooseCommand(view, 'normal', random);
    if (!command) return { type: 'end' };
    const { value, ...clean } = command;
    return clean;
}

// CPU に1手打たせる。決めた手が通らなければ、ラウンドを終える。進めたら true
export function runCpuStep(game, level = game.options.level, seat = cpuActor(game)) {
    if (seat === undefined) return false;
    const view = createGameView(game, seat, { events: false, since: Infinity, scores: false });
    const random = createRandom((game.options.seed ^ Math.imul(game.commands.length + 1, 0x9E3779B1) ^ seat) >>> 0);
    const command = chooseCommand(view, level, random);
    if (command) {
        const { value, ...clean } = command;
        if (game.applyCommand(seat, clean)) return true;
    }
    return game.applyCommand(seat, { type: 'end' });
}
