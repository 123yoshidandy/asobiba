/**
 * CPU の手を決める（DOM に依存しない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - つよい：必ず勝てる手を打つ（ふつうのニムは、ニム和を 0 にする手。上限つきは n mod (L+1) の XOR。ミゼアは局面を全部数えて決める）。
 *   奇数で勝ちは、山と自分の取った数の偶奇を全部数える。
 *   ケイレスは、続きの並びごとのグランディ数の XOR を 0 にする手を打つ。
 *   すでに負けの局面では、相手が間違えやすいように、いちばん大きい山から1個だけ取る
 * - ふつう：25% は「でたらめ」（合法手が無作為）。残り 75% は、つよいと同じ。負けの局面では、つよいと同じく1個ずつ取る
 * - やさしい：85% は「でたらめ」。残り 15% だけ、つよいと同じ
 */

import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';
import { legalMoves, winningMoves, stallingMove, kaylesMoves, kaylesStalling } from './nim-math.js';

export const PROFILES = {
    easy: { randomRate: 0.85 },
    normal: { randomRate: 0.25 },
    strong: { randomRate: 0 },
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

// ゲームから、判断に要る情報だけを取り出す
export function stateOf(game, seat = game.turn) {
    return { piles: [...game.piles], misere: game.misere, limit: game.limit, ...(game.wythoff ? { wythoff: true } : {}), ...(game.kayles ? { kayles: true } : {}), ...(game.odd ? { odd: true, parity: game.players[seat].taken % 2 } : {}) };
}

const toCommand = ({ pile, count }) => ({ type: 'take', pile, count });
const movesOf = (state) => (state.kayles ? kaylesMoves(state.piles) : legalMoves(state.piles, state.limit, state.wythoff));

// 最善の手：勝てる手があればその1つ（複数なら無作為）、なければ1個だけ取る
export function bestMove(state, random) {
    const wins = winningMoves(state.piles, state);
    if (wins.length > 0) return wins[Math.floor(random() * wins.length)];
    return state.kayles ? kaylesStalling(state.piles) : stallingMove(state.piles);
}

export function decide(state, random, profile = PROFILES.normal) {
    if (profile.randomRate && random() < profile.randomRate) {
        const moves = movesOf(state);
        return toCommand(moves[Math.floor(random() * moves.length)]);
    }
    return toCommand(bestMove(state, random));
}

export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    return decide(stateOf(game, seat), cpuRandom(game, seat), profile);
}

// ヒント：seat のおすすめの手（CPU の「つよい」が選ぶ手。CPU の強さの設定には関係しない）。seat の番でなければ null
export function suggest(game, seat) {
    if (game.phase === 'end' || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, PROFILES.strong);
}

// seat の CPU に1手打たせる。決めた手が断られたら、必ず前に進む手（合法手の先頭）を打つ
export function runCpuStep(game, seat, profile) {
    if (!game.actors().includes(seat)) return false;
    let command = null;
    try {
        command = chooseCpuCommand(game, seat, profile);
    } catch (error) {
        console.error(error);
    }
    if (command && game.applyCommand(seat, command)) return true;
    const [move] = movesOf(game);
    return move ? game.applyCommand(seat, toCommand(move)) : false;
}
