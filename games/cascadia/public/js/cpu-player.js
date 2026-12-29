/**
 * CPU の判断（DOM に依存しない）
 * chooseCommand はビュー（全員の地・場・自分の自然トークン）だけを見て決める。山と袋の順はのぞかない
 * ゲームの乱数は使わない（使うと記録の再現がずれる）。迷いは、ゲームが持つ cpuSalt と状態から作った別の乱数で決める
 *
 * ふつう：組ごとに、タイルの置き方とトークンの置き方を見積もって、いちばん値の高い手を選ぶ
 * - 動物：得点カードの点の増え＋「その動物をあと1つ置けたら増える点」の LOOKAHEAD 倍（残りの手番が少ないほど薄める）
 *   トークンでふさいだ空きの印の分（ほかの動物の見込み）も差し引く
 * - 地形：各地形のいちばん大きいつながり＋2番目のつながりの SECOND 倍＋いちばん大きいつながりの空いた辺の EDGE 倍
 *   人数がいれば、最大のつながりのボーナスの見込みも足す（ほかの人のつながりと比べる）
 * - キーストーンに置いて得る自然トークンは NATURE_VALUE 点。自然トークンで別々に取るのは、その分を引いても得なときだけ
 * - 3つ同じの流し直しと、自然トークンでの流し直しは使わない
 * つよい：ふつうの見積もりで、先の動物の見込みを軽くし、自然トークンでの別々取りを控える。さらに、
 *   - 場の流し直し（3つ同じ・自然トークン）は、袋の中身の数から引き直した場を何通りも作り、よくなる見込みがあれば使う
 *   - 値の高い手は、置いたあとの地で、次に引くトークンを置きやすいかも足して比べる
 *   - 最後の手番は、自然トークン1つを1点と数える
 * やさしい：ほとんど（EASY_SENSIBLE を除く）、取る組・置く場所・向き・トークンの置き場をでたらめに選ぶ。ときどきだけ、ふつうと同じ手を選ぶ
 */

import { createRandom, hashSeed } from './random.js';
import { createGameView } from './game-view.js';
import { TILES, ANIMALS, HABITATS } from './tiles.js';
import { key, parseKey, neighbors, neighbor, opposite, edgeHabitat } from './hex.js';
import { scoreAnimal, habitatBonus } from './scoring.js';
import { corridors } from './habitat.js';
import { tokenMap } from './score-tools.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };
const EASY_SENSIBLE = 0.15;

// 強さの id を easy / normal / strong にそろえる。旧 id（hard・expert・master…）と入門系は読み替え、知らない値は normal
export const normalizeLevel = createNormalizeLevel();
// 見積もりの重み（chooseCommand が強さに合わせて T を切り替える。同期で動くので、入れ替わらない）
// つよい：先の動物の見込みを軽くし、自然トークンでの別々取りを控える（対戦で比べて決めた。README を参照）
const TUNING = {
    normal: { LOOKAHEAD: 0.5, SECOND: 0.25, EDGE: 0.12, NATURE_VALUE: 1.6, SPLIT_COST: 1.4 },
    strong: { LOOKAHEAD: 0.3, SECOND: 0.25, EDGE: 0.12, NATURE_VALUE: 1.6, SPLIT_COST: 2.0 }
};
let T = TUNING.normal;

// ---- 地の計算（ビューから） ----

export function openSpots(env) {
    const spots = new Map();
    Object.keys(env).forEach(k => {
        const [q, r] = parseKey(k);
        neighbors(q, r).forEach(([x, y]) => {
            const nk = key(x, y);
            if (!env[nk]) spots.set(nk, [x, y]);
        });
    });
    return [...spots.values()];
}

// その向きで、となりのタイルと地形がそろう辺の数
function matchedEdges(env, tile, q, r, rot) {
    let n = 0;
    for (let d = 0; d < 6; d++) {
        const [x, y] = neighbor(q, r, d);
        const there = env[key(x, y)];
        if (!there) continue;
        if (edgeHabitat(TILES[there.tile].habitats, there.rot, opposite(d)) === edgeHabitat(tile.habitats, rot, d)) n++;
    }
    return n;
}

// 地形がいちばん多くそろう向き（同じなら小さい番号）。画面の下書きの最初の向きにも使う
export function bestRotation(env, tile, q, r) {
    if (tile.habitats.length === 1) return 0;
    let best = 0;
    let bestN = -1;
    for (let rot = 0; rot < 6; rot++) {
        const n = matchedEdges(env, tile, q, r, rot);
        if (n > bestN) {
            best = rot;
            bestN = n;
        }
    }
    return best;
}

// 地形の値（いちばん大きいつながり＋2番目＋伸びしろ）
function habitatValue(env, habitat) {
    const groups = corridors(env, habitat).map(g => g.length).sort((a, b) => b - a);
    return (groups[0] ?? 0) + T.SECOND * (groups[1] ?? 0);
}

// 地形ごとの、いちばん大きいつながりの大きさ
const largest = (env, habitat) => corridors(env, habitat).reduce((m, g) => Math.max(m, g.length), 0);

// 動物の値（今の点＋あと1つ置けたときの増えの見込み）
function animalValue(env, tokens, animal, card, look) {
    const now = scoreAnimal(tokens, animal, card);
    if (look <= 0) return now;
    let best = 0;
    for (const k of Object.keys(env)) {
        const spot = env[k];
        if (spot.token || !TILES[spot.tile].wildlife.includes(animal)) continue;
        tokens[k] = animal;
        const gain = scoreAnimal(tokens, animal, card) - now;
        delete tokens[k];
        if (gain > best) best = gain;
    }
    return now + look * best;
}

// ---- 手の候補 ----

// 取れる組（[タイルの枠, トークンの枠, 別々か]）
function pairChoices(view, allowSplit) {
    const out = [];
    for (let t = 0; t < 4; t++) {
        for (let w = 0; w < 4; w++) {
            if (view.display.tiles[t] == null || !view.display.tokens[w]) continue;
            if (t !== w && !allowSplit) continue;
            out.push([t, w]);
        }
    }
    return out;
}

// 手の一覧（ふつう用ではなく、テストと最後の手段に使う）。置ける場所・向き・トークンの置き場をすべて並べる
export function legalPlacements(view, seat = view.you) {
    const env = view.players[seat].env;
    const me = view.players[seat];
    const out = [];
    pairChoices(view, me.nature > 0).forEach(([t, w]) => {
        const tile = TILES[view.display.tiles[t]];
        const animal = view.display.tokens[w];
        openSpots(env).forEach(([q, r]) => {
            const rots = tile.habitats.length === 1 ? [0] : [0, 1, 2, 3, 4, 5];
            rots.forEach(rot => {
                out.push({ type: 'place', tile: t, token: w, q, r, rot, at: null });
                Object.entries(env).forEach(([k, spot]) => {
                    if (!spot.token && TILES[spot.tile].wildlife.includes(animal)) out.push({ type: 'place', tile: t, token: w, q, r, rot, at: parseKey(k) });
                });
                if (tile.wildlife.includes(animal)) out.push({ type: 'place', tile: t, token: w, q, r, rot, at: [q, r] });
            });
        });
    });
    return out;
}

// ---- ふつう ----

// combos：比べる組 { t: タイルの枠, w: トークンの枠, animal, split: 別々に取るか }。結果は組と同じ順（置けない組は null）
function evaluateNormal(view, seat, combos) {
    const me = view.players[seat];
    const env = me.env;
    const cards = view.cards;
    const left = view.turns - me.turns; // この手番を含む残り
    const look = T.LOOKAHEAD * Math.min(1, (left - 1) / 6);
    const tokens = tokenMap(env);
    const base = {};
    ANIMALS.forEach(a => { base[a] = animalValue(env, tokens, a, cards[a], look); });
    const others = view.players.filter((_, i) => i !== seat).map(p => p.env);
    const n = view.players.length;
    // 地形のボーナスの見込み（いちばん大きいつながりが1枚増えたときに、ボーナスがどれだけ変わるか）
    const rivals = Object.fromEntries(HABITATS.map(h => [h, others.map(e => largest(e, h))]));
    const bonusOf = (h, size) => (n === 1 ? 0 : habitatBonus([size, ...rivals[h]], n)[0]);
    const habBase = {};
    HABITATS.forEach(h => { habBase[h] = habitatValue(env, h) + bonusOf(h, largest(env, h)); });

    // 動物の集まり set の値の和（envX・tokensX で）と、今の値の和との差
    const valueOf = (envX, tokensX, set) => [...set].reduce((sum, a) => sum + animalValue(envX, { ...tokensX }, a, cards[a], look), 0);
    const baseOf = (set) => [...set].reduce((sum, a) => sum + base[a], 0);
    // トークンを k に置いたときの増え（置いた動物と、ふさいだ印の動物の見込みが変わる。キーストーンなら自然トークン）
    const tokenGain = (animal, k, envX, extra = []) => {
        const spot = envX[k];
        const set = new Set([animal, ...TILES[spot.tile].wildlife, ...extra]);
        const env3 = { ...envX, [k]: { ...spot, token: animal } };
        const gain = valueOf(env3, { ...tokens, [k]: animal }, set) - baseOf(set);
        return gain + (TILES[spot.tile].keystone ? T.NATURE_VALUE : 0);
    };

    const bestExisting = {};
    ANIMALS.forEach(a => {
        let best = { gain: 0, at: null };
        Object.keys(env).forEach(k => {
            const spot = env[k];
            if (spot.token || !TILES[spot.tile].wildlife.includes(a)) return;
            const g = tokenGain(a, k, env);
            if (g > best.gain) best = { gain: g, at: parseKey(k) };
        });
        bestExisting[a] = best;
    });

    const spots = openSpots(env);
    // タイルの向きと地形の値は、動物に関係ないので、枠と場所ごとに1回だけ数える
    const placed = new Map();
    const placeAt = (t, q, r) => {
        const id = `${t}:${q},${r}`;
        if (placed.has(id)) return placed.get(id);
        const k = key(q, r);
        const tileId = view.display.tiles[t];
        const tile = TILES[tileId];
        const rots = tile.habitats.length === 1 ? [0] : [0, 1, 2, 3, 4, 5];
        let bestRot = null;
        rots.forEach(rot => {
            const env2 = { ...env, [k]: { tile: tileId, rot, token: null } };
            let hab = 0;
            tile.habitats.forEach(h => {
                const size = largest(env2, h);
                hab += habitatValue(env2, h) + bonusOf(h, size) - habBase[h];
                hab += T.EDGE * openEdges(env2, h);
                hab -= T.EDGE * openEdges(env, h);
            });
            if (!bestRot || hab > bestRot.hab) bestRot = { rot, hab, env2 };
        });
        // 新しいタイルに印のある動物の見込み（空きの印が増える）
        const wild = new Set(tile.wildlife);
        bestRot.slotGain = look > 0 ? valueOf(bestRot.env2, tokens, wild) - baseOf(wild) : 0;
        placed.set(id, bestRot);
        return bestRot;
    };
    return combos.map(({ t, w, animal, split }) => {
        const tile = TILES[view.display.tiles[t]];
        const wild = new Set(tile.wildlife);
        let best = null;
        spots.forEach(([q, r]) => {
            const k = key(q, r);
            const bestRot = placeAt(t, q, r);
            const { env2, slotGain } = bestRot;
            let tok = { gain: slotGain + bestExisting[animal].gain, at: bestExisting[animal].at };
            if (wild.has(animal)) {
                const g = tokenGain(animal, k, env2, tile.wildlife);
                if (g > tok.gain) tok = { gain: g, at: [q, r] };
            }
            const value = bestRot.hab + tok.gain - (split ? T.SPLIT_COST : 0);
            if (!best || value > best.value) best = { value, command: { type: 'place', tile: t, token: w, q, r, rot: bestRot.rot, at: tok.at } };
        });
        return best;
    });
}

// 場から取れる組（evaluateNormal に渡す形）
const displayCombos = (view, seat) => pairChoices(view, view.players[seat].nature > 0)
    .map(([t, w]) => ({ t, w, animal: view.display.tokens[w], split: t !== w }));

// ---- つよい ----

// 流し直しと、次の手番の置きやすさを見るときに作る場の数
const SAMPLES = 150;
const FLEX_SAMPLES = 80;
const FLEX = 0.5;      // 次に引くトークンの置きやすさの重み
const FLEX_TOP = 6;    // 置きやすさまで比べる手の数

// 袋の中身の数だけを使って、トークン4つの引き方を何通りも作る（袋の順もゲームの乱数も使わない）
function sampleDraws(view) {
    const bag = ANIMALS.flatMap(a => Array(view.bag[a]).fill(a));
    const rand = createRandom(hashSeed(JSON.stringify([view.bag, view.display, view.turnNumber])));
    const draws = Array.from({ length: SAMPLES }, () => {
        const rest = [...bag];
        return [0, 1, 2, 3].map(() => rest.splice(Math.floor(rand() * rest.length), 1)[0]);
    });
    return { draws, size: bag.length };
}

// 置いたあとの地で、動物ごとに、次にあと1つ置いたときのいちばんの増え
function nextGains(view, seat, command, look) {
    const { tile, token, q, r, rot, at } = command;
    const env = { ...view.players[seat].env };
    env[key(q, r)] = { tile: view.display.tiles[tile], rot, token: null };
    if (at) env[key(...at)] = { ...env[key(...at)], token: view.display.tokens[token] };
    const tokens = tokenMap(env);
    const gains = {};
    ANIMALS.forEach(a => {
        const base = animalValue(env, tokens, a, view.cards[a], look);
        let best = 0;
        for (const [k, spot] of Object.entries(env)) {
            if (spot.token || !TILES[spot.tile].wildlife.includes(a)) continue;
            const gain = animalValue(env, { ...tokens, [k]: a }, a, view.cards[a], look) - base + (TILES[spot.tile].keystone ? T.NATURE_VALUE : 0);
            if (gain > best) best = gain;
        }
        gains[a] = best;
    });
    return gains;
}

function decideStrong(view, seat, rand) {
    const me = view.players[seat];
    const left = view.turns - me.turns;
    T = left === 1 ? { ...TUNING.strong, NATURE_VALUE: 1, SPLIT_COST: 1 } : TUNING.strong;
    // table[タイルの枠][動物]：その組のいちばんよい置き方（別々取りの分はまだ引いていない）
    const slots = [0, 1, 2, 3].filter(t => view.display.tiles[t] != null);
    const combos = slots.flatMap(t => ANIMALS.map(animal => ({ t, w: null, animal, split: false })));
    const found = evaluateNormal(view, seat, combos);
    const table = [];
    combos.forEach(({ t, animal }, i) => { (table[t] ??= {})[animal] = found[i]; });
    // 場のトークンが tokens のときに取れる組の値
    const optionsOf = (tokens, nature) => {
        const out = [];
        for (const t of slots) {
            for (let w = 0; w < 4; w++) {
                const best = tokens[w] && table[t][tokens[w]];
                if (!best || (t !== w && nature < 1)) continue;
                out.push({ value: best.value - (t !== w ? T.SPLIT_COST : 0), command: { ...best.command, tile: t, token: w } });
            }
        }
        return out;
    };
    const valueOf = (tokens, nature) => optionsOf(tokens, nature).reduce((top, c) => Math.max(top, c.value), -Infinity);

    const { draws, size } = sampleDraws(view);
    const current = view.display.tokens;
    // chosen の枠を引き直したときの、場の値の平均
    const expected = (chosen, nature) => draws.reduce((sum, draw) => {
        const tokens = current.map((token, i) => (chosen.includes(i) ? draw[chosen.indexOf(i)] ?? token : token));
        return sum + valueOf(tokens, nature);
    }, 0) / draws.length;
    const now = valueOf(current, me.nature);
    if (view.canReplace3) {
        const triple = ANIMALS.map(a => [0, 1, 2, 3].filter(i => current[i] === a)).find(list => list.length === 3);
        if (triple && expected(triple, me.nature) > now) return { type: 'replace3' };
    }
    if (me.nature > 0 && size >= 4) {
        let best = null;
        for (let mask = 1; mask < 16; mask++) {
            const chosen = [0, 1, 2, 3].filter(i => mask & (1 << i));
            const gain = expected(chosen, me.nature - 1) - now - T.NATURE_VALUE;
            if (!best || gain > best.gain) best = { gain, chosen };
        }
        if (best.gain > 0) return { type: 'wipe', slots: best.chosen };
    }

    let choices = optionsOf(current, me.nature);
    if (!choices.length) return null;
    if (left > 1) {
        const look = T.LOOKAHEAD * Math.min(1, (left - 2) / 6);
        const next = draws.slice(0, FLEX_SAMPLES);
        choices = choices.sort((a, b) => b.value - a.value).slice(0, FLEX_TOP);
        choices.forEach(c => {
            const gains = nextGains(view, seat, c.command, look);
            c.value += FLEX * next.reduce((sum, draw) => sum + Math.max(...draw.map(a => gains[a] ?? 0)), 0) / next.length;
        });
    }
    return pickNear(choices, NEAR.strong, rand);
}

// その地形のいちばん大きいつながりの、地の外に向いた辺の数（伸びしろ）
function openEdges(env, habitat) {
    const groups = corridors(env, habitat);
    if (!groups.length) return 0;
    const big = groups.reduce((a, b) => (b.length > a.length ? b : a));
    let n = 0;
    big.forEach(k => {
        const [q, r] = parseKey(k);
        const spot = env[k];
        for (let d = 0; d < 6; d++) {
            if (edgeHabitat(TILES[spot.tile].habitats, spot.rot, d) !== habitat) continue;
            const [x, y] = neighbor(q, r, d);
            if (!env[key(x, y)]) n++;
        }
    });
    return Math.min(n, 8);
}

// ---- やさしい ----

function chooseEasy(view, seat, rand) {
    if (rand() < EASY_SENSIBLE) return chooseCommand(view, 'normal', rand);
    const me = view.players[seat];
    const env = me.env;
    const spots = openSpots(env);
    const t = Math.floor(rand() * 4);
    const tileId = view.display.tiles[t];
    const animal = view.display.tokens[t];
    const tile = TILES[tileId];
    const [q, r] = spots[Math.floor(rand() * spots.length)];
    const rot = tile.habitats.length === 1 ? 0 : Math.floor(rand() * 6);
    const env2 = { ...env, [key(q, r)]: { tile: tileId, rot, token: null } };
    const targets = Object.keys(env2).filter(k => !env2[k].token && TILES[env2[k].tile].wildlife.includes(animal));
    const at = targets.length ? parseKey(targets[Math.floor(rand() * targets.length)]) : null;
    return { type: 'place', tile: t, token: t, q, r, rot, at };
}

// rand を渡さないときの迷い。見えている局面から作るので、同じ局面なら同じ手を選ぶ
function viewRandom(view) {
    const s = JSON.stringify(view);
    return createRandom(hashSeed(s));
}

// ヒント：自分の番に、CPU（ふつう）が選ぶ置き方。ビュー（自分に見えるもの）だけで決める
// 最善からこの点差以内の手を、迷いで選ぶ。ふつうは広めにして、ときどき次善の手を選ぶ。ヒントは CPU の強さによらず狭いまま
export const NEAR = { hint: 0.05, normal: 1, strong: 0.05 };

export function suggest(view) {
    if (view.phase === 'end' || view.current !== view.you) return null;
    return decide(view, view.you, 'hint', viewRandom(view));
}

export function chooseCommand(view, level = 'normal', rand = viewRandom(view)) {
    const seat = view.you;
    if (view.phase === 'end' || view.current !== seat) return null;
    level = normalizeLevel(level);
    if (level === 'easy') return chooseEasy(view, seat, rand);
    return decide(view, seat, level, rand);
}

function decide(view, seat, level, rand) {
    if (level === 'strong') return decideStrong(view, seat, rand);
    T = TUNING[level] ?? TUNING.normal;
    const choices = evaluateNormal(view, seat, displayCombos(view, seat)).filter(Boolean);
    if (!choices.length) return null;
    return pickNear(choices, NEAR[level] ?? NEAR.normal, rand);
}

// 近い値の手は、迷いで選ぶ
function pickNear(choices, margin, rand) {
    const top = Math.max(...choices.map(c => c.value));
    const near = choices.filter(c => c.value >= top - margin);
    return near[Math.floor(rand() * near.length)].command;
}

// CPU 用の乱数（ゲームの乱数とは別）
export const cpuRandom = (game, seat) => createRandom((game.cpuSalt ^ Math.imul(game.commands.length + 1, 0x9E3779B1) ^ Math.imul(seat + 1, 0x85EBCA6B)) >>> 0);

// ---- 進める ----

export function nextCpuSeat(game) {
    return game.actors().find(seat => game.players[seat].isCPU) ?? null;
}

export function isCpuTurn(game) {
    return !game.isOver() && nextCpuSeat(game) !== null;
}

// 操作を待っている CPU に1手打たせる。思わぬことで断られたら、いちばん単純な手で進める
export function runCpuStep(game, seat = nextCpuSeat(game), level) {
    if (seat === null) return null;
    const view = createGameView(game, seat);
    let command = null;
    try {
        command = chooseCommand(view, normalizeLevel(level ?? game.players[seat].cpuLevel), cpuRandom(game, seat));
    } catch (error) {
        console.error(error);
    }
    if (command && game.applyCommand(seat, command)) return command;
    const [q, r] = openSpots(view.players[seat].env)[0];
    const fallback = { type: 'place', tile: 0, token: 0, q, r, rot: 0, at: null };
    return game.applyCommand(seat, fallback) ? fallback : null;
}
