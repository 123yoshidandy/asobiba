/**
 * CPU の手を決める（DOM に依存しない）
 * ヘビとはしごは運のゲームで、CPU が決められるのは、自分の番に「サイコロを振る」か「目えらび券を使って、出す目を決める」かだけ
 * （券を持っているときだけ。券はふえないので、いつ・どの目に使うかが勝負どころ）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - つよい：「ゴールまでにかかる手番の数の期待値」を、（いるマス × 持っている券の数）のすべてについて計算しておく
 *   （はしご・ヘビ・ゴールの決まり・券を取っておく価値をすべて含む）。振る期待値と、6つの目それぞれを選んだ期待値を比べて、いちばん小さいものを選ぶ
 *   券は、大きなはしごに届く目・ゴールにちょうど着く目・大きなヘビを避けたいところに、取っておいて使う
 * - ふつう：券があれば、「ゴールに着く目」があればそれを選ぶ（ゴールに着く確率が半分より小さいとき）。なければ、「はしごなどで一番大きく進める目」が
 *   NORMAL_MIN_GAIN マス以上進めるなら、それを選ぶ。それ以外は振る（ヘビを避けるために使ったり、券を取っておいたりはしない）
 * - やさしい：1手ごとに 85% は無作為に選ぶ（券があれば、3回に1回は券を使って無作為な目を選ぶ）。残り 15% だけ、ふつうと同じ
 */

import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';
import { boardOf, previewMove, TICKET_CHOICES } from './boards.js';

// ふつうが券を使うのは、1手で進めるマスの数がこれ以上のとき（はしごを含む）
export const NORMAL_MIN_GAIN = 12;

export const PROFILES = {
    easy: { randomRate: 0.85 },
    normal: { heuristic: true },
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
const MAX_T = TICKET_CHOICES.at(-1);

// 盤・ゴールの決まりごとに、W[券の数][マス] を返す
// W[t][pos]：「pos にいて、券を t 枚持って、これから振る」ときの、ゴールまでに終える手番の数の期待値（今の手番を含む）
//   振るなら 6つの目の平均、券を使うなら 6つの目のうちいちばんよいもの（券が1枚減る）。よいほうを選ぶ
//   各目の値は、ゴールなら 1、そうでなければ 1 + W[券][着いたマス]。ヘビで戻る・ゴールで動けない（自分に戻る）があるので、値が収まるまで繰り返す
export function expectedTurns(boardId, rule) {
    const key = `${boardId}:${rule}`;
    if (tables.has(key)) return tables.get(key);
    const board = boardOf(boardId);
    const goal = board.goal;
    const W = Array.from({ length: MAX_T + 1 }, () => Array(goal + 1).fill(0));
    const moves = Array.from({ length: goal }, (_, pos) =>
        Array.from({ length: 6 }, (_, i) => previewMove(board, pos, i + 1, rule)));
    for (let iteration = 0; iteration < 5000; iteration++) {
        let delta = 0;
        for (let t = 0; t <= MAX_T; t++) {
            for (let pos = goal - 1; pos >= 0; pos--) {
                const keep = (tickets, i) => (moves[pos][i].kind === 'goal' ? 1 : 1 + W[tickets][moves[pos][i].to]);
                let roll = 0;
                for (let i = 0; i < 6; i++) roll += keep(t, i);
                roll /= 6;
                let best = roll;
                if (t > 0) for (let i = 0; i < 6; i++) best = Math.min(best, keep(t - 1, i));
                delta = Math.max(delta, Math.abs(best - W[t][pos]));
                W[t][pos] = best;
            }
        }
        if (delta < 1e-9) break;
    }
    tables.set(key, W);
    return W;
}

// ---- 判断 ----

// いまの状態で、「振る」と「各目を選ぶ」の期待値（小さいほどよい）：{ roll, picks: [目1〜6の値] }（券がなければ picks は空）
export function decisionCosts(state) {
    const W = expectedTurns(state.board, state.rule);
    const t = Math.min(MAX_T, state.tickets);
    const value = (tickets, m) => (m.kind === 'goal' ? 1 : 1 + W[tickets][m.to]);
    const roll = state.moves.reduce((sum, m) => sum + value(t, m), 0) / 6;
    const picks = t > 0 ? state.moves.map(m => value(t - 1, m)) : [];
    return { roll, picks };
}

// ゲームから、その席の判断に要る情報だけを取り出す。moves[i] は、目 i+1 で進んだときの結果（previewMove）
export function stateOf(game) {
    const player = game.players[game.turn];
    return {
        phase: game.phase,
        board: game.options.board,
        rule: game.options.goalRule,
        pos: player.pos,
        tickets: player.tickets,
        moves: Array.from({ length: 6 }, (_, i) => previewMove(game.board, player.pos, i + 1, game.options.goalRule))
    };
}

// ふつうの判断：ゴールに着く目があれば、それ。なければ、いちばん大きく進める目が NORMAL_MIN_GAIN 以上ならそれ
function normalPick(state) {
    const goals = state.moves.map((m, i) => (m.kind === 'goal' ? i : -1)).filter(i => i >= 0);
    if (goals.length > 0 && goals.length < 3) return goals[0];
    let best = -1;
    let bestGain = NORMAL_MIN_GAIN - 1;
    state.moves.forEach((m, i) => {
        const gain = m.kind === 'blocked' ? 0 : m.to - state.pos;
        if (gain > bestGain) {
            bestGain = gain;
            best = i;
        }
    });
    return best;
}

export function decide(state, random, profile = PROFILES.normal) {
    if (state.tickets < 1) return { type: 'roll' };
    if (profile.randomRate && random() < profile.randomRate) {
        return random() < 1 / 3 ? { type: 'pick', value: 1 + Math.floor(random() * 6) } : { type: 'roll' };
    }
    if (profile.expected) {
        const { roll, picks } = decisionCosts(state);
        let best = -1;
        let bestValue = roll - 1e-9;
        picks.forEach((v, i) => {
            if (v < bestValue) {
                bestValue = v;
                best = i;
            }
        });
        return best < 0 ? { type: 'roll' } : { type: 'pick', value: best + 1 };
    }
    const i = normalPick(state);
    return i < 0 ? { type: 'roll' } : { type: 'pick', value: i + 1 };
}

export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    return decide(stateOf(game), cpuRandom(game, seat), profile);
}

// ヒント：seat のおすすめの手（CPU の「つよい」が選ぶ手。CPU の強さの設定には関係しない）。seat の番でなければ null
export function suggest(game, seat) {
    if (game.phase === 'end' || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, PROFILES.strong);
}

// seat の CPU に1手打たせる。決めた手が断られたら、必ず前に進む手（振る）を打つ
export function runCpuStep(game, seat, profile) {
    if (!game.actors().includes(seat)) return false;
    let command = null;
    try {
        command = chooseCpuCommand(game, seat, profile);
    } catch (error) {
        console.error(error);
    }
    if (command && game.applyCommand(seat, command)) return true;
    return game.applyCommand(seat, { type: 'roll' });
}
