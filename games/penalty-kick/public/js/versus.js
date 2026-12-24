/**
 * オンラインの2人戦のルール（DOM に触れない。サーバーと画面が使う）
 * 蹴る人と守る人が同時に選び、両方そろったら結果を決める。選んだコースは、そろうまで本人のビューにだけ入れる
 * 勝ち負けの決め方は game.js と同じ。kicks の by は、先に蹴る側が 'you'、後の側が 'cpu'
 */

import { judge, kickerOf, goalsOf } from './game.js';
import { choose, MISS, saveChance, ZONES, normalizeLevel } from './cpu-player.js';
import { createRandom, hashSeed } from './random.js';

export const sideOf = (match, seat) => (seat === match.first ? 'you' : 'cpu');
export const seatOfSide = (match, side) => (side === 'you' ? match.first : 1 - match.first);
export const kickerSeat = (match) => seatOfSide(match, kickerOf(match));

export function createMatch({ players, seed, first = 0, level = 'normal' }) {
    return {
        players: players.map(p => ({ name: p.name, isCPU: Boolean(p.isCPU) })),
        seed: seed >>> 0, first: first === 1 ? 1 : 0, level: normalizeLevel(level),
        phase: 'play', picks: [null, null], kicks: [], commands: []
    };
}

// n は、何本目を選んだつもりか（届くのが遅れた操作が、次の1本に使われないようにする）
export function pickZone(match, seat, zone, n) {
    if (match.phase !== 'play' || (seat !== 0 && seat !== 1) || n !== match.kicks.length) return false;
    if (!Number.isInteger(zone) || zone < 0 || zone >= ZONES || match.picks[seat] !== null) return false;
    match.picks[seat] = zone;
    match.commands.push([seat, zone]);
    if (match.picks.every(p => p !== null)) resolve(match);
    return true;
}

function resolve(match) {
    const random = createRandom(hashSeed(`${match.seed}:${match.kicks.length}`));
    const by = kickerOf(match);
    const kick = match.picks[seatOfSide(match, by)];
    const dive = match.picks[1 - seatOfSide(match, by)];
    const result = random() < MISS[kick] ? 'miss' : random() < saveChance(kick, dive) ? 'save' : 'goal';
    match.kicks.push({ by, kick, dive, result });
    match.picks = [null, null];
    if (judge(match)) match.phase = 'over';
}

// CPU（抜けた人の代わり）の選び方。蹴り終わった分だけを見る
export function cpuZone(match, seat) {
    const random = createRandom(hashSeed(`${match.seed}:cpu:${seat}:${match.kicks.length}`));
    return choose(match.kicks, seat === kickerSeat(match) ? 'kick' : 'keep', match.level, random, sideOf(match, seat));
}

export function restoreMatch(saved) {
    const match = createMatch(saved);
    for (const [seat, zone] of saved.commands) pickZone(match, seat, zone, match.kicks.length);
    return match;
}

// 勝った席（0・1）、引き分けは 'draw'、まだなら null
export function winnerSeat(match) {
    const winner = judge(match);
    return winner === null || winner === 'draw' ? winner : seatOfSide(match, winner);
}

// seat が null なら観戦者。シードと操作の記録は入れない
export function createView(match, seat) {
    return {
        you: seat,
        players: match.players.map(p => ({ name: p.name, isCPU: p.isCPU })),
        kicker: kickerSeat(match),
        kicks: match.kicks.map(k => ({ seat: seatOfSide(match, k.by), kick: k.kick, dive: k.dive, result: k.result })),
        chosen: match.picks.map(p => p !== null),
        pick: seat === null ? null : match.picks[seat],
        goals: [0, 1].map(s => goalsOf(match, sideOf(match, s))),
        over: match.phase === 'over',
        winner: winnerSeat(match)
    };
}
