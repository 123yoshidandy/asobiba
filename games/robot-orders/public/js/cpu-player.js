/**
 * CPU の命令を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（自分の手札と、盤の上の位置。ほかの人の札は見えない）
 * - ゲームの乱数は使わない。迷いには、種と回と席から作った別の乱数を使う
 *
 * 強さ
 * - やさしい：8割はでたらめに4枚を並べる
 * - ふつう：自分だけが動くものとして、旗へのまっすぐな近さ（縦横のマスの数）で選ぶ。少し迷う
 * - つよい：向き・壁・コンベアを入れた「あと何枚で着けるか」で比べ、ほかのロボットの動き方を何通りか考えて押し合いも読む
 * ヒント（suggest）は、つよいの選び方
 */

import { createGameView } from './game-view.js';
import { REGISTERS, dealHand } from './game.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';
import { BOARDS, SIZE } from './boards.js';
import { applyCard, applyBelts, touchFlags, distanceField } from './rules.js';

export const PROFILES = {
    easy: { rule: 'easy', sense: 0.2 },
    normal: { rule: 'normal', slip: 0.15 },
    strong: { rule: 'strong', keep: 30, worlds: 8 }
};
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };
export const normalizeLevel = createNormalizeLevel();

export const cpuActors = (game) => game.actors().filter(seat => game.players[seat].isCPU);

function cpuRandom(game, seat) {
    let h = (game.options.seed ^ 0x2545F491) >>> 0;
    h = Math.imul(h ^ (game.round * 7919), 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ ((seat + 1) * 0x27D4EB2F), 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

// 手札から4枚を順に選ぶ並び（札の中身が同じ並びは1つにする）
export function programsOf(hand) {
    const found = new Map();
    const walk = (picked) => {
        if (picked.length === REGISTERS) {
            const key = picked.map(i => hand[i]).join();
            if (!found.has(key)) found.set(key, [...picked]);
            return;
        }
        for (let i = 0; i < hand.length; i++) {
            if (picked.includes(i)) continue;
            picked.push(i);
            walk(picked);
            picked.pop();
        }
    };
    walk([]);
    return [...found.values()];
}

const robotsOf = (view) => view.players.map(p => ({ cell: p.cell, dir: p.dir, alive: p.alive, flags: p.flags, home: p.home }));

// others は、ほかの席の命令（null の席は盤にいないものとする）。動く順は game.js と同じ
function simulate(view, cards, others) {
    const board = BOARDS[view.board];
    const robots = robotsOf(view);
    const n = robots.length;
    const me = view.you;
    others.forEach((program, i) => { if (i !== me && !program) robots[i].alive = false; });
    let finished = 0;   // 上がった枚目（1〜4）
    let rival = false;
    for (let register = 0; register < REGISTERS; register++) {
        const first = (view.round - 1 + register) % n;
        for (let k = 0; k < n; k++) {
            const seat = (first + k) % n;
            const program = seat === me ? cards : others[seat];
            if (program) applyCard(board, robots, seat, program[register]);
        }
        applyBelts(board, robots);
        touchFlags(board, robots);
        rival = robots.some((r, i) => i !== me && r.flags >= board.flags.length);
        if (robots[me].flags >= board.flags.length) finished = register + 1;
        if (finished || rival) break;
    }
    return { board, robot: robots[me], robots, finished, rival };
}

const manhattan = (a, b) => Math.abs((a % SIZE) - (b % SIZE)) + Math.abs(Math.floor(a / SIZE) - Math.floor(b / SIZE));

function straightScore({ board, robot, finished }) {
    if (finished) return 100000 - finished;
    const at = robot.alive ? robot.cell : robot.home;
    const goal = board.flags[robot.flags];
    return robot.flags * 100 - manhattan(at, goal) * 3 - (robot.alive ? 0 : 20);
}

function deepScore({ board, robot, robots, finished, rival }, me) {
    if (finished) return 100000 - finished;
    const at = robot.alive ? robot : { ...robot, cell: robot.home, dir: 0 };
    let score = robot.flags * 1000 - distanceField(board, at.flags)[at.cell * 4 + at.dir] * 30 - (robot.alive ? 0 : 120);
    score -= manhattan(at.cell, board.flags[at.flags]);
    // 相手を遅らせるのは少しだけ得
    robots.forEach((r, i) => { if (i !== me && !r.alive) score += 8; });
    return rival ? score - 2000 : score;
}

const pick = (list, random) => list[Math.floor(random() * list.length)];

function bestOf(scored, random) {
    const top = Math.max(...scored.map(s => s.score));
    return pick(scored.filter(s => s.score >= top - 0.001), random).picked;
}

export function decideProgram(view, random, profile = PROFILES.normal) {
    const hand = view.hand;
    const all = programsOf(hand);
    const cardsOf = (picked) => picked.map(i => hand[i]);
    if (profile.rule === 'easy' && random() >= profile.sense) return pick(all, random);
    const alone = view.players.map(() => null);
    if (profile.rule !== 'strong') {
        const scored = all.map(picked => ({ picked, score: straightScore(simulate(view, cardsOf(picked), alone)) }));
        if (profile.slip && random() < profile.slip) {
            return pick([...scored].sort((a, b) => b.score - a.score).slice(0, 12), random).picked;
        }
        return bestOf(scored, random);
    }
    const solo = all.map(picked => ({ picked, score: deepScore(simulate(view, cardsOf(picked), alone), view.you) }))
        .sort((a, b) => b.score - a.score).slice(0, profile.keep);
    // ほかの人の手札は見えないので、ありうる配られ方を作って、それぞれの良さそうな並びを当てはめる
    const worlds = Array.from({ length: profile.worlds }, () => view.players.map((p, seat) => {
        if (seat === view.you) return null;
        const guess = dealHand(Math.floor(random() * 0x100000000), view.round, seat);
        const theirs = { ...view, you: seat };
        const options = programsOf(guess);
        let best = null;
        for (let k = 0; k < 40; k++) {
            const cards = pick(options, random).map(i => guess[i]);
            const score = deepScore(simulate(theirs, cards, alone), seat);
            if (!best || score > best.score) best = { cards, score };
        }
        return best.cards;
    }));
    return bestOf(solo.map(({ picked, score }) => {
        const total = worlds.reduce((sum, others) => sum + deepScore(simulate(view, cardsOf(picked), others), view.you), 0);
        return { picked, score: total / worlds.length + score * 0.25 };
    }), random);
}

// ---- 入口 ----

export function chooseCpuCommand(game, seat, profile) {
    const chosen = profile ?? PROFILES[normalizeLevel(game.players[seat].cpuLevel)];
    const view = createGameView(game, seat, { since: game.logTotal });
    return { type: 'program', cards: decideProgram(view, cpuRandom(game, seat), chosen) };
}

// まだ決めていない CPU を1人だけ動かす
export function runCpuStep(game, seat = cpuActors(game)[0], profile) {
    if (game.isOver() || seat === undefined || !game.actors().includes(seat)) return false;
    let command = null;
    try {
        command = chooseCpuCommand(game, seat, profile);
    } catch (error) {
        console.error(error);
    }
    return Boolean((command && game.applyCommand(seat, command)) || game.applyCommand(seat, { type: 'program', cards: [0, 1, 2, 3] }));
}

export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, PROFILES.strong);
}
