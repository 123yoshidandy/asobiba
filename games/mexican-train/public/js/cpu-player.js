/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（ほかの人の手札・山札の中身はのぞかない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - 手早い決め方（moveValue）：できる手（牌と出す列）ごとに、次の点で値打ちをつける
 *   - 出し切れる手は、いちばん先に
 *   - 目の大きい牌は、早く手放す（局の終わりに残ると、点になるため）
 *   - 自分の列に出す（目印も外れる）。出したあとの端の目を、手札がたくさん持っていると、あとで続けやすいので高く
 *   - ダブルは、続けて出せる牌があるときだけ得（なければ、引いて目印が付く）
 *   - 相手が持っていないと分かっている目（パスで分かる）を端に作って、その人を足止めする
 * - easy（やさしい）は、ほとんど値打ちのいちばん低い手（へたな手）を選ぶ（5% だけふつうの決め方）
 * - normal（ふつう）は、手早い決め方に揺れと、ときどきの誤りを混ぜる
 * - strong（つよい）は、先を読む（ヒントにも使う）：手札で、自分の列につなげられる最も長い（目の合計が大きい）並びを
 *   探し、1手ごとに「この牌 ＋ そのあとに続けて出せる目の合計」を比べる。足止め・ダブルの扱いも、ふつうより細かく見る。
 *   そのうえで、見えない牌を配り直して局の終わりまで打ち進め、点がいちばん良くなる手を選ぶ（回数で打ち切る）
 */

import { MEXICAN, CHICKEN, TOES, TILES, MAX_PIP, accessibleTrains, handPoints, engineTile, attach, pipsOf, pointsOf, isDouble } from './game.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { sensible: 0.05, poor: 0.95 }, // 5% はふつう、残りは値打ちのいちばん低い手
    normal: { noise: 2.4, blunder: 0.1 },
    strong: { plan: true },    // 並びを読み、局の終わりまで打ち進めて選ぶ
    random: { random: true }  // でたらめに選ぶ（強さを測る比較用。選べる強さではない）
};

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 保存や部屋の設定に残った古い強さの名前も、今の3段階に読み替える（知らない名前はふつう）
export const normalizeLevel = createNormalizeLevel({ aliases: { hard: 'strong', expert: 'strong', master: 'strong', practice: 'easy', novice: 'easy' } });

// やさしいは、1手ごとに「ふつう」「へたな手」「でたらめ」のどれかを引く
function resolve(profile, random) {
    if (profile.sensible === undefined) return profile;
    const r = random();
    if (r < profile.sensible) return PROFILES.normal;
    return r < profile.sensible + profile.poor ? { kind: 'poor', poor: true } : PROFILES.random;
}

// 今操作が必要な CPU の席
export const cpuActors = (game) => game.actors().filter(seat => game.players[seat].isCPU);

function cpuRandom(seed, moves, seat) {
    let h = (seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ moves, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    const view = createGameView(game, seat, { since: game.logTotal, events: false });
    return decide(view, cpuRandom(game.options.seed, game.commands.length, seat), profile);
}

// seat の CPU に1手打たせる。決めた手が断られたら、いちばん単純な手を試す（必ず前に進める）
export function runCpuStep(game, seat, profile) {
    if (!game.actors().includes(seat)) return false;
    let command = null;
    try {
        command = chooseCpuCommand(game, seat, profile);
    } catch (error) {
        console.error(error);
    }
    if (command && game.applyCommand(seat, command)) return true;
    const [move] = game.legalFor(seat).moves;
    return move ? game.applyCommand(seat, { type: 'play', tile: move.tile, train: move.train }) : false;
}

// ---- 手早い決め方 ----

const toCommand = (move) => ({ type: 'play', tile: move.tile, train: move.train });
const hasPip = (tile, pip) => { const [a, b] = pipsOf(tile); return a === pip || b === pip; };
const countOf = (p) => p.count ?? p.hand.length;
// 点の大きさ（0-0 の50点は、ほかの牌と同じ尺度で扱うために 30 で頭打ち）
const weightOf = (tile) => Math.min(30, pointsOf(tile));

function without(hand, tile) {
    const rest = [...hand];
    rest.splice(rest.indexOf(tile), 1);
    return rest;
}

// 相手 p が、列 train の端（pip）に出せるか（メキシカン・トレイン・自分の列・目印のある列）
const reachable = (train, p) => train.arm || train.id === MEXICAN || train.id === p.id || train.marker;

// 相手を足止めする見込み：端の目 pip を持っていないと分かっている、出せる相手の数（残りが少ない相手ほど大きく）
function stranded(train, pip, players, you) {
    let value = 0;
    for (const p of players) {
        if (p.id === you || countOf(p) === 0 || !reachable(train, p) || !p.missing.includes(pip)) continue;
        value += countOf(p) <= 3 ? 1.8 : 1;
    }
    return value;
}

// move の値打ち（大きいほど打ちたい）。ctx：{ hand, trains, players, you }（ビューと同じ形）
export function moveValue(ctx, move) {
    const { hand, trains, players, you } = ctx;
    const rest = without(hand, move.tile);
    if (rest.length === 0) return 1000;
    const train = trains.find(t => t.id === move.train);
    const end = attach(train.end, move.tile).b;
    const own = move.train === you;
    const follow = rest.filter(tile => hasPip(tile, end)).length;
    let value = weightOf(move.tile) * 0.5;
    if (own) value += 2 + 1.3 * follow + (train.marker ? 2.5 : 0);
    else if (move.train === MEXICAN) value += 0.4 + 0.5 * follow;
    else value += 0.3;
    value += 1.2 * stranded(train, end, players, you);
    if (isDouble(move.tile)) value += follow > 0 ? 3.5 : -3;
    return value;
}

// 値打ちのいちばん高い手。noise：値打ちに足す揺れの幅
function quickMove(ctx, moves, random, noise) {
    let best = moves[0];
    let bestValue = -Infinity;
    for (const move of moves) {
        const value = moveValue(ctx, move) + (noise ? (random() * 2 - 1) * noise : 0);
        if (value > bestValue) {
            best = move;
            bestValue = value;
        }
    }
    return toCommand(best);
}

// ---- 並びを読む ----

// hand の牌を、端の目 start から順につなげたときの、目の合計の最大（並びの途中でやめてもよい）
// ダブルは、続く牌がなければ（手札の最後の1枚でない限り）つなげた分の得を減らす
export function bestChain(hand, start) {
    const tiles = [...hand].sort((x, y) => weightOf(y) - weightOf(x)).slice(0, 22); // 多すぎるときは、重い牌から22枚まで
    const n = tiles.length;
    const pips = tiles.map(pipsOf);
    const points = tiles.map(weightOf);
    const full = (1 << n) - 1;
    const memo = new Map();
    const go = (mask, end) => {
        const key = mask * 16 + end;
        const known = memo.get(key);
        if (known !== undefined) return known;
        let best = 0;
        for (let i = 0; i < n; i++) {
            if (mask & (1 << i)) continue;
            const [x, y] = pips[i];
            if (x !== end && y !== end) continue;
            const next = mask | (1 << i);
            const after = go(next, x === end ? y : x);
            const value = x === y && after === 0 && next !== full ? points[i] - 8 : points[i] + after;
            if (value > best) best = value;
        }
        memo.set(key, best);
        return best;
    };
    return go(0, start);
}

// 自分の列の端の目（move が自分の列なら、出したあとの端）
function ownEndAfter(ctx, move) {
    const own = ctx.trains.find(t => t.id === ctx.you);
    return move.train === ctx.you ? attach(own.end, move.tile).b : own.end;
}

// strong の値打ち：この牌の点 ＋ このあと自分の列に続けて出せる目の合計 ＋ 足止め・目印・ダブルの扱い
function planValue(ctx, move) {
    const { hand, trains, players, you } = ctx;
    const rest = without(hand, move.tile);
    if (rest.length === 0) return 1000;
    const train = trains.find(t => t.id === move.train);
    const end = attach(train.end, move.tile).b;
    const own = move.train === you;
    const follow = rest.filter(tile => hasPip(tile, end)).length;
    let value = weightOf(move.tile) + 0.8 * bestChain(rest, ownEndAfter(ctx, move));
    if (own) value += 1.5 + (train.marker ? 4 : 0);
    else if (move.train !== MEXICAN) value += 0.5;
    value += 2.5 * stranded(train, end, players, you);
    if (isDouble(move.tile)) value += follow > 0 ? 4 : -7;
    // 相手が出し切りそうなときは、重い牌を急いで手放す
    if (players.some(p => p.id !== you && countOf(p) > 0 && countOf(p) <= 2)) value += weightOf(move.tile) * 0.4;
    return value;
}

// チキンフットの strong：点の大きい牌を手放しつつ、自分が続けられる端を作り、相手の持たない目で止める
function chickenValue(ctx, move) {
    const { hand, trains, players, you } = ctx;
    const rest = without(hand, move.tile);
    if (rest.length === 0) return 1000;
    const train = trains.find(t => t.id === move.train);
    const end = attach(train.end, move.tile).b;
    const follow = rest.filter(tile => hasPip(tile, end)).length;
    let value = weightOf(move.tile) + CHICKEN_WEIGHTS.strand * stranded(train, end, players, you);
    if (isDouble(move.tile)) value += CHICKEN_WEIGHTS.foot * Math.min(3, follow) - (follow ? 0 : CHICKEN_WEIGHTS.lone);
    else value += CHICKEN_WEIGHTS.follow * Math.min(3, follow);
    if (players.some(p => p.id !== you && countOf(p) > 0 && countOf(p) <= 2)) value += weightOf(move.tile) * 0.4;
    return value;
}

export const CHICKEN_WEIGHTS = { strand: 4, foot: 3, lone: 6, follow: 2 };

// ---- チキンフットの strong：見えない牌を配り直して、局の終わりまで打ち進めてみる ----

export const CHICKEN_SEARCH = { playouts: 320, minSamples: 6, maxSamples: 80, heuristic: 0.15 };

// 打ち進める間の手：出せる中で、点が大きく、続けられる牌を優先する（軽く）。出せなければ null
function rolloutMove(state, seat) {
    const hand = state.hands[seat];
    const open = accessibleTrains(state.trains, seat, state.openDouble);
    const count = new Array(MAX_PIP + 1).fill(0);
    for (const tile of hand) {
        const [a, b] = pipsOf(tile);
        count[a]++;
        if (b !== a) count[b]++;
    }
    let best = null;
    let bestValue = -Infinity;
    for (const tile of hand) {
        const [a, b] = pipsOf(tile);
        const weight = weightOf(tile);
        for (const train of open) {
            const from = train.end;
            if (from !== a && from !== b) continue;
            const end = from === a ? b : a;
            const follow = count[end] - (a === end || b === end ? 1 : 0);
            const value = weight + (follow ? 3 : a === b ? -6 : 0);
            if (value > bestValue) {
                best = { tile, train: train.id };
                bestValue = value;
            }
        }
    }
    return best;
}

// state の seat が move を打つ（game.js の playChicken と同じ進み方）
function applySim(state, seat, move) {
    const hand = state.hands[seat];
    const train = state.trains.find(t => t.id === move.train);
    const entry = attach(train.end, move.tile);
    hand.splice(hand.indexOf(move.tile), 1);
    const toe = state.openDouble === train.id;
    if (toe) {
        state.toes -= 1;
        state.trains.push({ id: `s${state.next++}`, arm: true, tiles: [move.tile], end: entry.b });
    } else {
        train.tiles = [move.tile];
        train.end = entry.b;
    }
    if (isDouble(move.tile)) {
        state.openDouble = train.id;
        state.toes = TOES;
    } else if (toe && state.toes === 0) {
        state.trains.splice(state.trains.indexOf(train), 1);
        state.openDouble = null;
    }
}

// 局の終わりまで打ち進め、you の得（ほかの人の点の平均 − 自分の点）を返す
function playout(state, you, turn) {
    const n = state.hands.length;
    let passes = 0;
    for (let guard = 0; guard < 600; guard++) {
        const hand = state.hands[turn];
        let move = rolloutMove(state, turn);
        if (!move && state.boneyard.length > 0) {
            hand.push(state.boneyard.pop());
            move = rolloutMove(state, turn);
        }
        if (!move) {
            passes = state.boneyard.length === 0 ? passes + 1 : 0;
            if (passes >= n) break;
        } else {
            passes = 0;
            applySim(state, turn, move);
            if (hand.length === 0) break;
        }
        turn = (turn + 1) % n;
    }
    const points = state.hands.map(handPoints);
    const others = points.reduce((sum, p, i) => (i === you ? sum : sum + p), 0) / (n - 1);
    return others - points[you] + (state.hands[you].length === 0 ? 10 : 0);
}

function shuffleWith(list, random) {
    for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
}

// 見えていない牌を、ほかの人の枚数どおりに配る。パスした人には、そのとき無かった目の牌をなるべく配らない
function dealHidden(view, hidden, random) {
    const pool = shuffleWith([...hidden], random);
    const hands = view.players.map(p => (p.id === view.you ? [...view.hand] : []));
    for (const p of view.players) {
        if (p.id === view.you) continue;
        for (let i = 0; hands[p.id].length < p.count && i < pool.length; i++) {
            if (p.missing.some(pip => hasPip(pool[i], pip))) continue;
            hands[p.id].push(...pool.splice(i--, 1));
        }
        hands[p.id].push(...pool.splice(0, p.count - hands[p.id].length));
    }
    return { hands, boneyard: pool };
}

function searchChicken(view, moves, random) {
    const seen = new Set([...view.hand, ...view.buried, ...view.trains.flatMap(t => t.tiles), engineTile(view.engine)]);
    const hidden = TILES.filter(tile => !seen.has(tile));
    const samples = Math.max(CHICKEN_SEARCH.minSamples, Math.min(CHICKEN_SEARCH.maxSamples, Math.floor(CHICKEN_SEARCH.playouts / moves.length)));
    const ctx = contextOf(view);
    const totals = moves.map(move => CHICKEN_SEARCH.heuristic * samples * chickenValue(ctx, move));
    for (let s = 0; s < samples; s++) {
        const deal = dealHidden(view, hidden, random);
        moves.forEach((move, i) => {
            const state = {
                hands: deal.hands.map(h => [...h]), boneyard: [...deal.boneyard], trains: view.trains.map(t => ({ ...t })),
                openDouble: view.openDouble, toes: view.toes, next: 0
            };
            applySim(state, view.you, move);
            totals[i] += state.hands[view.you].length === 0
                ? playout({ ...state, boneyard: [], trains: [] }, view.you, view.you)
                : playout(state, view.you, (view.you + 1) % view.players.length);
        });
    }
    return toCommand(moves[totals.indexOf(Math.max(...totals))]);
}

// ---- メキシカン・トレインの strong：見えない牌を配り直して、局の終わりまで打ち進めてみる ----

// playouts：打ち進める回数の目安（手の数で分ける）。prior：並びを読んだ値打ちを混ぜる割合。noise：打ち進める間の手の揺れ
// own・follow・lone：打ち進める間の手で、自分の列・続けられる牌・続かないダブルに足し引きする値。out・first：出し切った・その局でいちばん点が少ないときの加点
export const TRAIN_SEARCH = { playouts: 1500, batch: 16, keep: 0.6, maxSamples: 400, prior: 0.5, noise: 3, own: 2, follow: 3, lone: 6, out: 10, first: 20 };

// 打ち進める間は、牌を TILES の番号で扱う（目・点の表を引くだけにする）
const TILE_INDEX = new Map(TILES.map((tile, i) => [tile, i]));
const LOW = Uint8Array.from(TILES, tile => pipsOf(tile)[0]);
const HIGH = Uint8Array.from(TILES, tile => pipsOf(tile)[1]);
const POINTS = Uint8Array.from(TILES, pointsOf);
const WEIGHT = Uint8Array.from(TILES, weightOf);
const PIP_COUNT = new Uint8Array(MAX_PIP + 1);
const toIndexes = (tiles) => tiles.map(tile => TILE_INDEX.get(tile));

function trainMove(state, seat) {
    const hand = state.hands[seat];
    const count = PIP_COUNT.fill(0);
    for (const tile of hand) {
        const a = LOW[tile], b = HIGH[tile];
        count[a]++;
        if (b !== a) count[b]++;
    }
    let best = null;
    let bestValue = -Infinity;
    for (const train of state.trains) {
        if (state.openDouble !== null ? train.id !== state.openDouble : !(train.id === seat || train.id === MEXICAN || train.marker)) continue;
        const from = train.end;
        if (!count[from]) continue;
        const own = train.id === seat ? TRAIN_SEARCH.own : 0;
        for (const tile of hand) {
            const a = LOW[tile], b = HIGH[tile];
            if (a !== from && b !== from) continue;
            const end = from === a ? b : a;
            const follow = count[end] - (a === end || b === end ? 1 : 0);
            const value = WEIGHT[tile] + own + (follow ? TRAIN_SEARCH.follow : a === b ? -TRAIN_SEARCH.lone : 0) + state.random() * TRAIN_SEARCH.noise;
            if (value > bestValue) {
                best = { tile, train };
                bestValue = value;
            }
        }
    }
    return best;
}

// state の seat が tile を train に出す（game.js の play と同じ進み方）
function applyTrain(state, seat, tile, train) {
    const hand = state.hands[seat];
    hand.splice(hand.indexOf(tile), 1);
    const a = LOW[tile], b = HIGH[tile];
    train.end = a === train.end ? b : a;
    if (train.id === seat) train.marker = false;
    state.openDouble = a === b ? train.id : null;
}

// 局の終わりまで打ち進め、you の得（ほかの人の点の平均 − 自分の点 ＋ 加点）を返す
function playoutTrain(state, you, turn) {
    const n = state.hands.length;
    let passes = 0;
    for (let guard = 0; guard < 800; guard++) {
        const hand = state.hands[turn];
        if (!hand.length) break;
        let move = trainMove(state, turn);
        if (!move && state.boneyard.length > 0) {
            hand.push(state.boneyard.pop());
            move = trainMove(state, turn);
        }
        if (!move) {
            state.trains[turn].marker = true;
            passes = state.boneyard.length === 0 ? passes + 1 : 0;
            if (passes >= n * 2) break;
            turn = (turn + 1) % n;
            continue;
        }
        passes = 0;
        applyTrain(state, turn, move.tile, move.train);
        if (LOW[move.tile] !== HIGH[move.tile]) turn = (turn + 1) % n;
    }
    let mine = 0;
    let others = 0;
    let low = Infinity;
    for (let i = 0; i < n; i++) {
        let points = 0;
        for (const tile of state.hands[i]) points += POINTS[tile];
        if (i === you) {
            mine = points;
        } else {
            others += points;
            if (points < low) low = points;
        }
    }
    const bonus = (state.hands[you].length === 0 ? TRAIN_SEARCH.out : 0) + TRAIN_SEARCH.first * (mine < low ? 1 : mine === low ? 0.5 : 0);
    return others / (n - 1) - mine + bonus;
}

function searchTrain(view, moves, random) {
    if (view.hand.length === 1) return toCommand(moves[0]); // 出し切れる
    const seen = new Set([...view.hand, ...view.trains.flatMap(t => t.tiles), engineTile(view.engine)]);
    const hidden = TILES.filter(tile => !seen.has(tile));
    const ctx = contextOf(view);
    // 配り直しを batch 回ずつ進め、そのたびに見込みの低い手を落として、残りの手に回数を寄せる
    let alive = moves.map((move, i) => ({ move, i, tile: TILE_INDEX.get(move.tile), prior: TRAIN_SEARCH.prior * planValue(ctx, move), total: 0 }));
    const score = (c, n) => c.prior + c.total / n;
    let used = 0;
    let dealt = 0;
    while (used < TRAIN_SEARCH.playouts && dealt < TRAIN_SEARCH.maxSamples) {
        for (let s = 0; s < TRAIN_SEARCH.batch; s++) {
            const cards = dealHidden(view, hidden, random);
            const deal = { hands: cards.hands.map(toIndexes), boneyard: toIndexes(cards.boneyard) };
            for (const c of alive) {
                const state = {
                    hands: deal.hands.map(h => h.slice()), boneyard: deal.boneyard.slice(), openDouble: view.openDouble, random,
                    trains: view.trains.map(t => ({ id: t.id, end: t.end, marker: t.marker }))
                };
                applyTrain(state, view.you, c.tile, state.trains.find(t => t.id === c.move.train));
                c.total += playoutTrain(state, view.you, LOW[c.tile] === HIGH[c.tile] ? view.you : (view.you + 1) % view.players.length);
            }
        }
        dealt += TRAIN_SEARCH.batch;
        used += TRAIN_SEARCH.batch * alive.length;
        alive.sort((x, y) => score(y, dealt) - score(x, dealt) || x.i - y.i);
        if (alive.length > 2) alive = alive.slice(0, Math.max(2, Math.ceil(alive.length * TRAIN_SEARCH.keep)));
    }
    return toCommand(alive[0].move);
}

const contextOf = (view) => ({ hand: view.hand, trains: view.trains, players: view.players, you: view.you, variant: view.variant });

// ビューから手を決める（その席から見える情報だけ）。できる手がなければ null
export function decide(view, random, profile = PROFILES.normal) {
    const { moves } = view.legal;
    if (moves.length === 0) return null;
    profile = resolve(profile, random);
    if (profile.random) return toCommand(moves[Math.floor(random() * moves.length)]);
    if (profile.poor) {
        const values = moves.map(move => moveValue(contextOf(view), move));
        return toCommand(moves[values.indexOf(Math.min(...values))]);
    }
    if (profile.plan && view.variant === CHICKEN) return moves.length === 1 ? toCommand(moves[0]) : searchChicken(view, moves, random);
    if (profile.plan) return moves.length === 1 ? toCommand(moves[0]) : searchTrain(view, moves, random);
    if (random() < profile.blunder) return toCommand(moves[Math.floor(random() * moves.length)]);
    return quickMove(contextOf(view), moves, random, profile.noise);
}

// ヒント：人が操作する番に、CPU（つよい）が選ぶ手を返す。その席から見える情報だけで決める
// 状態は変えず、ゲームの乱数も使わないので、記録の再現に影響しない。CPU の強さの設定には左右されない
export function suggestFromView(view) {
    if (!view || view.phase !== 'play' || view.you === null || view.turn !== view.you) return null;
    return decide(view, cpuRandom(view.trains.reduce((n, t) => n + t.tiles.length, 0) * 131 + view.hand.length, view.moves ?? 0, view.you), PROFILES.strong);
}

export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return suggestFromView(createGameView(game, seat, { since: game.logTotal, events: false }));
}

