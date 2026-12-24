/**
 * オンライン対戦（2〜4人）のルール（DOM に触れない。サーバーと画面が使う）
 * 1本ずつ順番に放つ。同じ回の風と照準のゆれは全員に同じで、射る順は回ごとに1人ずつずれる
 * 9本の合計が同じ人がいれば、その人たちだけが勝ちの1本を射ち、中心に近い人が勝つ
 */

import { conditions, landing, validShot, arrowAt, driftOf, distanceOf, TOTAL, MAX_EXTRA } from './game.js';
import { cpuShot, normalizeLevel } from './cpu-player.js';
import { createRandom, hashSeed } from './random.js';

// その回の条件。放つ前の state と同じ形（game.js の driftOf・swayAt・landing に渡せる）
export const fieldOf = (level, round, wind, phases) => ({ level, wind, phases, shots: { length: round } });

export function fieldAt(match, round) {
    const c = conditions(match.level, createRandom(hashSeed(`${match.seed}:${round}`)));
    return fieldOf(match.level, round, c.wind, c.phases);
}

function orderOf(match, seats) {
    const n = match.players.length;
    const start = (match.first + match.round) % n;
    return [...seats].sort((a, b) => (a - start + n) % n - (b - start + n) % n);
}

export function createMatch({ players, seed, first = 0, level = 'normal' }) {
    const match = {
        players: players.map(p => ({ name: p.name, isCPU: Boolean(p.isCPU) })),
        seed: seed >>> 0, first: first % players.length, level: normalizeLevel(level),
        phase: 'play', round: 0, queue: [], arrows: [], commands: [], winners: []
    };
    match.queue = orderOf(match, match.players.map((_, seat) => seat));
    return match;
}

export const turnOf = (match) => (match.phase === 'play' ? match.queue[0] : null);

export const totalOf = (match, seat) => match.arrows
    .filter(a => a.seat === seat && a.round < TOTAL)
    .reduce((n, a) => n + a.score, 0);

function add(match, arrow, wind, command) {
    const seat = turnOf(match);
    match.arrows.push({ seat, round: match.round, wind, ...arrow });
    match.commands.push(command);
    match.queue.shift();
    if (!match.queue.length) endRound(match);
}

function endRound(match) {
    const all = match.players.map((_, seat) => seat);
    let next = all;
    if (match.round >= TOTAL - 1) {
        const last = match.arrows.filter(a => a.round === match.round);
        const value = match.round === TOTAL - 1 ? (seat) => totalOf(match, seat) : (seat) => -last.find(a => a.seat === seat).d;
        const seats = match.round === TOTAL - 1 ? all : last.map(a => a.seat);
        const top = Math.max(...seats.map(value));
        next = seats.filter(seat => value(seat) === top).sort((a, b) => a - b);
        if (next.length === 1 || match.round >= TOTAL + MAX_EXTRA - 1) {
            match.winners = next;
            match.phase = 'over';
            return;
        }
    }
    match.round++;
    match.queue = orderOf(match, next);
}

// n は、何本目を射ったつもりか（届くのが遅れた操作を、次の番に使わない）
export function shoot(match, seat, command) {
    if (seat !== turnOf(match) || command.n !== match.arrows.length || !validShot(command)) return false;
    const { x, y, t } = command;
    const field = fieldAt(match, match.round);
    add(match, landing(field, { x, y, t }), field.wind, [x, y, t]);
    return true;
}

// CPU（足りない席と、抜けた人の席）の1本
export function cpuShoot(match) {
    if (match.phase !== 'play') return false;
    const field = fieldAt(match, match.round);
    const distance = distanceOf(match.round);
    const random = createRandom(hashSeed(`${match.seed}:cpu:${match.arrows.length}`));
    const at = cpuShot(match.level, { drift: driftOf(field), drop: distance.drop, radius: distance.radius }, random);
    add(match, arrowAt(at.x, at.y, distance.radius), field.wind, []);
    return true;
}

export function restoreMatch(saved) {
    const match = createMatch(saved);
    for (const [x, y, t] of saved.commands) {
        if (x === undefined) cpuShoot(match);
        else shoot(match, turnOf(match), { x, y, t, n: match.arrows.length });
    }
    return match;
}

// seat が null なら観戦者。シードと操作の記録、先の回の風は入れない
export function createView(match, seat) {
    const field = match.phase === 'play' ? fieldAt(match, match.round) : null;
    return {
        you: seat,
        level: match.level,
        players: match.players.map((p, i) => ({ name: p.name, isCPU: p.isCPU, total: totalOf(match, i) })),
        turn: turnOf(match),
        round: match.round,
        wind: field?.wind ?? null,
        phases: field?.phases ?? null,
        arrows: match.arrows.map(a => ({ ...a, wind: { ...a.wind } })),
        over: match.phase === 'over',
        winners: [...match.winners]
    };
}
