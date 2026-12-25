/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（ほかの人の列の下の札や山札の中身はのぞかない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 *
 * 出す手の選び方（出せる手は、列と場の山の組）
 * - つよい：伏せた札（これまでに出た札を除いた残り）を何通りも仮に決め、手ごとに最後まで打ってみて、
 *   勝ちがいちばん多い手を選ぶ（打ち方と打ち切りの道具は rollout.js）。打ってみる中の打ち方は「この番の出す順番と
 *   止めどころを全部読み、出し終えた形を点数で比べる」。列を出し切れる手は必ず選ぶ
 * - ふつう：出せる手からでたらめに選び、出せる限り出す（途中で止めない）
 * - やさしい：札の少ない列から出し、1枚出したら止めることが多い（残りはほとんどでたらめ。ふつうの決め方は 5%）
 *
 * ヒントは、つよいの決め方で選ぶ（選んだ強さに左右されない）
 */

import { DECK, rankIndex } from './game.js';
import { createGameView } from './game-view.js';
import { createRandom, shuffle } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';
import { WEIGHTS, chain, planTurn, playOut, playCard, endTurn, copyState } from './rollout.js';

export const PROFILES = {
    easy: { sensible: 0.05, poor: 0.65 }, // 5% はふつう、65% は札の少ない列から出してすぐ止める、残りはでたらめ
    normal: { kind: 'normal' },
    strong: { kind: 'strong', rollouts: 1500 }, // rollouts：最後まで打ってみる回数の上限
    random: { kind: 'random' } // でたらめに選ぶ（強さを測る比較用。選べる強さではない）
};

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 保存や部屋の設定に残った古い強さの名前も、今の3段階に読み替える（知らない名前はふつう）
export const normalizeLevel = createNormalizeLevel();

// やさしいは、1手ごとに「ふつう」「へたな手」「でたらめ」のどれかを引く
function resolve(profile, random) {
    if (profile.sensible === undefined) return profile;
    const r = random();
    if (r < profile.sensible) return PROFILES.normal;
    return r < profile.sensible + profile.poor ? { kind: 'poor', poor: true } : PROFILES.random;
}

// 今動かす CPU の席
export function cpuActors(game) {
    if (game.isOver() || game.turn === null) return [];
    return game.players[game.turn]?.isCPU ? [game.turn] : [];
}

function cpuRandom(game, seat) {
    let h = (game.options.seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ (game.commands.length + 1) * 7919, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

// events：つよいは、これまでに出た札を数えるので、イベントも見る
const viewOf = (game, seat, events) => createGameView(game, seat, { since: game.logTotal, events });
const pick = (list, random) => list[Math.floor(random() * list.length)];

export { WEIGHTS };

const rank = (card) => (card === null ? -1 : rankIndex(card));

// 列の一番上の札 tops（null は空か、次の札が見えない列）と場の山の一番上 piles から、続けて出せる最大の枚数
// 出した列の次の札は見えないので、その先は数えない（1列から出せるのは1枚まで）
export const maxChain = (tops, piles) => chain(tops.map(rank), rank(piles[0]), rank(piles[1]));

// まだ一度も表になっていない札の数字。列の一番上・場の山の札・これまでに出た札（イベント）のほかが、伏せてある
function unseenRanks(view) {
    const seen = new Set([
        ...view.players.flatMap(p => p.cols.map(c => c.top)),
        ...view.centers.map(c => c.top),
        ...(view.events ?? []).flatMap(e => e.cards ?? (e.card ? [e.card] : []))
    ]);
    return DECK.filter(card => !seen.has(card)).map(rankIndex);
}

// 伏せた札（列の下と山札）を仮に配った局面を作る
function imagine(view, unseen, random) {
    const pool = shuffle([...unseen], random);
    let at = 0;
    const next = () => pool[at++ % pool.length];
    return {
        cols: view.players.map(p => p.cols.map(c => {
            if (c.count === 0) return [];
            const stack = Array.from({ length: c.count - 1 }, next);
            stack.push(rank(c.top));
            return stack;
        })),
        draw: view.players.map(p => Array.from({ length: p.drawCount }, next)),
        piles: view.centers.map(c => rank(c.top)),
        turn: view.turn, played: view.played, passes: view.passes, winner: null
    };
}

// つよい：伏せた札を何通りも仮に決め、手（どの列をどの山に出すか・止めるか）ごとに最後まで打ってみて、
// 勝ちがいちばん多い手を選ぶ。どの手も同じ配り方で比べる。rollouts：打ってみる回数の上限（0 なら、この番だけを読む）
function decideStrong(view, legal, random, rollouts) {
    const me = view.players[view.you];
    const now = {
        cols: view.players.map(p => p.cols.map(c => (c.count === 0 ? [] : [...Array(c.count - 1).fill(-1), rank(c.top)]))),
        draw: [[], []], piles: view.centers.map(c => rank(c.top)), turn: view.turn, played: view.played, passes: view.passes, winner: null
    };
    const plan = planTurn(now);
    const toCommand = (move) => (move ? { type: 'play', col: move.col, pile: move.pile } : { type: 'endTurn' });
    // 列を出し切る手は、必ず選ぶ
    const winning = legal.find(move => me.cols.every((c, i) => c.count === 0 || (i === move.col && c.count === 1)));
    if (winning) return toCommand(winning);
    // 同じ数字・同じ枚数の列から同じ山に出す手は、1つにまとめる（この番の読みで選んだ手を残す）
    const same = (move) => (move ? `${rank(me.cols[move.col].top)},${me.cols[move.col].count},${move.pile}` : 'stop');
    const moves = new Map();
    if (view.played > 0) moves.set('stop', null);
    legal.forEach(move => { if (!moves.has(same(move))) moves.set(same(move), move); });
    moves.set(same(plan), plan);
    const candidates = [...moves.values()];
    if (candidates.length === 1) return toCommand(candidates[0]);
    const unseen = unseenRanks(view);
    // 同じ結果なら、この番の読みで選んだ手
    const totals = candidates.map(move => (move === plan ? 0.5 : 0));
    const deals = Math.floor(rollouts / candidates.length);
    for (let d = 0; d < deals; d++) {
        const dealt = imagine(view, unseen, random);
        candidates.forEach((move, i) => {
            const state = copyState(dealt);
            if (move) playCard(state, move);
            else endTurn(state);
            const winner = playOut(state);
            totals[i] += winner === view.you ? 1 : winner === 1 - view.you ? -1 : 0;
        });
    }
    return toCommand(candidates[totals.indexOf(Math.max(...totals))]);
}

// ふつう：出せる手から選び、出せる限り出す（止めない）
function decideNormal(view, legal, random) {
    const move = pick(legal, random);
    return { type: 'play', col: move.col, pile: move.pile };
}

function decideRandom(view, legal, random) {
    // 1枚以上出したあとは、たまに止める
    if (view.played > 0 && random() < 0.35) return { type: 'endTurn' };
    const move = pick(legal, random);
    return { type: 'play', col: move.col, pile: move.pile };
}

// やさしいのへたな手：1枚出したら止める。出す列は、札のいちばん少ない列（次の札が表にならない）
function decidePoor(view, legal) {
    if (view.played > 0) return { type: 'endTurn' };
    const count = (move) => view.players[view.you].cols[move.col].count;
    const move = legal.reduce((best, m) => (count(m) < count(best) ? m : best));
    return { type: 'play', col: move.col, pile: move.pile };
}

// ビューだけから、手番の席の次の1手を決める
export function decide(view, random, profile = PROFILES.normal) {
    const legal = view.playable;
    if (legal.length === 0) return { type: view.played > 0 ? 'endTurn' : 'pass' };
    const chosen = resolve(profile, random);
    if (chosen.kind === 'strong') return decideStrong(view, legal, random, chosen.rollouts);
    if (chosen.kind === 'poor') return decidePoor(view, legal);
    if (chosen.kind === 'normal') return decideNormal(view, legal, random);
    return decideRandom(view, legal, random);
}

// ---- 入口 ----

// seat の CPU の手
export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    return decide(viewOf(game, seat, profile.rollouts > 0), cpuRandom(game, seat), profile);
}

// seat の CPU に1手打たせる。手番でなければ何もしない
export function runCpuStep(game, seat, profile = PROFILES.normal) {
    if (game.isOver() || seat !== game.turn) return false;
    let command = null;
    try {
        command = chooseCpuCommand(game, seat, profile);
    } catch (error) {
        console.error(error);
    }
    if (command && game.applyCommand(seat, command)) return true;
    // 決められなかったときは、必ず通る手を打つ
    const move = game.playable(seat)[0];
    if (move) return game.applyCommand(seat, { type: 'play', ...move });
    return game.applyCommand(seat, { type: 'pass' }) || game.applyCommand(seat, { type: 'endTurn' });
}

// ヒント：自分の番に、CPU（つよいの決め方）が選ぶ手を返す。その席から見えることだけで決める
// 状態は変えず、ゲームの乱数も使わないので、記録の再現に影響しない
export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, PROFILES.strong);
}

