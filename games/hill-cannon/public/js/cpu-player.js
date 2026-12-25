/**
 * CPU の撃ち方（DOM に依存しない）
 * - 見えている地形・砲台・今の回の風だけで、角度と力の組を試して、いちばん傷を与える撃ち方を選ぶ
 * - 手元のぶれには、シードと手数と席から作った乱数を使う。試す数は決まっていて、時間では切らない
 * - 強さは、試すこまかさと手元のぶれの大きさで変える
 */
import { fly, blastDamage, carve, heightAt, SHELLS, MIN_ANGLE, MAX_ANGLE, MIN_POWER, MAX_POWER } from './ballistics.js';
import { FALL_FREE } from './game.js';
import { createRandom } from './random.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };
export const normalizeLevel = createNormalizeLevel();

export const PROFILES = {
    easy: { angleStep: 10, powerStep: 10, refine: 0, angleNoise: 9, powerNoise: 9, big: false },
    normal: { angleStep: 10, powerStep: 8, refine: 0, angleNoise: 3.2, powerNoise: 3.2, big: true },
    strong: { angleStep: 5, powerStep: 4, refine: 4, angleNoise: 1.1, powerNoise: 1.1, big: true }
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

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const gauss = (random) => (random() + random() + random() + random() - 2) * 1.7320508;

// 撃った結果の良さ
function evaluate(game, seat, angle, power, weapon) {
    const s = game.state;
    const shell = SHELLS[weapon];
    const { point } = fly(s.heights, s.tanks, seat, angle, power, game.wind);
    if (!point) return -100;
    let value = 0;
    let carved = null;
    let nearest = 2000;
    s.tanks.forEach((t, i) => {
        if (t.hp <= 0) return;
        let damage = blastDamage(t, point, shell);
        if (Math.abs(t.x - point.x) < shell.radius) {
            carved ??= carve(s.heights, point, shell.radius);
            const drop = t.y - Math.round(heightAt(carved, t.x));
            if (drop > FALL_FREE) damage += Math.round((drop - FALL_FREE) / 4);
        }
        const dealt = Math.min(t.hp, damage);
        if (i === seat) value -= dealt * 2 + (dealt >= t.hp ? 200 : 0);
        else {
            value += dealt + (dealt >= t.hp ? 40 : 0) + dealt * (100 - t.hp) / 400;
            nearest = Math.min(nearest, Math.abs(point.x - t.x) + Math.abs(point.y - t.y) / 2);
        }
    });
    // 当たらないときは、近くに落ちるほどよい
    return value > 0 ? value : value - nearest / 40;
}

/** いちばん良い撃ち方を探す */
export function search(game, seat, profile = PROFILES.strong) {
    let best = null;
    const consider = (angle, power, weapon) => {
        const value = evaluate(game, seat, angle, power, weapon);
        if (!best || value > best.value) best = { angle, power, weapon, value };
    };
    for (let angle = 15; angle <= 165; angle += profile.angleStep) {
        for (let power = 20; power <= MAX_POWER; power += profile.powerStep) consider(angle, power, 'normal');
    }
    if (profile.refine) {
        const { angle, power } = best;
        for (let da = -profile.refine; da <= profile.refine; da++) {
            for (let dp = -3; dp <= 3; dp++) consider(clamp(angle + da, MIN_ANGLE, MAX_ANGLE), clamp(power + dp, MIN_POWER, MAX_POWER), 'normal');
        }
    }
    // 大玉は、はっきり得なときだけ使う
    if (profile.big && game.state.tanks[seat].big > 0) {
        const value = evaluate(game, seat, best.angle, best.power, 'big');
        if (value > best.value + 8 && value > 20) best = { ...best, weapon: 'big', value };
    }
    return best;
}

export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    if (!game.actors().includes(seat)) return null;
    const random = cpuRandom(game, seat);
    const shot = search(game, seat, profile);
    return {
        type: 'fire',
        angle: clamp(Math.round(shot.angle + gauss(random) * profile.angleNoise), MIN_ANGLE, MAX_ANGLE),
        power: clamp(Math.round(shot.power + gauss(random) * profile.powerNoise), MIN_POWER, MAX_POWER),
        weapon: shot.weapon
    };
}

export function runCpuStep(game, profile = PROFILES.normal, seat = cpuSeat(game)) {
    if (seat === null || game.isOver() || !game.actors().includes(seat)) return false;
    return game.applyCommand(seat, chooseCpuCommand(game, seat, profile));
}

export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    const { angle, power, weapon } = search(game, seat, PROFILES.normal);
    return { type: 'fire', angle, power, weapon };
}
