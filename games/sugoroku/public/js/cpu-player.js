/**
 * CPU の手を決める（DOM に依存しない）
 * 双六は運のゲームで、CPU が決められるのは、「2つから選ぶ」マスの選び方だけ（サイコロを振るのは、だれがやっても同じ）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - つよい：「ゴールまでにかかる手番の数の期待値」を、盤のすべてのマスについて計算しておき（休みは1手番、もう1回は1手番の得、
 *   戻る・ふりだしの損、先にある効果のマスの当たりやすさをすべて含む）、選んだあとの期待値がいちばん小さい項目を選ぶ
 * - ふつう：進めるマスの数が多い項目を選ぶ（1回休みやもう1回の損得は見ない）
 * - やさしい：1手ごとに 90% は、ふつうの見方でいちばん悪い項目（進めない・休むほう）を選ぶ。残り 10% だけ、ふつうと同じ
 * 札で進む遊び方では、使う札も選ぶ
 * - つよい：（いるマス・残りの札）のすべてについて、ゴールまでの手番の数の最小を計算しておく（相手の手は自分の進みに関係しないので、これが最善）
 * - ふつう：止まる先の価値（さいころの期待値の表）だけを見て選ぶ。残りの札の組み合わせは考えない
 * - やさしい：8割は、でたらめに札を出す
 */

import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';
import { boardOf, goalIndex, landing, outcomeOf, CARD_VALUES } from './boards.js';

export const PROFILES = {
    easy: { worstRate: 0.9, skipSquares: 2.5, againSquares: 2.5 }, // 90% は、ふつうの見方でいちばん悪い項目
    normal: { skipSquares: 2.5, againSquares: 2.5 },
    strong: { expected: true },
    random: { randomRate: 1 } // でたらめに選ぶ（強さを測る比較用）
};

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 旧い強さの名前（hard など）を今の名前に読み替える（保存・画面で読むときに通す）
export const normalizeLevel = createNormalizeLevel({ aliases: { hard: 'strong', expert: 'strong', master: 'strong', practice: 'easy', novice: 'easy' } });

// 今操作が必要な CPU の席
export const cpuActors = (game) => game.actors().filter(seat => game.players[seat].isCPU);

function cpuRandom(game, seat) {
    let h = (game.options.seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ game.commands.length, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

// ---- ゴールまでの手番の数の期待値 ----

const tables = new Map();

// 盤とゴールの決まりごとに、各マスから始まる手番で、ゴールまでにかかる手番の数の期待値 T[マス] を返す（自分だけを見る。値は、休みを含む）
// 1手番の数え方：サイコロで止まったマスのあと、効果が「休み」なら +1、「もう1回」なら -1（同じ手番の中で振れる）、
// 「選ぶ」なら、よいほうの項目を選ぶ。戻る効果のある盤は、値が互いに関わるので、収まるまで繰り返す
export function expectedTurns(boardId, rule) {
    const key = `${boardId}:${rule}`;
    if (tables.has(key)) return tables.get(key);
    const board = boardOf(boardId);
    const goal = goalIndex(board);
    const T = Array(goal).fill(0);
    const rest = (pos, opt) => {
        const o = outcomeOf(board, pos, opt);
        return T[o.to] + o.skip - (o.again ? 1 : 0);
    };
    for (let iteration = 0; iteration < 2000; iteration++) {
        let delta = 0;
        for (let pos = goal - 1; pos >= 0; pos--) {
            let total = 0;
            for (let value = 1; value <= 6; value++) {
                const move = landing(board, pos, value, rule);
                if (move.kind === 'goal') {
                    total += 1;
                    continue;
                }
                const fx = move.kind === 'blocked' ? null : board.cells[move.to].fx;
                let after;
                if (!fx) after = T[move.to];
                else if (fx.type === 'choice') after = Math.min(...fx.options.map(opt => rest(move.to, opt)));
                else after = rest(move.to, fx);
                total += 1 + after;
            }
            const next = total / 6;
            delta = Math.max(delta, Math.abs(next - T[pos]));
            T[pos] = next;
        }
        if (delta < 1e-9) break;
    }
    tables.set(key, T);
    return T;
}

// ---- 札で進む遊び方 ----

const EVERY_CARD = 63;                         // 残りの札はビット（札 v が 1 << (v - 1)）
const maskOf = (hand) => hand.reduce((mask, v) => mask | (1 << (v - 1)), 0);
const CARD_EASY_RANDOM = 0.8;
const CARD_NORMAL_RANDOM = 0.2; // 札には運がないので、ふつうがいつも最善と見た札を出すと、毎回同じ対局になる
const cardTables = new Map();

// pos で札 value を使うときの手番の数。after(マス, 残り) はその先の値。残り next は使ったあとの札
function cardCost(board, rule, pos, value, next, after) {
    const move = landing(board, pos, value, rule);
    if (move.kind === 'goal') return 1;
    const fx = move.kind === 'blocked' ? null : board.cells[move.to].fx;
    if (!fx) return 1 + after(move.to, next);
    const options = fx.type === 'choice' ? fx.options : [fx];
    return 1 + Math.min(...options.map((opt) => {
        const o = outcomeOf(board, move.to, opt);
        return after(o.to, next) + o.skip - (o.again ? 1 : 0);
    }));
}
const nextMask = (mask, value) => (mask & ~(1 << (value - 1))) || EVERY_CARD;

// table[マス][残りの札]：ゴールまでの手番の数の最小。大きい値から始めて、収まるまで小さくしていく
export function cardTurns(boardId, rule) {
    const key = `${boardId}:${rule}`;
    if (cardTables.has(key)) return cardTables.get(key);
    const board = boardOf(boardId);
    const goal = goalIndex(board);
    const table = Array.from({ length: goal }, () => Array(EVERY_CARD + 1).fill(1000));
    const after = (pos, mask) => table[pos][mask];
    for (let iteration = 0; iteration < 500; iteration++) {
        let changed = false;
        for (let pos = goal - 1; pos >= 0; pos--) {
            for (let mask = 1; mask <= EVERY_CARD; mask++) {
                let best = table[pos][mask];
                for (const value of CARD_VALUES) {
                    if (!(mask & (1 << (value - 1)))) continue;
                    // 「もう1回」で手番が増えないまま回り続けないように、札1枚ごとにわずかに足す
                    const cost = cardCost(board, rule, pos, value, nextMask(mask, value), after) + 0.001;
                    if (cost < best - 1e-6) best = cost;
                }
                if (best < table[pos][mask]) {
                    table[pos][mask] = best;
                    changed = true;
                }
            }
        }
        if (!changed) break;
    }
    cardTables.set(key, table);
    return table;
}

function decideCard(state, random, profile) {
    const { hand, pos, board: boardId, rule } = state;
    const any = () => ({ type: 'play', value: hand[Math.floor(random() * hand.length)] });
    if (profile.randomRate && random() < profile.randomRate) return any();
    if (!profile.expected && random() < (profile.worstRate ? CARD_EASY_RANDOM : CARD_NORMAL_RANDOM)) return any();
    const board = boardOf(boardId);
    const table = profile.expected ? cardTurns(boardId, rule) : null;
    const T = profile.expected ? null : expectedTurns(boardId, rule);
    const after = table ? (at, mask) => table[at][mask] : (at) => T[at];
    let best = hand[0];
    let bestValue = Infinity;
    for (const value of hand) {
        const cost = cardCost(board, rule, pos, value, nextMask(maskOf(hand), value), after);
        if (cost < bestValue - 1e-9) {
            bestValue = cost;
            best = value;
        }
    }
    return { type: 'play', value: best };
}

// ---- 判断 ----

// 項目を選んだあとの、残りの手番の数の期待値（小さいほどよい）
export function optionCost(boardId, rule, at, opt) {
    const T = expectedTurns(boardId, rule);
    const o = outcomeOf(boardOf(boardId), at, opt);
    return T[o.to] + o.skip - (o.again ? 1 : 0);
}

// 札で進むとき：選んだあとの、残りの札での手番の数
function cardOptionCost(state, opt) {
    const o = outcomeOf(boardOf(state.board), state.at, opt);
    return cardTurns(state.board, state.rule)[o.to][maskOf(state.hand)] + o.skip - (o.again ? 1 : 0);
}

// ふつう：札を選ぶときと同じ物差し（さいころでの残りの手番の数）で、項目も選ぶ。別の物差しだと、札には運がないので同じ所を回り続ける盤がある
function cardOptionTurns(state, opt) {
    const o = outcomeOf(boardOf(state.board), state.at, opt);
    return expectedTurns(state.board, state.rule)[o.to] + o.skip - (o.again ? 1 : 0);
}

// ふつうが見る「進めるマスの数」：1回休みは skipSquares マス分の損、もう1回は againSquares マス分の得として数える
// （先にある効果のマスや、ゴールの近さは見ない）
function gain(boardId, at, opt, profile) {
    const o = outcomeOf(boardOf(boardId), at, opt);
    return o.to - at - profile.skipSquares * o.skip + (o.again ? profile.againSquares : 0);
}

// ゲームから、その席の判断に要る情報だけを取り出す
export function stateOf(game) {
    return {
        phase: game.phase,
        board: game.options.board,
        rule: game.options.goalRule,
        at: game.pending?.at ?? null,
        options: game.pendingFx()?.options ?? [],
        ...(game.cards ? { hand: [...game.players[game.turn].hand], pos: game.players[game.turn].pos } : {})
    };
}

export function decide(state, random, profile = PROFILES.normal) {
    if (state.phase === 'roll') return state.hand ? decideCard(state, random, profile) : { type: 'roll' };
    const { options } = state;
    if (profile.randomRate && random() < profile.randomRate) return { type: 'choose', index: Math.floor(random() * options.length) };
    const sign = profile.worstRate && random() < profile.worstRate ? -1 : 1;
    let best = 0;
    let bestValue = Infinity;
    options.forEach((opt, index) => {
        // 小さいほどよい値にそろえる（ふつうは、進めるマスの数が多いほど小さく。同じなら先の項目）
        const value = profile.expected ? (state.hand ? cardOptionCost(state, opt) : optionCost(state.board, state.rule, state.at, opt)) : state.hand ? cardOptionTurns(state, opt) : -gain(state.board, state.at, opt, profile);
        if (sign * value < bestValue - 1e-9) {
            bestValue = sign * value;
            best = index;
        }
    });
    return { type: 'choose', index: best };
}

export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    return decide(stateOf(game), cpuRandom(game, seat), profile);
}

// ヒント：seat のおすすめの手（CPU の「つよい」が選ぶ手。CPU の強さの設定には関係しない）。seat の番でなければ null
export function suggest(game, seat) {
    if (game.phase === 'end' || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, PROFILES.strong);
}

// seat の CPU に1手打たせる。決めた手が断られたら、必ず前に進む手を打つ
export function runCpuStep(game, seat, profile) {
    if (!game.actors().includes(seat)) return false;
    let command = null;
    try {
        command = chooseCpuCommand(game, seat, profile);
    } catch (error) {
        console.error(error);
    }
    if (command && game.applyCommand(seat, command)) return true;
    if (game.phase === 'roll') return game.applyCommand(seat, game.cards ? { type: 'play', value: game.players[seat].hand[0] } : { type: 'roll' });
    return game.applyCommand(seat, { type: 'choose', index: 0 });
}
