/**
 * 交互に取る対戦（DOM に触れない。CPU・オンラインの定義も使う）
 *
 * 1つの山から、2人が交互に1組（2枚）ずつ取る。並べ替えはない。取れる組がなくなったら終わりで、取った組が多い方の勝ち（同じ数なら、最後に取った人）
 * 取ったあと、同じ絵柄の残り2枚もすぐ取れるなら、続けてもう1回（どの組を取ってもよい）。交互だけだと、差が1組までにしかならないため
 * game：{ mode: 'duel', seed, layout, first, turn（次に取る席）, tiles, remaining, commands, scores（席ごとの組の数）, over, winner（席） }
 * commands の1つは { seat, type: 'remove', a, b, kind }
 * 上に牌がある牌の絵柄は見えないので、CPU は知らないものとして読む（オンラインではビューにも入れない）
 */

import { generate, geometry, isFree, freeTiles, legalPairs, normalizeLayout, LAYOUTS, KIND_COUNT, COPIES } from './game.js';
import { createRandom, shuffle } from './random.js';

export const HIDDEN = 99; // 見えない牌の絵柄（ある、とだけ分かる）
export const DUEL_LEVELS = ['easy', 'normal', 'strong'];
const PLAYOUT_STEPS = 9000; // つよいの試し打ちの打ち切り（打った手の数）
const SOLVE_FROM = 36; // 残りの牌がこれ以下なら、仮に埋めた盤を読み切る

export function createDuel({ seed, layout, first = 0 }) {
    const id = normalizeLayout(layout);
    const { tiles } = generate(seed, id);
    return {
        mode: 'duel', seed, layout: id, first: first === 1 ? 1 : 0, turn: first === 1 ? 1 : 0, tiles, remaining: tiles.length,
        commands: [], scores: [0, 0], maxShuffles: 0, shuffles: 0, won: false, over: false, winner: null
    };
}

export const turnOf = (game) => game.turn;

export function takeError(game, command) {
    if (game.over) return '対戦は終わっています';
    const { type, a, b } = command ?? {};
    if (type !== 'remove') return '操作がわかりません';
    const valid = Number.isInteger(a) && Number.isInteger(b) && a !== b && a >= 0 && b >= 0 && a < game.tiles.length && b < game.tiles.length;
    if (!valid || !(game.tiles[a] >= 0) || !(game.tiles[b] >= 0)) return 'その牌はありません';
    const geom = geometry(game.layout);
    if (!isFree(geom, game.tiles, a) || !isFree(geom, game.tiles, b)) return '取れない牌があります';
    if (game.tiles[a] !== game.tiles[b]) return '絵柄がちがいます';
    return null;
}

export function applyTake(game, command) {
    const error = takeError(game, command);
    if (error) return { ok: false, error };
    const { a, b } = command;
    const seat = turnOf(game);
    const kind = game.tiles[a];
    game.tiles[a] = -1;
    game.tiles[b] = -1;
    game.remaining -= 2;
    game.scores[seat]++;
    game.commands.push({ seat, type: 'remove', a, b, kind });
    const pairs = legalPairs(game);
    const again = pairs.some(pair => game.tiles[pair.a] === kind);
    if (!pairs.length) {
        game.over = true;
        game.winner = game.scores[0] === game.scores[1] ? seat : game.scores[0] > game.scores[1] ? 0 : 1;
    } else if (!again) game.turn = 1 - seat;
    return { ok: true, again: again && !game.over };
}

export function replayDuel({ seed, layout, first, commands }) {
    const game = createDuel({ seed, layout, first });
    for (const command of Array.isArray(commands) ? commands : []) if (!applyTake(game, command).ok) break;
    return game;
}

// 見えている牌だけの絵柄の並び（上に牌がある牌は HIDDEN）
export function visibleTiles(game) {
    const geom = geometry(game.layout);
    return game.tiles.map((kind, i) => (kind >= 0 && geom.above[i].some(j => game.tiles[j] >= 0) ? HIDDEN : kind));
}

// ---------- CPU ----------

// 見えない牌を、残りの枚数に合わせて仮に埋める（本当の並びは使わない）
function guess(game, random) {
    const tiles = visibleTiles(game);
    const seen = new Array(KIND_COUNT).fill(0);
    for (const command of game.commands) seen[command.kind] += 2;
    for (const kind of tiles) if (kind >= 0 && kind < HIDDEN) seen[kind]++;
    const pool = [];
    const fresh = [];
    seen.forEach((n, kind) => {
        if (n) for (let i = n; i < COPIES; i++) pool.push(kind);
        else fresh.push(kind);
    });
    const unused = LAYOUTS[game.layout].kinds - seen.filter(Boolean).length; // まだ一度も見ていない絵柄の数
    for (const kind of shuffle(fresh, random).slice(0, unused)) for (let i = 0; i < COPIES; i++) pool.push(kind);
    const hidden = shuffle(pool, random);
    return tiles.map(kind => (kind === HIDDEN ? hidden.pop() ?? HIDDEN : kind));
}

// 取れる組（番号の2つ組）。絵柄が分からない牌は、何とも組にならない
function pairsOf(geom, tiles) {
    const byKind = new Map();
    const pairs = [];
    for (const i of freeTiles(geom, tiles)) {
        const kind = tiles[i];
        if (kind >= HIDDEN) continue;
        const seen = byKind.get(kind);
        if (!seen) byKind.set(kind, [i]);
        else {
            for (const j of seen) pairs.push([j, i]);
            seen.push(i);
        }
    }
    return pairs;
}

// 組を1つ取る。続けて取れるなら true（rest は取ったあとの取れる組）
function takeFrom(geom, tiles, [a, b]) {
    const kind = tiles[a];
    tiles[a] = -1;
    tiles[b] = -1;
    const rest = pairsOf(geom, tiles);
    return { rest, again: rest.some(([i]) => tiles[i] === kind) };
}

// 勝ち負けを読み切る（手番の側が勝てば true。打ち切ったら null）
function solve(geom, tiles, lead, budget) {
    for (const pair of pairsOf(geom, tiles)) {
        if (++budget.steps > budget.limit) return null;
        const next = tiles.slice();
        const { rest, again } = takeFrom(geom, next, pair);
        if (!rest.length) { if (lead + 1 >= 0) return true; continue; }
        const value = again ? solve(geom, next, lead + 1, budget) : solve(geom, next, -lead - 1, budget);
        if (value === null) return null;
        if (again ? value : !value) return true;
    }
    return false;
}

// でたらめに最後まで打つ。first の手を打った側が勝てば 1
function playout(geom, start, first, diff, random, budget) {
    const tiles = start.slice();
    let side = 0; // 0 は first を打つ側
    let pair = first;
    let lead = diff;
    for (;;) {
        budget.steps++;
        const { rest, again } = takeFrom(geom, tiles, pair);
        lead += side === 0 ? 1 : -1;
        if (!rest.length) return lead > 0 || (lead === 0 && side === 0) ? 1 : 0;
        if (!again) side = 1 - side;
        pair = rest[Math.floor(random() * rest.length)];
    }
}

/** CPU の手（{ type: 'remove', a, b }。取れる組がなければ null）。見えている牌と、取られた牌だけで決める */
export function chooseTake(game, level = 'normal') {
    const real = legalPairs(game);
    if (game.over || !real.length) return null;
    const random = createRandom((Math.imul(game.commands.length + 1, 0x9E3779B1) ^ game.remaining ^ real[0].a) >>> 0);
    const command = ({ a, b }) => ({ type: 'remove', a, b });
    const pick = (list) => command(list[Math.floor(random() * list.length)]);
    if (real.length === 1) return command(real[0]);
    if (level === 'easy' && random() < 0.8) return pick(real);
    const geom = geometry(game.layout);
    const tiles = visibleTiles(game);
    let scored;
    // つよいは、牌が減ってきたら試し打ちと読み切りで決める（序盤は、ふつうと同じ読み）
    if (level === 'strong' && game.remaining <= 60) {
        const seat = turnOf(game);
        const diff = game.scores[seat] - game.scores[1 - seat];
        const wins = new Array(real.length).fill(0);
        const budget = { steps: 0 };
        let rounds = 0;
        while (rounds < 8 || budget.steps < PLAYOUT_STEPS) {
            const world = guess(game, random);
            real.forEach(({ a, b }, i) => {
                budget.steps++; // すぐ終わる手ばかりでも、打ち切れるように数える
                let won = null;
                if (game.remaining <= SOLVE_FROM) {
                    const next = world.slice();
                    const { rest, again } = takeFrom(geom, next, [a, b]);
                    const limit = { steps: budget.steps, limit: budget.steps + 1500 };
                    if (!rest.length) won = diff + 1 >= 0;
                    else {
                        const value = solve(geom, next, again ? diff + 1 : -diff - 1, limit);
                        if (value !== null) won = again ? value : !value;
                    }
                    budget.steps = limit.steps;
                }
                wins[i] += won === null ? playout(geom, world, [a, b], diff, random, budget) : Number(won);
            });
            rounds++;
        }
        scored = real.map((pair, i) => ({ ...pair, value: wins[i] / rounds }));
    } else {
        // ふつう：取ったあと、相手に残る組と、開く牌が少ない手を選ぶ（続けて取れる手は先に）
        scored = real.map(({ a, b }) => {
            const next = tiles.slice();
            const { rest, again } = takeFrom(geom, next, [a, b]);
            const opened = freeTiles(geom, next).filter(i => next[i] === HIDDEN).length;
            return { a, b, value: again ? 10 : !rest.length ? 20 : -rest.length * 0.4 - opened * 0.25 };
        });
    }
    const best = Math.max(...scored.map(s => s.value));
    return pick(scored.filter(s => s.value >= best - 0.001));
}
