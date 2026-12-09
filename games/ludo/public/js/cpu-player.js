/**
 * CPU の手を決める（DOM に依存しない）
 * - ゲームの乱数は使わない。揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - サイコロは振るだけ（roll）。選ぶのは、どの駒を動かすかだけ
 * - やさしい：90% は動かせる駒からでたらめに選び、残りの10% だけふつうと同じ選び方をする
 * - ふつう：取れる手 ＞ ゴールに入る手 ＞ 駒を出す手 ＞ ゴールに近い駒を進める手、の順に選ぶ。15% は適当に選ぶ
 * - つよい：動かしたあとの盤を見て、「取れる駒の価値」と、「自分の駒が次の1回で取られる危険（確率×駒の価値）」の合計を見積もり、
 *          いちばんよい手を選ぶ（安全なマスやゴール前の道に逃げる・追われている駒を逃がす、がここから出てくる）
 * - ヒントは強さによらず、つよいと同じ読み（揺れなし）で選ぶ
 */

import {
    RING, START_STEP, YARD, GOAL, HOME_START, PIECES, onRing, ringOf, isSafeRing, legalMoves, afterMove
} from './rules.js';
import { createRandom } from './random.js';

export const PROFILES = {
    easy: { randomRate: 0.9, strategy: 'simple' },
    normal: { randomRate: 0.15, strategy: 'simple' },
    strong: { randomRate: 0, strategy: 'risk' },
    random: { randomRate: 1, strategy: 'simple' } // でたらめ（強さを測る比較用）
};

// 画面で選ぶ強さ
export const CPU_LEVELS = ['easy', 'normal', 'strong'];

// 旧い強さの id を今の id に読み替える（保存した設定や部屋の設定を読むときに通す）
const LEVEL_ALIASES = { hard: 'strong', expert: 'strong', master: 'strong', practice: 'easy', novice: 'easy', '見習い': 'easy' };
export function normalizeLevel(id) {
    if (CPU_LEVELS.includes(id)) return id;
    return Object.hasOwn(LEVEL_ALIASES, id) ? LEVEL_ALIASES[id] : 'normal';
}

// 今、操作できる CPU の席（なければ null）
export function cpuSeat(game) {
    if (game.isOver()) return null;
    return game.actors().find(seat => game.players[seat].isCPU) ?? null;
}

export const isCpuTurn = (game) => cpuSeat(game) !== null;

function cpuRandom(game, seat) {
    let h = (game.options.seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ game.commands.length, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

const pick = (list, random) => list[Math.floor(random() * list.length)];

// 駒を1つ失うときの損（進んだ分と、もう一度 6 を待つ分）
const loss = (p) => p + 8;

// ふつう：順位をつける点
function simpleScore(move) {
    let score = move.to; // ゴールに近い駒ほどよい
    if (move.captures.length) score += 1000 + move.captures.length * 10;
    if (move.to === GOAL) score += 500;
    else if (move.from === YARD) score += 300;
    return score;
}

// state の盤で、seat の駒が、次の相手の1回の目で取られる危険（確率×損）の合計
export function dangerOf(state, seat) {
    let total = 0;
    state.pieces[seat].forEach(p => {
        if (!onRing(p)) return;
        const ring = ringOf(state.colors[seat], p);
        if (isSafeRing(ring)) return;
        // この駒に、1〜6 のどの目なら届くか（目ごとに 1/6。届く相手の駒が複数でも、同じ目は1回と数える）
        const dice = new Set();
        for (let s = 0; s < state.n; s++) {
            if (s === seat) continue;
            for (const q of state.pieces[s]) {
                if (!onRing(q)) continue;
                const d = (ring - ringOf(state.colors[s], q) + RING) % RING;
                if (d >= 1 && d <= 6 && q + d <= 50) dice.add(d);
            }
        }
        total += (dice.size / 6) * loss(p);
    });
    return total;
}

// つよい：動かしたあとの盤を点数にする
function riskScore(state, seat, move) {
    const after = afterMove(state, seat, move.piece, move.to);
    let score = 0;
    for (const c of move.captures) score += loss(state.pieces[c.seat][c.piece]) * 1.2;
    if (move.to === GOAL) score += 14;
    else if (move.from === YARD) score += 9;
    if (move.to >= HOME_START && move.from < HOME_START) score += 4;       // ゴール前の道に入れば、取られない
    score += (move.to - Math.max(0, move.from)) * 0.35;                    // 進んだ分
    // 相手の駒が、自分の出口の前に居座っているのを嫌う分は見ない（シンプルに保つ）
    score -= dangerOf(after, seat);
    // 動かさなかった駒の危険は、動かしたあとの盤に含まれる（追われている駒を逃がす手が、自然に高くなる）
    return score;
}

export function chooseMove(game, seat, profile, random = null) {
    const state = game.state;
    const moves = legalMoves(state, seat, state.dice, game.options);
    if (!moves.length) return null;
    // 同じ位置の駒は、どれを動かしても同じ
    const seen = new Set();
    const distinct = moves.filter(m => (seen.has(m.from) ? false : seen.add(m.from)));
    if (random && random() < profile.randomRate) return pick(distinct, random).piece;
    const score = profile.strategy === 'risk' ? (m => riskScore(state, seat, m)) : simpleScore;
    let best = null;
    let bestScore = -Infinity;
    for (const m of distinct) {
        const v = score(m);
        if (v > bestScore) { bestScore = v; best = m; }
    }
    return best.piece;
}

// 今の手番の席 seat の操作を決める（ゲームの状態は変えない）
export function chooseCpuCommand(game, seat, profile) {
    if (game.isOver() || game.state.current !== seat) return null;
    if (game.state.phase === 'roll') return { type: 'roll' };
    const piece = chooseMove(game, seat, profile, cpuRandom(game, seat));
    return piece === null ? null : { type: 'move', piece };
}

// ヒント：seat が操作できるなら、おすすめの操作（強さによらない・揺れなし）
export function suggest(game, seat) {
    if (game.isOver() || game.state.current !== seat) return null;
    if (game.state.phase === 'roll') return { type: 'roll' };
    const piece = chooseMove(game, seat, PROFILES.strong, null);
    return piece === null ? null : { type: 'move', piece };
}

// CPU の席が1手打つ。打てたら true
export function runCpuStep(game, profile, seat = cpuSeat(game)) {
    if (seat === null) return false;
    const command = chooseCpuCommand(game, seat, profile ?? PROFILES.normal);
    return command ? game.applyCommand(seat, command) : false;
}

export { START_STEP, PIECES };
