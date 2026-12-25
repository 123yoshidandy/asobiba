/**
 * CPU の向きを決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（ほかの人が今選んだ向きは見えない）
 * - ゲームの乱数は使わない。迷いには、種と回と手数と席から作った別の乱数を使う
 *
 * 強さ
 * - やさしい：すぐにはぶつからない向きから、でたらめに選ぶ。ときどき（2割）確かめずに選ぶ
 * - ふつう：進んだ先から行けるマスが広い向きを選ぶ。相手と同じマスに入りそうな向きは避けがち。ときどき迷う
 * - つよい：相手より先に着けるマス（陣地）の差で比べる。2人のときは、相手の返し方も2手先まで読む
 * ヒント（suggest）は、つよいの選び方
 */

import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';
import { DIRS, reverseOf } from './game.js';

export const PROFILES = {
    easy: { rule: 'easy', careless: 0.2 },
    normal: { rule: 'normal', slip: 0.12 },
    strong: { rule: 'strong', depth: 2 }
};
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };
export const normalizeLevel = createNormalizeLevel();

const DIED = -100000;

export const cpuActors = (game) => game.actors().filter(seat => game.players[seat].isCPU);

function cpuRandom(game, seat) {
    let h = (game.options.seed ^ 0x2545F491) >>> 0;
    h = Math.imul(h ^ (game.round * 7919 + game.turn), 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ ((seat + 1) * 0x27D4EB2F), 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

// ---- 盤の読み ----

// ビューから、読みに使う状態を作る
export function boardOf(view) {
    const n = view.n;
    const blocked = new Uint8Array(n * n);
    view.walls.forEach(c => { blocked[c] = 1; });
    view.players.forEach(p => p.path.forEach(c => { blocked[c] = 1; }));
    const riders = view.players.map(p => ({ head: p.path.at(-1), dir: p.dir, alive: p.alive }));
    return { n, blocked, riders };
}

const stepCell = (n, cell, dir) => {
    const x = (cell % n) + DIRS[dir][0];
    const y = Math.floor(cell / n) + DIRS[dir][1];
    return x < 0 || y < 0 || x >= n || y >= n ? -1 : y * n + x;
};

const forward = (rider) => [0, 1, 2, 3].filter(d => d !== reverseOf(rider.dir));

// すぐにはぶつからない向き
export function safeDirs(board, seat) {
    const rider = board.riders[seat];
    return forward(rider).filter(d => {
        const cell = stepCell(board.n, rider.head, d);
        return cell >= 0 && !board.blocked[cell];
    });
}

// 始点（複数）から、どの始点がいちばん先に着くかでマスを分ける。同時に着くマスはどちらのものでもない
// owned[i] = [白いマスの数, 黒いマスの数]（市松模様で分けると、行き来できる長さの上限が分かる）
function territory(board, sources) {
    const { n, blocked } = board;
    const owner = new Int8Array(n * n).fill(-1);
    const dist = new Int16Array(n * n);
    const owned = sources.map(() => [0, 0]);
    let frontier = sources.map(cell => [cell]);
    sources.forEach((cell, i) => { owner[cell] = i; });
    for (let d = 1; frontier.some(f => f.length); d++) {
        const next = sources.map(() => []);
        const claimed = [];
        frontier.forEach((cells, i) => {
            for (const cell of cells) {
                for (let dir = 0; dir < 4; dir++) {
                    const to = stepCell(n, cell, dir);
                    if (to < 0 || blocked[to]) continue;
                    if (owner[to] === -1) {
                        owner[to] = i;
                        dist[to] = d;
                        claimed.push(to);
                    } else if (owner[to] !== i && dist[to] === d) owner[to] = -2;
                }
            }
        });
        for (const cell of claimed) {
            const i = owner[cell];
            if (i < 0) continue;
            next[i].push(cell);
            owned[i][((cell % n) + Math.floor(cell / n)) & 1]++;
        }
        frontier = next;
    }
    return owned;
}

// 1マスずつ色を変えながら通るので、実際に進める長さは少ないほうの色で決まる
const usable = ([a, b]) => 2 * Math.min(a, b) + (a === b ? 0 : 1);

// cell の周りのふさがったマスの数（壁に沿うと、空きを無駄にしない）
function hugging(board, cell) {
    let count = 0;
    for (let d = 0; d < 4; d++) {
        const to = stepCell(board.n, cell, d);
        if (to < 0 || board.blocked[to]) count++;
    }
    return count;
}

// seat から見た盤の良さ
function evaluate(board, seat) {
    const ids = board.riders.flatMap((r, i) => (r.alive ? [i] : []));
    const owned = territory(board, ids.map(i => board.riders[i].head));
    const mine = owned[ids.indexOf(seat)];
    const rivals = owned.filter((_, k) => ids[k] !== seat);
    const best = rivals.length ? Math.max(...rivals.map(usable)) : 0;
    return usable(mine) * 10 - best * 8 + hugging(board, board.riders[seat].head) * 2;
}

// 全員の向きを決めて進めた盤。脱落した人の一覧も返す
function advance(board, moves) {
    const targets = moves.map((d, i) => (d === null ? null : stepCell(board.n, board.riders[i].head, d)));
    const crashed = moves.map((d, i) => d !== null && (targets[i] < 0 || Boolean(board.blocked[targets[i]]) || targets.some((t, j) => j !== i && t === targets[i])));
    const blocked = board.blocked.slice();
    const riders = board.riders.map((r, i) => {
        if (moves[i] === null) return r;
        if (crashed[i]) return { ...r, alive: false };
        blocked[targets[i]] = 1;
        return { head: targets[i], dir: moves[i], alive: true };
    });
    return { board: { n: board.n, blocked, riders }, crashed };
}

// 2人のときの読み：自分の向きごとに、相手のいちばん困る返し方を重く見る
function duelValue(board, seat, rival, depth) {
    const movesOf = (i) => {
        const safe = safeDirs(board, i);
        return safe.length ? safe : forward(board.riders[i]).slice(0, 1);
    };
    const theirs = movesOf(rival);
    return movesOf(seat).map(mine => {
        const values = theirs.map(other => {
            const moves = board.riders.map((_, i) => (i === seat ? mine : i === rival ? other : null));
            const { board: next, crashed } = advance(board, moves);
            if (crashed[seat]) return crashed[rival] ? -2000 : DIED;
            if (crashed[rival]) return -DIED;
            return depth <= 1 ? evaluate(next, seat) : Math.max(...duelValue(next, seat, rival, depth - 1).map(v => v.score));
        });
        const mean = values.reduce((a, b) => a + b, 0) / values.length;
        return { dir: mine, score: Math.min(...values) * 0.35 + mean * 0.65 };
    });
}

// 相手の頭がすぐ届くマス（同じマスに入るおそれ）
function contested(board, seat, cell) {
    return board.riders.some((r, i) => i !== seat && r.alive && forward(r).some(d => stepCell(board.n, r.head, d) === cell));
}

// 進んだ先から行けるマスの数
function reach(board, cell) {
    const blocked = board.blocked.slice();
    blocked[cell] = 1;
    const [mine] = territory({ n: board.n, blocked }, [cell]);
    return mine[0] + mine[1];
}

const pick = (list, random) => list[Math.floor(random() * list.length)];
const bestOf = (scored, random) => {
    const top = Math.max(...scored.map(s => s.score));
    return pick(scored.filter(s => s.score >= top - 0.001), random).dir;
};

export function decideDir(view, random, profile = PROFILES.normal) {
    const seat = view.you;
    const board = boardOf(view);
    const all = forward(board.riders[seat]);
    const safe = safeDirs(board, seat);
    if (safe.length === 0) return all[0];
    if (safe.length === 1) return safe[0];
    if (profile.rule === 'easy') return random() < profile.careless ? pick(all, random) : pick(safe, random);
    const head = board.riders[seat].head;
    if (profile.rule === 'normal') {
        if (random() < profile.slip) return pick(safe, random);
        return bestOf(safe.map(dir => {
            const cell = stepCell(board.n, head, dir);
            const risk = contested(board, seat, cell) ? 6 : 0;
            return { dir, score: reach(board, cell) - risk + random() * 3 };
        }), random);
    }
    const rivals = board.riders.flatMap((r, i) => (i !== seat && r.alive ? [i] : []));
    if (rivals.length === 1) {
        return bestOf(duelValue(board, seat, rivals[0], profile.depth).filter(v => safe.includes(v.dir)), random);
    }
    return bestOf(safe.map(dir => {
        const moves = board.riders.map((_, i) => (i === seat ? dir : null));
        const { board: next } = advance(board, moves);
        const risk = contested(board, seat, stepCell(board.n, head, dir)) ? 90 : 0;
        return { dir, score: evaluate(next, seat) - risk };
    }), random);
}

// ---- 入口 ----

export function chooseCpuCommand(game, seat, profile) {
    const chosen = profile ?? PROFILES[normalizeLevel(game.players[seat].cpuLevel)];
    const view = createGameView(game, seat, { since: game.logTotal });
    return { type: 'move', dir: decideDir(view, cpuRandom(game, seat), chosen) };
}

// まだ選んでいない CPU を1人だけ動かす
export function runCpuStep(game, seat = cpuActors(game)[0], profile) {
    if (game.isOver() || seat === undefined || !game.actors().includes(seat)) return false;
    let command = null;
    try {
        command = chooseCpuCommand(game, seat, profile);
    } catch (error) {
        console.error(error);
    }
    return Boolean((command && game.applyCommand(seat, command)) || game.applyCommand(seat, { type: 'move', dir: game.riders[seat].dir }));
}

export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, PROFILES.strong);
}
