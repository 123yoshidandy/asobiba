/**
 * つよい CPU の手の選び方：打てる手ごとに、このラウンドの終わりまでを読み、いちばん勝ちに近づく手を選ぶ（DOM に依存しない）
 * - 自分の札は見ない。数字ごとの見込み（post）の札を1枚ずつ仮に持ったことにして、写した盤面で進める
 * - ほかの人は「ふつう」の打ち方をすると見て、フォールド・コール・レイズの割合ごとに枝分かれする（乱数は使わない）
 * - 読みの中の自分は、次に番が来たら、見えている札と動きから読んだ勝つ確率とポットオッズで、コールかフォールドを選ぶ
 * - ラウンドの終わりのチップは、「最後にいちばん多い見込み」に直して比べる（残りのラウンドが少ないほど、差がそのまま勝ち負けになる）
 */

import Game, { RANK_COUNT, anteFor } from './game.js';

const MIN_PATH = 0.004; // これより起こりにくい枝は、読まない
const nothing = () => {};

// 読みで使う盤面の写し。札は、自分の分を card にする（本当の札は写さない）
function copyOf(game, seat, card) {
    const copy = Object.create(Game.prototype);
    Object.assign(copy, {
        options: game.options, phase: game.phase, round: game.round, ante: game.ante, dealer: game.dealer, turn: game.turn,
        currentBet: game.currentBet, minRaise: game.minRaise, needAct: [...game.needAct], history: [...game.history],
        players: game.players.map(p => ({ ...p, card: p.id === seat ? card : p.card, last: null })),
        result: null, final: false, deadline: null, clock: null, events: [], logs: [],
        emit: nothing, log: nothing, arm: nothing, patchTurn: nothing
    });
    return copy;
}

function branch(game) {
    const copy = Object.create(Game.prototype);
    Object.assign(copy, game, { needAct: [...game.needAct], history: [...game.history], players: game.players.map(p => ({ ...p })) });
    return copy;
}

// ラウンドの終わったあとのチップから、席 seat が最後に勝つ見込みの目安
export function standing(game, seat, spread) {
    const chips = game.players.map(p => p.chips);
    if (game.final) {
        const best = Math.max(...chips);
        return chips[seat] === best ? 1 / chips.filter(c => c === best).length : 0;
    }
    if (chips[seat] <= 0) return 0;
    const left = Math.max(1, game.options.rounds - game.round);
    const scale = spread * anteFor(game.round + 1) * Math.sqrt(left);
    let total = 0;
    chips.forEach(c => { if (c > 0) total += Math.exp((c - chips[seat]) / scale); });
    return 1 / total;
}

function play(game, seat, command) {
    if (command.type === 'fold') game.doFold(seat);
    else if (command.type === 'check') game.doCheck(seat);
    else if (command.type === 'call') game.doCall(seat);
    else if (command.type === 'raise') game.doRaise(seat, command.amount);
    else {
        const { maxTo } = game.limits(seat);
        if (maxTo <= game.currentBet) game.doCall(seat);
        else game.doRaise(seat, maxTo);
    }
}

/**
 * candidates のうち、いちばん見込みの高い手の番号を返す
 * others(game, seat)：ほかの人がしそうな動き [[command, 割合], ...]
 * mine(game, seat)：読みの中の自分の動き（command）
 */
export function bestByRollout(game, seat, post, candidates, { others, mine, spread }) {
    const memo = new Map(); // 同じ局面（自分の札の仮定と、そこまでの動き）なら、動きの割合は同じ
    const value = (state, key, path) => {
        if (state.phase !== 'bet') return standing(state, seat, spread);
        const actor = state.turn;
        const k = actor === seat ? `m${key.slice(key.indexOf('|'))}` : key;
        let moves = memo.get(k);
        if (!moves) {
            moves = actor === seat ? [[mine(state, seat), 1]] : others(state, actor);
            memo.set(k, moves);
        }
        const used = moves.filter(([, p], i) => p * path >= MIN_PATH || i === 0);
        const sum = used.reduce((s, [, p]) => s + p, 0);
        let total = 0;
        for (const [command, p] of used) {
            if (p <= 0) continue;
            const next = used.length === 1 ? state : branch(state);
            play(next, actor, command);
            total += (p / sum) * value(next, `${key},${command.type}${command.amount ?? ''}`, path * (p / sum));
        }
        return total;
    };

    const scores = candidates.map(() => 0);
    for (let card = 1; card <= RANK_COUNT; card++) {
        if (!(post[card] > 0)) continue;
        candidates.forEach((command, i) => {
            const state = copyOf(game, seat, card);
            play(state, seat, command);
            scores[i] += post[card] * value(state, `${card}|${i}`, 1);
        });
    }
    // 同じくらいなら、先の手（おとなしい手）を選ぶ
    return scores.reduce((best, s, i) => (s > scores[best] + 1e-9 ? i : best), 0);
}
