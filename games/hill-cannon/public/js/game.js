/**
 * 丘ごえ砲台の進行（2〜4人）
 * - 番の人は、角度と力と弾を決めて1発撃つ。当たった所は丸く削れ、近くの砲台は傷を受ける
 * - 足もとが削れて高く落ちた砲台も、傷を受ける
 * - 風は回（全員が1発ずつ）ごとに変わる
 * - 最後まで残った人の勝ち。全員が12発撃ったら、体力の多い人の勝ち
 */
import BaseGame from './core.js';
import { createRandom } from './random.js';
import { createField, fly, blastDamage, carve, heightAt, SHELLS, MIN_ANGLE, MAX_ANGLE, MIN_POWER, MAX_POWER } from './ballistics.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const MAX_ROUNDS = 12;
export const MAX_HP = 100;
export const BIG_SHELLS = 2;
export const MAX_WIND = 10;
export const FALL_FREE = 24;
export const COMMAND_FIELDS = { fire: ['angle', 'power', 'weapon'] };

// 回ごとの風。先の回の風はビューに出さない
export function windOf(seed, round) {
    const random = createRandom((Math.imul(seed ^ 0x57494E44, 0x85EBCA6B) ^ Math.imul(round, 0x27D4EB2F)) >>> 0);
    return Math.floor(random() * (MAX_WIND * 2 + 1)) - MAX_WIND;
}

const inRange = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;

export default class Game extends BaseGame {
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error('2〜4人で遊びます');
        super(players, options.seed);
        this.options = { seed: this.seed };
        const random = createRandom(this.seed);
        const field = createField(random, players.length);
        const first = Math.floor(random() * players.length);
        this.state = {
            first, turn: first, round: 1, heights: field.heights,
            tanks: field.tanks.map(t => ({ ...t, hp: MAX_HP, big: BIG_SHELLS })), result: null
        };
    }

    get current() {
        return this.isOver() ? null : this.state.turn;
    }

    get wind() {
        return windOf(this.seed, this.state.round);
    }

    alive() {
        return this.state.tanks.map((t, seat) => (t.hp > 0 ? seat : -1)).filter(seat => seat >= 0);
    }

    legalActions() {
        return this.isOver() ? [] : [{ type: 'fire', angle: 90, power: 50, weapon: 'normal' }];
    }

    apply(seat, command) {
        if (command.type !== 'fire') return '操作が正しくありません';
        const { angle, power } = command;
        const weapon = command.weapon ?? 'normal';
        if (!inRange(angle, MIN_ANGLE, MAX_ANGLE)) return '角度が正しくありません';
        if (!inRange(power, MIN_POWER, MAX_POWER)) return '力が正しくありません';
        if (!Object.hasOwn(SHELLS, weapon)) return '弾が正しくありません';
        const s = this.state;
        if (weapon === 'big' && s.tanks[seat].big <= 0) return '大玉はもうありません';

        const shell = SHELLS[weapon];
        const wind = this.wind;
        const aliveBefore = this.alive();
        const before = { heights: s.heights, tanks: s.tanks.map(({ x, y, hp }) => ({ x, y, hp })) };
        const { point } = fly(s.heights, s.tanks, seat, angle, power, wind);
        const damage = s.tanks.map(t => blastDamage(t, point, shell));
        if (weapon === 'big') s.tanks[seat].big--;
        if (point) {
            s.heights = carve(s.heights, point, shell.radius);
            s.tanks.forEach((t, i) => {
                const y = Math.round(heightAt(s.heights, t.x));
                if (t.hp > 0 && t.y - y > FALL_FREE) damage[i] += Math.round((t.y - y - FALL_FREE) / 4);
                t.y = y;
            });
        }
        s.tanks.forEach((t, i) => { t.hp = Math.max(0, t.hp - damage[i]); });
        this.emit({ type: 'shot', seat, round: s.round, angle, power, weapon, wind, before, point, damage });

        const alive = this.alive();
        if (alive.length <= 1) {
            // 全員が同時に倒れたら、撃った人のほかの勝ち
            this.finish(alive.length ? alive : aliveBefore.filter(i => i !== seat));
        } else {
            this.advance();
        }
        return { type: 'fire', angle, power, weapon };
    }

    // 次の残っている人へ。ひと回りしたら次の回
    advance() {
        const s = this.state;
        const n = this.players.length;
        const order = (i) => (i - s.first + n) % n;
        let next = s.turn;
        do next = (next + 1) % n; while (s.tanks[next].hp <= 0);
        if (order(next) <= order(s.turn)) {
            if (s.round >= MAX_ROUNDS) {
                const best = Math.max(...s.tanks.map(t => t.hp));
                this.finish(this.alive().filter(i => s.tanks[i].hp === best));
                return;
            }
            s.round++;
        }
        s.turn = next;
    }

    finish(winners) {
        this.state.result = { winners };
        this.emit({ type: 'over', winners });
    }
}

export function shotText(e, names) {
    const hits = e.damage.map((d, i) => (d > 0 ? `${names[i]}に${d}` : '')).filter(Boolean);
    if (hits.length) return `${hits.join('・')}の傷`;
    return e.point ? 'はずれ' : '弾は場外へ';
}

export function eventText(e, names) {
    if (e.type === 'shot') return `${e.round}回 ${names[e.seat]}（角度${e.angle}・力${e.power}${e.weapon === 'big' ? '・大玉' : ''}）${shotText(e, names)}`;
    return '';
}
