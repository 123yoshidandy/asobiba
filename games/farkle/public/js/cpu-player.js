/**
 * CPU の手を決める（DOM に依存しない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - つよい：止める点を期待値で決める
 *   - 「n 個を振る直前で、そのターンの点が p のとき、最善に続けたら、最後に得点にできる点の期待値」V(n, p) を、
 *     出目の組（順番を問わない）ごとの確率と、取り方の選択肢から、後ろから順に計算する（p は50点刻み）
 *   - 目を取ったあと、「止める（p）」と「続ける（V）」のうち大きいほうを選ぶ。取り方も、この値が一番大きいものを選ぶ
 *   - 最後の一巡（ほかの人が目標に届いたあと）は、期待値より「相手の最高点を超えるか」を優先する：超えるなら止め、超えないなら止めずに続ける
 *   - 止めると目標に届くなら止める
 *   - ここまでは、ヒントと、つよいの序盤の打ち方。つよいの終盤は win-player.js（全員の点を見て、勝つ見込みで選ぶ）
 * - ふつう：得点になる目を全部取り、残りのサイコロの数に応じた点（たとえば残り3個以下で400点、残り4個で600点）を超えたら止める
 * - やさしい：1手ごとに 85% は「でたらめ」（取る目も、止めるかどうかも無作為）。残り 15% だけ、ふつうと同じ
 */

import { takeOptions } from './game.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';
import { chooseWin, isEndgame } from './win-player.js';

export const PROFILES = {
    easy: { randomRate: 0.85, bankRate: 0.4 },
    normal: {},
    strong: { expected: true, win: true }, // win：終盤は、全員の点を見て、勝つ見込みが高い手を選ぶ（win-player.js）
    random: { randomRate: 1, bankRate: 0.4 } // でたらめに選ぶ（強さを測る比較用）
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

// ゲームから、その席の判断に要る情報だけを取り出す
export function stateOf(game, seat) {
    const others = game.players.filter(p => p.id !== seat).map(p => p.score);
    return {
        phase: game.phase,
        dice: [...game.dice],
        turnPoints: game.turnPoints,
        score: game.players[seat].score,
        best: Math.max(...others),                 // ほかの人の最高点
        last: game.finalSeat !== null && game.finalSeat !== seat, // 最後の一巡（ほかの人が目標に届いた）
        target: game.options.target,
        seat,
        scores: game.players.map(p => p.score),
        final: game.finalSeat                      // 目標に届いた人の席（いなければ null）
    };
}

export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    return decide(stateOf(game, seat), cpuRandom(game, seat), profile);
}

// ヒント：seat のおすすめの手（点の期待値で選ぶ、つよいの序盤と同じ打ち方。CPU の強さの設定には関係しない）。seat の番でなければ null
export function suggest(game, seat) {
    if (game.phase === 'end' || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, HINT_PROFILE);
}

const HINT_PROFILE = { expected: true };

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
    if (game.phase === 'roll') return game.applyCommand(seat, { type: 'roll' });
    if (game.phase === 'farkle') return game.applyCommand(seat, { type: 'next' });
    const first = takeOptions(game.dice)[0];
    return game.applyCommand(seat, { type: 'take', keep: indicesOf(first.mask, game.dice.length), bank: true });
}

const indicesOf = (mask, size) => Array.from({ length: size }, (_, i) => i).filter(i => mask & (1 << i));

// ---- 期待値の表 ----

const STEP = 50;
const CAP = 12000; // これ以上の点は、止めることにする（表の大きさを抑える）

// n 個を振ったときの、出目の組ごとの確率と、取り方の選択肢（取る個数 → 一番高い点）
const outcomeTables = [];
function outcomesOf(n) {
    if (outcomeTables[n]) return outcomeTables[n];
    const groups = new Map();
    const dice = Array(n).fill(1);
    const total = 6 ** n;
    for (let code = 0; code < total; code++) {
        let c = code;
        for (let i = 0; i < n; i++) {
            dice[i] = 1 + (c % 6);
            c = Math.floor(c / 6);
        }
        const key = [...dice].sort().join('');
        const group = groups.get(key);
        if (group) group.count++;
        else groups.set(key, { dice: [...dice], count: 1 });
    }
    outcomeTables[n] = [...groups.values()].map(({ dice: d, count }) => {
        const best = new Map(); // 取る個数 → 一番高い点
        takeOptions(d).forEach(({ points, count: k }) => {
            if (points > (best.get(k) ?? 0)) best.set(k, points);
        });
        return { prob: count / total, options: [...best.entries()] };
    });
    return outcomeTables[n];
}

const memo = new Map();

// n 個を振る直前で、そのターンの点が p のとき、最善に続けたときに最後に得点にできる点の期待値
export function expectedValue(n, p) {
    if (p >= CAP) return p;
    const key = n * 1000 + p / STEP;
    const hit = memo.get(key);
    if (hit !== undefined) return hit;
    let value = 0;
    for (const { prob, options } of outcomesOf(n)) {
        let best = 0; // 得点になる目がなければ、ファークルで 0
        for (const [k, points] of options) {
            const next = p + points;
            const left = k === n ? 6 : n - k;
            best = Math.max(best, next, expectedValue(left, next));
        }
        value += prob * best;
    }
    memo.set(key, value);
    return value;
}

// そのターンの点が p、残りが n 個で、期待値で考えて止めるか
const bankByExpectation = (n, p) => p >= expectedValue(n, p);

// ---- 判断 ----

// 取り方を1つ選んだあとの「止める」と「続ける」の値
function evaluate(state, option) {
    const n = state.dice.length;
    const next = state.turnPoints + option.points;
    const left = option.count === n ? 6 : n - option.count;
    return { next, left, bank: next, go: expectedValue(left, next) };
}

// つよい：期待値で、取り方と止めるかどうかを決める
function decideStrong(state) {
    let best = null;
    for (const option of takeOptions(state.dice)) {
        const v = evaluate(state, option);
        const total = state.score + v.next;
        let bank;
        let value;
        if (state.last) {
            // 最後の一巡：相手の最高点を超えるなら止める。超えないなら、止めずに続ける
            bank = total > state.best;
            value = bank ? 1e9 + v.next : v.go;
        } else if (total >= state.target) {
            bank = true;
            value = 1e9 + v.next;
        } else {
            bank = v.bank >= v.go;
            value = Math.max(v.bank, v.go);
        }
        if (!best || value > best.value) best = { option, bank, value };
    }
    return takeCommand(state, best.option, best.bank);
}

const takeCommand = (state, option, bank) => ({ type: 'take', keep: indicesOf(option.mask, state.dice.length), bank });

// ふつう：残りのサイコロの数に応じた点を超えたら止める
export function bankLine(left) {
    if (left >= 5) return Infinity; // 5〜6個残っているうちは、続ける
    return left === 4 ? 700 : left === 3 ? 450 : 300;
}

function decideNormal(state) {
    // 得点になる目を全部取る（点が一番高い取り方）
    const options = takeOptions(state.dice);
    const option = options.reduce((a, b) => (b.points > a.points || (b.points === a.points && b.count < a.count) ? b : a));
    const v = evaluate(state, option);
    const total = state.score + v.next;
    let bank;
    if (state.last) bank = total > state.best;
    else bank = total >= state.target || v.next >= bankLine(v.left);
    return takeCommand(state, option, bank);
}

// やさしい（とでたらめ）：取る目も、止めるかどうかも無作為。ただし、必ず合法な手
function decideRandom(state, random, profile) {
    const options = takeOptions(state.dice);
    const option = options[Math.floor(random() * options.length)];
    return takeCommand(state, option, random() < profile.bankRate);
}

export function decide(state, random, profile = PROFILES.normal) {
    if (state.phase === 'roll') return { type: 'roll' };
    if (state.phase === 'farkle') return { type: 'next' };
    if (profile.randomRate && random() < profile.randomRate) return decideRandom(state, random, profile);
    if (profile.win && state.scores && isEndgame(state)) {
        const { option, bank } = chooseWin(state, outcomesOf, bankByExpectation);
        return takeCommand(state, option, bank);
    }
    return profile.expected ? decideStrong(state) : decideNormal(state);
}
