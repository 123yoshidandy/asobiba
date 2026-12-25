/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（ほかの人の手札はのぞかない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - 手早い決め方（quickMove）：できる手（牌と置く側）ごとに、次の点で値打ちをつける
 *   - 出し切れる手は、いちばん先に
 *   - 目の大きい牌・ダブルは、早く手放す（詰まったとき、残りの点が増えるため）
 *   - 出したあとの両端の目を、自分の手札がたくさん持っていると、あとで出しやすいので高く
 *   - 両端の目を持っていないと分かっている相手（パスした人）が多いほど、その人を足止めできるので高く
 *   - オールファイブでは、端の合計を5の倍数にして点が取れる手を高く
 * - easy（やさしい）は、値打ちのいちばん低い手（へたな手）を多めに選び、残りはほとんどでたらめ（5% だけふつうの決め方）
 * - normal（ふつう）は、手早い決め方に揺れと、ときどきの誤りを混ぜる
 * - strong（つよい）は、先を読む（ヒントにも使う）：見えていない牌を、パスで分かった情報に合わせて
 *   ほかの人に仮に配り直して比べる。3・4人は、できる手ごとに、手早い決め方で最後まで打ってみて、順位の見込みがいちばんよい手を選ぶ
 *   ふたりの対局は、相手がこれまで出した手から「ありそうな手札」ほど重く見て、手ごとに局の終わりまで読み切る（solver.js）
 */

import Game, { TILES, orient, pointsOf, isDouble, openEnds, endsTotal, legalMoves } from './game.js';
import { createGameView } from './game-view.js';
import { createRandom, shuffle } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';
import { boardOf, maskOf, solveMove } from './solver.js';

export const PROFILES = {
    easy: { sensible: 0.05, poor: 0.65 }, // 5% はふつう、65% は値打ちのいちばん低い手、残りはでたらめ
    normal: { noise: 2.2, blunder: 0.1 },
    strong: { deals: 150, solve: { deals: 300, nodes: 600000, temperature: 1.5 } }, // 仮に配り直す回数。ふたりの対局は、配り直すたびに最後まで読み切る（nodes：読む節の上限）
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
    return r < profile.sensible + profile.poor ? { poor: true } : PROFILES.random;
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
    // つよいは、これまでの手から相手の手札の見当をつけるので、イベントも見る
    const view = createGameView(game, seat, { since: game.logTotal, events: Boolean(profile.solve) && game.players.length === 2 });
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
    return move ? game.applyCommand(seat, { type: 'play', tile: move.tile, side: move.side }) : false;
}

// ---- 手早い決め方 ----

const toCommand = (move) => ({ type: 'play', tile: move.tile, side: move.side });
const countOf = (p) => p.count ?? p.hand.length;
const hasPip = (tile, pip) => Number(tile[0]) === pip || Number(tile[1]) === pip;

// move を打ったあとの、出せる端の目（四方に伸ばすときは最大4つ）と、端の合計
function endsAfter(table, move, branch) {
    const entry = orient(table, move.tile, move.side, branch);
    let next = table;
    let after = branch;
    if (table.length > 0 && (move.side === 'U' || move.side === 'D')) after = { spinner: branch.spinner, arms: { ...branch.arms, [move.side]: [...branch.arms[move.side], entry] } };
    else {
        next = move.side === 'L' && table.length > 0 ? [entry, ...table] : [...table, entry];
        if (branch && !branch.spinner && isDouble(move.tile)) after = { ...branch, spinner: move.tile };
    }
    return { pips: openEnds(next, after).map(e => e.pip), total: endsTotal(next, after) };
}

// 四方に伸ばすときの、ビューや Game の軸と上下の列（1本の列なら null）
const branchOf = (state) => (state.arms ? { spinner: state.spinner, arms: state.arms } : null);

// move の値打ち（大きいほど打ちたい）。players：全員（missing は、パスで分かった「持っていない目」）
export function moveValue(table, hand, move, players, seat, branch = null, fives = false) {
    const rest = [...hand];
    rest.splice(rest.indexOf(move.tile), 1);
    if (rest.length === 0) return 1000;
    let value = pointsOf(move.tile) * 0.6 + (isDouble(move.tile) ? 1.5 : 0);
    const { pips, total } = endsAfter(table, move, branch);
    if (fives && total % 5 === 0) value += total;
    for (const pip of pips) {
        value += 1.6 * rest.filter(tile => hasPip(tile, pip)).length;
        for (const p of players) {
            if (p.id !== seat && countOf(p) > 0 && p.missing.includes(pip)) value += 1.2;
        }
    }
    return value;
}

// 値打ちのいちばん高い手。noise：値打ちに足す揺れの幅
function quickMove(table, hand, moves, players, seat, random, noise, branch, fives) {
    let best = moves[0];
    let bestValue = -Infinity;
    for (const move of moves) {
        const value = moveValue(table, hand, move, players, seat, branch, fives) + (noise ? (random() * 2 - 1) * noise : 0);
        if (value > bestValue) {
            best = move;
            bestValue = value;
        }
    }
    return toCommand(best);
}

// ---- 先を読む ----

// ビューから、ほかの人の手札を仮に配った Game を作る（ルールのコードをそのまま使う。イベントとログは作らない）
function imagine(view, hands) {
    const game = Object.create(Game.prototype);
    Object.assign(game, {
        options: view.arms ? { spinner: true, ...(view.fives && { fives: true }) } : {},
        round: view.round ?? 1,
        starter: view.turn,
        single: true,
        arms: view.arms ? { U: view.arms.U.map(e => ({ ...e })), D: view.arms.D.map(e => ({ ...e })) } : { U: [], D: [] },
        spinner: view.spinner ?? null,
        players: view.players.map(p => ({ id: p.id, name: '', isCPU: true, hand: [...hands[p.id]], missing: [...p.missing], status: p.status, rank: p.rank, points: p.points, score: p.score ?? 0 })),
        phase: 'play',
        table: view.table.map(entry => ({ ...entry })),
        opener: null,
        turn: view.turn,
        passStreak: view.passStreak,
        reason: null,
        winners: [], result: null, commands: [], logs: [], logDropped: 0, events: [], eventSeq: 0, lastError: null,
        emit() {}, log() {}
    });
    return game;
}

// 見えていない牌を、ほかの人の枚数に合わせて配る。パスした人が持っていないと分かっている目は、避けて配る
function dealUnseen(view, random, excluded = []) {
    const seen = new Set([...view.table, ...(view.arms?.U ?? []), ...(view.arms?.D ?? [])].map(entry => entry.tile).concat(view.hand));
    const unseen = shuffle(TILES.filter(tile => !seen.has(tile)), random);
    const hands = view.players.map(() => []);
    hands[view.you] = [...view.hand];
    const others = view.players.filter(p => p.id !== view.you && p.count > 0).sort((a, b) => b.missing.length - a.missing.length);
    for (const p of others) {
        const fits = (tile) => !excluded.includes(tile) && !p.missing.some(pip => hasPip(tile, pip));
        while (hands[p.id].length < p.count && unseen.length > 0) {
            let i = unseen.findIndex(fits);
            if (i < 0) i = unseen.length - 1; // 合う牌が足りなければ、ほかの牌で埋める
            hands[p.id].push(unseen.splice(i, 1)[0]);
        }
    }
    return hands;
}

// 最後まで手早い決め方で打ち、seat の順位と、ほかの人との残りの点の差（正なら自分が少ない）を返す
function playOut(game, seat, random) {
    for (let i = 0; i < 100 && game.phase === 'play'; i++) {
        const turn = game.turn;
        const { moves } = game.legalFor(turn);
        const command = quickMove(game.table, game.players[turn].hand, moves, game.players, turn, random, 0, game.branch(), game.options.fives);
        if (!game.applyCommand(turn, command)) break;
    }
    const me = game.players[seat];
    const others = game.players.filter(p => p.id !== seat);
    const gap = others.reduce((sum, p) => sum + (p.points ?? 0), 0) / others.length - (me.points ?? 0);
    const lead = me.score - others.reduce((sum, p) => sum + p.score, 0) / others.length;
    return { rank: me.rank ?? game.players.length, gap, lead };
}

// できる手ごとに、仮に配り直して最後まで打ち、順位の見込みがいちばんよい手を返す
function lookAhead(view, random, deals) {
    const candidates = view.legal.moves;
    if (candidates.length <= 1) return candidates[0] ? toCommand(candidates[0]) : null;
    const count = view.players.length;
    const totals = candidates.map(() => 0);
    for (let d = 0; d < deals; d++) {
        const hands = dealUnseen(view, random);
        const seed = Math.floor(random() * 2 ** 32);
        candidates.forEach((move, i) => {
            const game = imagine(view, hands);
            if (!game.applyCommand(view.you, toCommand(move))) {
                totals[i] -= 1;
                return;
            }
            const { rank, gap, lead } = playOut(game, view.you, createRandom(seed)); // どの手も、同じ配り方・同じ乱数で比べる
            // オールファイブは、この局の終わりまでの得点の差で比べる
            totals[i] += view.fives ? lead + (rank === 1 && game.players[view.you].score >= view.fives.target ? 100 : 0) : (count - rank) / (count - 1) + (rank === 1 ? 0.3 : 0) + gap * 0.01;
        });
    }
    let best = 0;
    totals.forEach((total, i) => { if (total > totals[best]) best = i; });
    return toCommand(candidates[best]);
}

// ---- 相手の手札の見当 ----

// この局の、相手が出した手と、そのときの場（新しい局の始まりからのイベントで分かる）
function rivalPlays(view) {
    const events = view.events ?? [];
    const start = events.map(e => e.type).lastIndexOf('deal');
    if (start < 0) return [];
    const plays = [];
    for (let i = start + 1; i < events.length; i++) {
        const e = events[i];
        if (e.type === 'play' && e.seat !== view.you) plays.push({ tile: e.tile, side: e.side, before: events[i - 1].state });
    }
    return plays;
}

// 始めの牌を出した人がいちばん大きいダブルを持つので、相手はそれより大きいダブルを持たない
function impossibleTiles(view) {
    const deal = (view.events ?? []).filter(e => e.type === 'deal').at(-1);
    if (!deal?.opener) return [];
    const top = isDouble(deal.opener) ? Number(deal.opener[0]) : -1;
    return TILES.filter(tile => isDouble(tile) && Number(tile[0]) > top);
}

// 相手がこの手札だったら、これまでの手を選ぶのはどれくらいありそうか（手早い決め方で手を選ぶと考える）
function likelihood(view, hand, plays, temperature) {
    const rival = 1 - view.you;
    let weight = 1;
    const held = [...hand];
    for (let i = plays.length - 1; i >= 0; i--) {
        const { tile, side, before } = plays[i];
        held.push(tile);
        if (before.table.length === 0) continue;
        const branch = branchOf(before);
        const moves = legalMoves(held, before.table, null, branch);
        if (moves.length <= 1) continue;
        const values = moves.map(m => moveValue(before.table, held, m, before.players, rival, branch, Boolean(view.fives)) / temperature);
        const top = Math.max(...values);
        const odds = values.map(v => Math.exp(v - top));
        const at = moves.findIndex(m => m.tile === tile && m.side === side);
        weight *= 0.1 / moves.length + 0.9 * (at < 0 ? 0 : odds[at] / odds.reduce((a, b) => a + b, 0));
    }
    return weight;
}

// ふたりの対局：相手の手札を仮に配り直すたびに、手ごとの最後までを読み切り、結果がいちばんよい手を選ぶ
function readAhead(view, random, { deals, nodes, temperature }) {
    const candidates = view.legal.moves;
    if (candidates.length <= 1) return candidates[0] ? toCommand(candidates[0]) : null;
    const board = boardOf(view);
    const mine = maskOf(view.hand);
    const me = view.players[view.you];
    const rival = view.players[1 - view.you];
    const totals = candidates.map(() => 0);
    const budget = { nodes };
    const plays = rivalPlays(view);
    const excluded = impossibleTiles(view);
    for (let d = 0; d < deals && budget.nodes > 0; d++) {
        const hand = dealUnseen(view, random, excluded)[rival.id];
        const weight = likelihood(view, hand, plays, temperature);
        const other = maskOf(hand);
        candidates.forEach((move, i) => {
            const value = solveMove(board, mine, other, move, budget);
            // オールファイブは、目標に届くかどうかを大きく見る
            const reach = view.fives ? (me.score + value >= view.fives.target ? 100 : 0) - (rival.score - value >= view.fives.target ? 100 : 0) : 0;
            totals[i] += (value + reach) * weight;
        });
    }
    let best = 0;
    totals.forEach((total, i) => { if (total > totals[best]) best = i; });
    return toCommand(candidates[best]);
}

// ビューから手を決める（その席から見える情報だけ）。できる手がなければ null
export function decide(view, random, profile = PROFILES.normal) {
    const { moves } = view.legal;
    if (moves.length === 0) return null;
    profile = resolve(profile, random);
    if (profile.random) return toCommand(moves[Math.floor(random() * moves.length)]);
    if (profile.poor) {
        const values = moves.map(move => moveValue(view.table, view.hand, move, view.players, view.you, branchOf(view), Boolean(view.fives)));
        return toCommand(moves[values.indexOf(Math.min(...values))]);
    }
    if (profile.deals) return profile.solve && view.players.length === 2 ? readAhead(view, random, profile.solve) : lookAhead(view, random, profile.deals);
    if (random() < profile.blunder) return toCommand(moves[Math.floor(random() * moves.length)]);
    return quickMove(view.table, view.hand, moves, view.players, view.you, random, profile.noise, branchOf(view), Boolean(view.fives));
}

// ヒント：人が操作する番に、CPU（つよい）が選ぶ手を返す。その席から見える情報だけで決める
// 状態は変えず、ゲームの乱数も使わないので、記録の再現に影響しない。CPU の強さの設定には左右されない
export function suggestFromView(view) {
    if (!view || view.phase !== 'play' || view.you === null || view.turn !== view.you) return null;
    return decide(view, cpuRandom(view.table.length * 131 + view.hand.length, view.moves ?? 0, view.you), PROFILES.strong);
}

export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return suggestFromView(createGameView(game, seat, { since: game.logTotal }));
}
