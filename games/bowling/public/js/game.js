/**
 * ボウリングの進行（1〜4人、10 フレーム制）
 * 物理は physics.js、得点の計算は scoring.js。ここでは、席と順番、操作の受け付けと記録、出来事の記録を受け持つ
 * 操作は throw（投げる）の 1 つで、投げ方 { x, angle, power, hook } を持つ。倒れ方は、投げ方・立っているピン・
 * 何投目かから決まる（シード付き）ので、受け付けた操作を commands に記録すれば、Game.replay で同じゲームを再現できる
 * 順番は、1 フレームずつ交代（自分が 1 フレーム投げ終えたら、次の人）
 */

import { progress, scoreGame, patternProgress, scorePatternGame, candleProgress, scoreCandleGame, nineProgress, scoreNineGame, NINE_PINS, RED_SCORE, FRAMES } from './scoring.js';
import { patternMasks } from './patterns.js';
import { simulateThrow, normalizeParams, ALL_STANDING, allOf, RED_PIN, countOf } from './physics.js';
import { createSeed } from './random.js';

export const MIN_PLAYERS = 1;
export const MAX_PLAYERS = 4;
export const MODES = ['standard', 'pattern', 'candlepin', 'ninepin']; // pattern：ピンの並びが変わる「1投勝負」、candlepin：小さい球で3投、ninepin：9本をひし形に
export const normalizeMode = (mode) => (MODES.includes(mode) ? mode : 'standard');
// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { throw: ['x', 'angle', 'power', 'hook'] };
const MAX_EVENTS = 80;

// 投球ごとの乱数の元（ゲームのシードと、何投目かから決める）
export function noiseFor(seed, index) {
    let h = (seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ index, 0x85EBCA6B) >>> 0;
    h = (h ^ (h >>> 13)) >>> 0;
    h = Math.imul(h, 0xC2B2AE35) >>> 0;
    return (h ^ (h >>> 16)) >>> 0;
}

export default class Game {
    // players: [{ name, isCPU }]（1〜4人）、options: { seed, mode }（mode がなければ、ふつうのボウリング）
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error('1〜4人で遊びます');
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.mode = normalizeMode(options.mode);
        // ふつうのボウリングの記録の形は、前のまま
        this.options = this.mode === 'standard' ? { seed } : { seed, mode: this.mode };
        this.patterns = this.mode === 'pattern' ? patternMasks(seed) : null;
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU }));
        this.rolls = this.players.map(() => []);   // 席ごとの、投球ごとに倒した本数
        this.standing = this.rackOf(0);            // 今、立っているピン（ビット）
        this.wood = [];                            // キャンドルピン：レーンに残った倒れたピン [番号, x, y, 向き]
        this.state = { current: 0, result: null };
        this.commands = [];
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
    }

    get current() {
        return this.isOver() ? null : this.state.current;
    }

    get phase() {
        return this.isOver() ? 'end' : 'throw';
    }

    isOver() {
        return !!this.state.result;
    }

    get winners() {
        return this.state.result ? this.state.result.winners : [];
    }

    actors() {
        return this.isOver() ? [] : [this.state.current];
    }

    // 今できる操作（投げるだけ）
    legalActions() {
        return this.isOver() ? [] : [{ type: 'throw' }];
    }

    // 席 seat の、次の 1 投の局面
    progressOf(seat) {
        if (this.patterns) return patternProgress(this.rolls[seat]);
        if (this.mode === 'ninepin') return nineProgress(this.rolls[seat]);
        return this.mode === 'candlepin' ? candleProgress(this.rolls[seat]) : progress(this.rolls[seat]);
    }

    scoreOf(seat) {
        if (this.patterns) return scorePatternGame(this.rolls[seat], this.patterns.map(countOf));
        if (this.mode === 'ninepin') return scoreNineGame(this.rolls[seat]);
        return this.mode === 'candlepin' ? scoreCandleGame(this.rolls[seat]) : scoreGame(this.rolls[seat]);
    }

    // ピンを全部立てたときの印
    get fullRack() {
        return allOf(this.mode === 'ninepin' ? 'nine' : 'ten');
    }

    // frame の最初に置くピン
    rackOf(frame) {
        return this.patterns ? this.patterns[frame] : this.fullRack;
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false（状態は変えない）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.isOver()) return this.fail('ゲームは終わっています');
        if (!Number.isInteger(playerId) || playerId < 0 || playerId >= this.players.length) return this.fail('席が正しくありません');
        if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('操作が正しくありません');
        if (playerId !== this.state.current) return this.fail('あなたの番ではありません');
        for (const key of COMMAND_FIELDS.throw) {
            if (command[key] !== undefined && !Number.isFinite(command[key])) return this.fail('投げ方が正しくありません');
        }
        return this.throwBall(playerId, normalizeParams(command));
    }

    throwBall(seat, params) {
        const before = this.progressOf(seat);
        const standing = this.standing;
        const noise = noiseFor(this.options.seed, this.commands.length);
        const candle = this.mode === 'candlepin';
        const wood = this.wood;
        const nine = this.mode === 'ninepin';
        const result = simulateThrow({ standing, params, noise, ...(candle ? { kind: 'candle', wood } : {}), ...(nine ? { kind: 'nine' } : {}) });
        this.commands.push({ playerId: seat, command: { type: 'throw', ...params } });
        // ナインピンは、赤いピンだけを残したら、そのフレームが 12 点になる分を記録する
        const red = nine && (standing & ~result.down) === (1 << RED_PIN);
        const points = red ? RED_SCORE - (NINE_PINS - countOf(standing)) : result.count;
        this.rolls[seat].push(points);
        const rackBall = before.rackBall ?? (before.fresh ? 0 : 1);
        const ringer = red ? RED_SCORE : nine && result.down === standing ? NINE_PINS : 0;
        const strike = !nine && rackBall === 0 && standing === ALL_STANDING && result.count === 10;
        // キャンドルピンの 3 投目で倒しきっても、スペアではない
        const spare = !nine && !strike && result.down === standing && (rackBall === 1 || (!candle && standing !== ALL_STANDING));
        this.emit({
            type: 'throw', seat, frame: before.frame, roll: before.roll, params, standing, noise,
            down: result.down, count: result.count, gutter: result.gutter, strike, spare,
            ...(this.patterns ? { clear: result.down === standing } : {}),
            ...(candle ? { wood: wood.map(w => w.slice()) } : {}),
            ...(nine ? { kind: 'nine', ringer } : {})
        });
        this.standing = standing & ~result.down;
        // 次の 1 投：ピンを立て直すか、番を移すか
        const after = this.progressOf(seat);
        if (candle) this.wood = result.wood;
        if (after.fresh && !this.patterns) {
            this.standing = this.fullRack;
            this.wood = [];
        }
        if (after.done || after.roll === 0) this.passTurn(seat);
        return true;
    }

    // 次に投げる人へ移す。全員が投げ終えていたら、ゲームを終える
    passTurn(from) {
        const n = this.players.length;
        for (let k = 1; k <= n; k++) {
            const seat = (from + k) % n;
            const next = this.progressOf(seat);
            if (!next.done) {
                this.state.current = seat;
                this.standing = this.rackOf(next.frame);
                this.wood = [];
                return;
            }
        }
        const totals = this.players.map((_, seat) => this.scoreOf(seat).total);
        const best = Math.max(...totals);
        const winners = totals.flatMap((t, seat) => (t === best ? [seat] : []));
        this.state.result = { totals, winners };
        this.standing = this.fullRack;
        this.wood = [];
        this.emit({ type: 'end', totals, winners });
    }

    // ---- 道具 ----

    emit(event) {
        this.events.push({ seq: ++this.eventSeq, ...event });
        if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS);
    }

    fail(message) {
        this.lastError = message;
        return false;
    }

    persist() {
        return {
            players: this.players.map(p => ({ name: p.name, isCPU: p.isCPU })),
            options: structuredClone(this.options),
            commands: structuredClone(this.commands)
        };
    }

    static replay(players, options, commands) {
        const game = new Game(players, options);
        commands.forEach(({ playerId, command }, index) => {
            if (!game.applyCommand(playerId, command)) {
                throw new Error(`操作 ${index} を再現できませんでした: ${game.lastError}`);
            }
        });
        return game;
    }
}

// 履歴・知らせの文
export function eventText(event, nameOf) {
    switch (event.type) {
        case 'throw': {
            const single = event.clear !== undefined; // 1投勝負
            const where = single ? `${event.frame + 1}投目` : `${event.frame + 1}フレーム${event.roll + 1}投目`;
            const what = event.ringer === 12 ? '赤いピンだけ残し（12点）' : event.ringer ? '9本全部' : event.clear ? `全部倒した（${event.count}本）` : event.strike ? 'ストライク' : event.spare ? `スペア（${event.count}本）`
                : event.gutter ? 'ガター' : event.count === 0 ? '0本' : `${event.count}本`;
            return `${nameOf(event.seat)}　${where}　${what}`;
        }
        case 'end': {
            const names = event.winners.map(nameOf).join('・');
            if (event.winners.length === 1) return `${names}の勝ち`;
            return event.winners.length === event.totals.length ? `引き分け（${names}）` : `${names}が同点で1位`;
        }
        default: return null;
    }
}

export { FRAMES, countOf };
