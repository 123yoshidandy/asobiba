/**
 * CPU の打ち方（DOM に依存しない）
 * - 表の札ごとに、送り先と効果を1つずつ良い順に決めて、いちばん盤の形が良くなる手を選ぶ
 * - 見るのは、盤・点・表の札だけ（山札の並びは使わない）
 * - 迷いには、シードと手数と席から作った乱数を使う。試す数は決まっていて、時間では切らない
 */
import { CARDS, REGIONS, REGION_COUNT, cloneBoard, playCard, applyMove, regionPoints, centersOf } from './rules.js';
import { ROUNDS_PER_PERIOD } from './game.js';
import { createRandom } from './random.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };
export const normalizeLevel = createNormalizeLevel();

export const PROFILES = {
    easy: { randomRate: 0.75, noise: 6, margin: false, rival: 0, order: false },
    normal: { randomRate: 0, noise: 3.5, margin: false, rival: 0.3, order: false },
    strong: { randomRate: 0, noise: 0, margin: true, rival: 0.8, order: true }
};

export function cpuSeat(game) {
    if (game.isOver()) return null;
    return game.players[game.current].isCPU ? game.current : null;
}
export const isCpuTurn = (game) => cpuSeat(game) !== null;

function cpuRandom(game, seat) {
    let h = (game.seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ game.commands.length, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

// 盤の良さ：今の形で決算したときの点（相手の点は引く）と、首位の余裕
function evaluate(board, seat, profile, left) {
    const n = board.reserve.length;
    const total = Array(n).fill(0);
    let safety = 0;
    for (let r = 0; r < REGION_COUNT; r++) {
        const points = regionPoints(board, r);
        for (let s = 0; s < n; s++) total[s] += points[s];
        if (profile.margin) {
            const own = board.counts[r][seat];
            const best = Math.max(...board.counts[r].filter((_, s) => s !== seat));
            const value = REGIONS[r].values[0];
            // 決算まで手番が残るほど、僅差の首位はひっくり返されやすい
            if (own > 0) safety += value * Math.max(-2, Math.min(2, own - best)) * 0.04 * (left + 1);
            // 届きそうな郷に足がかりを持つ
            if (own > 0 && own < best) safety += value * 0.04;
        }
    }
    const rivals = total.filter((_, s) => s !== seat).map((v, i) => v + board.scores.filter((_, s) => s !== seat)[i]);
    const mine = total[seat] + board.scores[seat];
    const average = rivals.reduce((a, b) => a + b, 0) / rivals.length;
    const rivalValue = profile.margin ? (Math.max(...rivals) + average) / 2 : average;
    const pieces = board.counts.reduce((sum, c) => sum + c[seat], 0);
    return mine - rivalValue * profile.rival + safety + pieces * (profile.margin ? 0.12 : 0.05);
}

// 効果を1つずつ、良くなる間だけ足す
function chooseEffect(board, seat, card, value) {
    if (card.effect === 'move' || card.effect === 'push') {
        const push = card.effect === 'push';
        const moves = [];
        let now = board;
        let score = value(now);
        for (let k = 0; k < card.times; k++) {
            let best = null;
            for (let from = 0; from < REGION_COUNT; from++) {
                for (const to of REGIONS[from].near) {
                    for (let who = 0; who < (push ? board.reserve.length : 1); who++) {
                        const next = cloneBoard(now);
                        const move = push ? [from, to, who] : [from, to];
                        if (applyMove(next, seat, move, push)) continue;
                        const v = value(next);
                        if (v > score + 0.05 && (!best || v > best.v)) best = { v, next, move };
                    }
                }
            }
            if (!best) break;
            moves.push(best.move);
            now = best.next;
            score = best.v;
        }
        return { effect: { moves }, board: now, score };
    }
    let best = { effect: {}, board, score: value(board) };
    if (!card.effect) return best;
    for (let region = 0; region < REGION_COUNT; region++) {
        const seats = card.effect === 'recall' ? board.reserve.map((_, s) => s).filter(s => s !== seat) : [undefined];
        for (const who of seats) {
            const next = cloneBoard(board);
            const effect = who === undefined ? { region } : { region, seat: who };
            if (playCard(next, seat, card.id, [], effect)) continue;
            const v = value(next);
            if (v > best.score) best = { effect, board: next, score: v };
        }
    }
    return best;
}

// 中心の郷ごとに、1駒ずつ良い所へ送る
function choosePlace(board, seat, card, value) {
    const count = Math.min(card.send, board.reserve[seat]);
    let best = null;
    for (let center = 0; center < REGION_COUNT; center++) {
        const around = [center, ...REGIONS[center].near];
        const now = cloneBoard(board);
        const place = [];
        for (let k = 0; k < count; k++) {
            let pick = null;
            for (const r of around) {
                now.counts[r][seat]++;
                const v = value(now);
                now.counts[r][seat]--;
                if (!pick || v > pick.v) pick = { r, v };
            }
            now.counts[pick.r][seat]++;
            now.reserve[seat]--;
            place.push(pick.r);
        }
        const score = value(now);
        if (!best || score > best.score) best = { place, board: now, score };
    }
    return best;
}

/** いちばん良い手を探す */
export function search(game, seat, profile = PROFILES.strong, random = null) {
    const s = game.state;
    const left = ROUNDS_PER_PERIOD - 1 - ((s.round - 1) % ROUNDS_PER_PERIOD);
    const value = (board) => evaluate(board, seat, profile, left);
    let best = null;
    const seen = new Set();
    s.market.forEach((slot, index) => {
        if (slot.by !== null || seen.has(slot.id)) return;
        seen.add(slot.id);
        const card = { ...CARDS[slot.id], id: slot.id };
        const placed = choosePlace(s, seat, card, value);
        const after = chooseEffect(placed.board, seat, card, value);
        let score = after.score;
        // 送る数が少ないほど、次の回は先に札を選べる
        if (profile.order && s.round % ROUNDS_PER_PERIOD !== 0) score -= card.send * 0.3;
        if (random && profile.noise) score += (random() - 0.5) * 2 * profile.noise;
        if (!best || score > best.score) best = { score, command: { type: 'turn', card: index, place: placed.place, effect: after.effect } };
    });
    return best.command;
}

// でたらめな手（送り先は1つの中心の周り）
function randomCommand(game, seat, random) {
    const s = game.state;
    const open = s.market.flatMap((m, i) => (m.by === null ? [i] : []));
    const card = open[Math.floor(random() * open.length)];
    const center = Math.floor(random() * REGION_COUNT);
    const around = [center, ...REGIONS[center].near];
    const count = Math.min(CARDS[s.market[card].id].send, s.reserve[seat]);
    const place = Array.from({ length: count }, () => around[Math.floor(random() * around.length)]);
    return { type: 'turn', card, place: centersOf(place).length ? place : [], effect: {} };
}

export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    if (!game.actors().includes(seat)) return null;
    const random = cpuRandom(game, seat);
    if (profile.randomRate && random() < profile.randomRate) return randomCommand(game, seat, random);
    return search(game, seat, profile, random);
}

export function runCpuStep(game, profile = PROFILES.normal, seat = cpuSeat(game)) {
    if (seat === null || game.isOver() || !game.actors().includes(seat)) return false;
    return game.applyCommand(seat, chooseCpuCommand(game, seat, profile));
}

export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return search(game, seat, PROFILES.strong);
}
