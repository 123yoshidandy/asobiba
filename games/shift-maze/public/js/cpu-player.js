/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（ほかの人のねらいも、自分の先の宝も見ない）
 * - ゲームの乱数は使わない。迷いには、シードと手数と席から作った別の乱数を使う
 * - easy（やさしい）：押す所も行き先もでたらめ
 * - normal（ふつう）：いくつかの押し方を試し、ねらいに届けば行き、なければ近づく
 * - strong（つよい）：すべての押し方を試す。届かないときは、次の番に届きやすい場所を選び、次の相手の動ける広さも減らす
 *   調べる到達判定の回数で打ち切る。ヒントにも使う
 */

import { SIZE, HOMES, SLOTS, opposite, pushBoard, reachable, openings } from './game.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { random: true },
    normal: { pushes: 10, blunder: 0.1 },
    strong: { nodes: 6000 }
};
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };
export const normalizeLevel = createNormalizeLevel();

export const cpuActors = (game) => game.actors().filter((seat) => game.players[seat].isCPU);

function cpuRandom(game, seat) {
    let h = (game.options.seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ game.turns, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

const pickAny = (list, random) => list[Math.floor(random() * list.length)];
const distance = (a, b) => Math.abs(Math.floor(a / SIZE) - Math.floor(b / SIZE)) + Math.abs((a % SIZE) - (b % SIZE));

// 向きの違いが形に出るものだけ（直線は2通り）
const rotations = (tile) => (tile.shape === 'I' ? [0, 1] : [0, 1, 2, 3]);
const allPushes = (slots, spare) => slots.flatMap((slot) => rotations(spare).map((rot) => ({ slot, rot })));
const slotsAfter = (slot) => Array.from({ length: SLOTS }, (_, i) => i).filter((i) => i !== opposite(slot));

// ねらいのマス（宝が余り板にあれば -1）
const goalCell = (board, target, seat) => (target === null ? HOMES[seat] : board.findIndex((t) => t.treasure === target));

// 押し方ごとの盤・行けるマス・ねらいの場所
function tryPush(view, push, counter) {
    const state = pushBoard(view.board, view.spare, view.players.map((p) => p.pos), push.slot, push.rot);
    const cells = reachable(state.board, state.pawns[view.you]);
    counter.nodes++;
    return { ...push, state, cells, goal: goalCell(state.board, view.target, view.you) };
}

// ねらいへの近さだけで行き先を選ぶ
const nearest = (cells, goal) => (goal < 0 ? cells[0] : cells.reduce((best, c) => (distance(c, goal) < distance(best, goal) ? c : best)));

const command = (option, to) => ({ type: 'turn', slot: option.slot, rot: option.rot, to });

function greedy(view, pushes, random) {
    const counter = { nodes: 0 };
    let best = null;
    let bestScore = -Infinity;
    for (const push of pushes) {
        const option = tryPush(view, push, counter);
        const to = nearest(option.cells, option.goal);
        const score = option.goal < 0 ? -20 + random() : to === option.goal ? 100 + random() : -distance(to, option.goal) + option.cells.length * 0.01 + random() * 0.5;
        if (score > bestScore) { best = command(option, to); bestScore = score; }
    }
    return best;
}

// 次の番：同じ盤で、次の押し方のうち、from からねらいに届くものの数（いくつかの押し方だけ調べる）
function followUps(option, view, from, pushes, counter) {
    const { board, spare } = option.state;
    let hits = 0;
    let close = SIZE * 2;
    for (const push of pushes) {
        const next = pushBoard(board, spare, [from], push.slot, push.rot);
        const goal = goalCell(next.board, view.target, view.you);
        counter.nodes++;
        if (goal < 0) continue;
        const cells = reachable(next.board, next.pawns[0]);
        if (cells.includes(goal)) hits++;
        else close = Math.min(close, distance(nearest(cells, goal), goal));
    }
    return { hits, close };
}

function search(view, random, nodes) {
    const counter = { nodes: 0 };
    const options = allPushes(view.slots, view.spare).map((push) => tryPush(view, push, counter));
    const nextSeat = (view.you + 1) % view.players.length;
    // 相手の次の番の動ける広さ（いまの板の向きのまま、いくつかの所を押した平均）
    const rivalRoom = (option) => {
        const { board, spare, pawns } = option.state;
        const slots = slotsAfter(option.slot).filter((s) => s % 2 === option.rot % 2);
        let sum = 0;
        for (const slot of slots) {
            const next = pushBoard(board, spare, pawns, slot, spare.rot);
            sum += reachable(next.board, next.pawns[nextSeat]).length;
            counter.nodes++;
        }
        return sum / Math.max(1, slots.length);
    };
    const rivalFound = view.players[nextSeat].found.length;
    const rivalHome = rivalFound === view.each ? HOMES[nextSeat] : -1;
    const arrivals = options.filter((o) => o.goal >= 0 && o.cells.includes(o.goal));
    if (arrivals.length > 0) {
        let best = null;
        let bestScore = -Infinity;
        for (const option of arrivals) {
            const score = -rivalRoom(option) + random() * 0.2;
            if (score > bestScore) { best = command(option, option.goal); bestScore = score; }
            if (counter.nodes > nodes) break;
        }
        return best;
    }
    // 行き先の候補は、押し方ごとにねらいへ近い順の3マスと、道の多いマス
    const candidates = options.flatMap((option) => {
        const ordered = option.goal < 0 ? option.cells.slice(0, 3) : [...option.cells].sort((a, b) => distance(a, option.goal) - distance(b, option.goal)).slice(0, 3);
        return ordered.map((to) => {
            const open = openings(option.state.board[to]);
            const exits = [1, 2, 4, 8].filter((bit) => open & bit).length;
            const base = (option.goal < 0 ? -12 : -distance(to, option.goal)) + exits * 0.4 + option.cells.length * 0.03 + random() * 0.2;
            return { option, to, base };
        });
    }).sort((a, b) => b.base - a.base);
    let best = null;
    let bestScore = -Infinity;
    for (const { option, to, base } of candidates) {
        if (best && counter.nodes > nodes) break;
        const pushes = allPushes(slotsAfter(option.slot), option.state.spare);
        const { hits, close } = followUps(option, view, to, pushes, counter);
        let score = base * 0.5 + (hits > 0 ? 6 + Math.min(hits, 10) * 0.5 : -close);
        score -= rivalRoom(option) * 0.08;
        if (rivalHome >= 0) score -= reachable(option.state.board, option.state.pawns[nextSeat]).includes(rivalHome) ? 4 : 0;
        if (score > bestScore) { best = command(option, to); bestScore = score; }
    }
    return best;
}

export function decide(view, random, profile = PROFILES.normal) {
    const pushes = allPushes(view.slots, view.spare);
    const anyMove = () => {
        const push = pickAny(pushes, random);
        const option = tryPush(view, push, { nodes: 0 });
        return command(option, pickAny(option.cells, random));
    };
    if (profile.random) return anyMove();
    if (profile.nodes) return search(view, random, profile.nodes);
    if (profile.blunder && random() < profile.blunder) return anyMove();
    const some = Array.from({ length: profile.pushes }, () => pickAny(pushes, random));
    return greedy(view, some, random);
}

export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    const view = createGameView(game, seat, { since: game.logTotal });
    return decide(view, cpuRandom(game, seat), profile);
}

// 手番の CPU に1手打たせる。決めた手が断られたら、押して止まる手を打つ（必ず前に進める）
export function runCpuStep(game, profile = PROFILES[normalizeLevel(game.options.cpuLevel)]) {
    const seat = cpuActors(game)[0];
    if (seat === undefined) return false;
    let chosen = null;
    try {
        chosen = chooseCpuCommand(game, seat, profile);
    } catch (error) {
        console.error(error);
    }
    if (chosen && game.applyCommand(seat, chosen)) return true;
    const slot = game.openSlots()[0];
    const pawns = pushBoard(game.board, game.spare, game.players.map((p) => p.pos), slot, 0).pawns;
    return game.applyCommand(seat, { type: 'turn', slot, rot: 0, to: pawns[seat] });
}

// ヒント：手番の人に、つよい CPU が選ぶ手を返す。状態は変えない
export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, PROFILES.strong);
}
