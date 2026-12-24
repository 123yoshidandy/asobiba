/**
 * 対局の進行（DOM に依存しない。ブラウザ・テスト・オンライン対戦のサーバーで共通）
 * コースと動き方の決まりは rules.js。ここは番の順・休み・ゴールと順位・記録を受け持つ
 * 受け付けた操作を commands に記録し、Game.replay で同じ対局を再現する（コースは種から決まる）
 */

import { createTrack, moveResult, crossing, startY, startColumns, roadDistance, ACCELS, COMMAND_FIELDS, LENGTH_CHOICES, MAX_CARS } from './rules.js';
import { createSeed } from './random.js';

export const MIN_PLAYERS = 1;
export const MAX_PLAYERS = MAX_CARS;
export const MAX_ROUNDS = 80;
const MAX_LOGS = 500;
const MAX_EVENTS = 150;

export { COMMAND_FIELDS };

class Game {
    // players: [{ name, isCPU, cpuLevel }]、options: { seed, length, firstSeat }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        const length = LENGTH_CHOICES.includes(options.length) ? options.length : 'standard';
        this.options = { ...options, seed, length };
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, cpuLevel: p.cpuLevel ?? null }));
        this.firstSeat = Number.isInteger(options.firstSeat) && options.firstSeat > 0 && options.firstSeat < players.length ? options.firstSeat : 0;
        this.track = createTrack(seed, length);
        const columns = startColumns(players.length);
        this.cars = this.players.map((p) => {
            // 先に走る人から、左に並ぶ
            const x = columns[(p.id - this.firstSeat + players.length) % players.length];
            const y = startY(this.track);
            return { x, y, vx: 0, vy: 0, rest: 0, done: null, trail: [[x, y]] };
        });
        this.current = this.firstSeat;
        this.round = 1;
        this.phase = 'play';        // play・end
        this.winners = [];
        this.reason = null;
        this.ply = 0;
        this.lastMove = null;       // { seat, command, kind }
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
    }

    isOver() {
        return this.phase === 'end';
    }

    get winner() {
        return this.winners.length === 1 ? this.winners[0] : null;
    }

    actors() {
        return this.isOver() ? [] : [this.current];
    }

    // ほかの走っている車
    othersOf(seat) {
        return this.cars.filter((car, i) => i !== seat && !car.done);
    }

    // 次の手の9通りと、それぞれの行き先
    legal(seat = this.current) {
        if (this.isOver() || seat !== this.current) return [];
        const others = this.othersOf(seat);
        return ACCELS.map(([ax, ay]) => ({ type: 'move', ax, ay, ...moveResult(this.track, this.cars[seat], ax, ay, others) }));
    }

    applyCommand(seat, command) {
        this.lastError = null;
        if (this.isOver()) return this.fail('ゲームは終わっています');
        if (seat !== this.current) return this.fail('今はあなたの番ではありません');
        if (command?.type !== 'move' || ![-1, 0, 1].includes(command.ax) || ![-1, 0, 1].includes(command.ay)) return this.fail('操作が正しくありません');
        const { ax, ay } = command;
        const car = this.cars[seat];
        const name = this.players[seat].name;
        const from = [car.x, car.y];
        const result = moveResult(this.track, car, ax, ay, this.othersOf(seat));
        const record = { type: 'move', ax, ay };
        if (result.kind === 'ok' || result.kind === 'goal') {
            Object.assign(car, { x: result.x, y: result.y, vx: result.vx, vy: result.vy });
            car.trail.push([result.x, result.y]);
            if (result.kind === 'goal') {
                car.done = { round: this.round, t: crossing(from[1], result.vy) };
                this.log(`${name}：${this.round}手でゴール！`);
            } else this.log(`${name}：速さ 横${Math.abs(result.vx)}・縦${Math.abs(result.vy)}`);
        } else {
            Object.assign(car, { vx: 0, vy: 0, rest: result.rest });
            this.log(`${name}：${result.kind === 'car' ? 'ほかの車にぶつかる' : 'コースの外'}。${result.rest}回休み`);
        }
        this.ply++;
        this.commands.push({ playerId: seat, command: record });
        this.lastMove = { seat, command: { ...record }, kind: result.kind, from };
        this.pushEvent({ type: 'act', seat, kind: result.kind });
        this.advance();
        return true;
    }

    // 次に走る人へ。周の終わりに、ゴールした人がいれば終わり
    advance() {
        const n = this.players.length;
        let seat = this.current;
        for (;;) {
            seat = (seat + 1) % n;
            if (seat === this.firstSeat) {
                const arrived = this.cars.map((c, i) => [c, i]).filter(([c]) => c.done);
                if (arrived.length) return this.finishGoal(arrived);
                if (this.round >= MAX_ROUNDS) return this.finishLimit();
                this.round++;
            }
            const car = this.cars[seat];
            if (car.done) continue;
            if (car.rest > 0) {
                car.rest--;
                continue;
            }
            this.current = seat;
            return undefined;
        }
    }

    finishGoal(arrived) {
        // 同じ周では、手の中で早くゴール線を越えた人が勝ち
        const best = Math.min(...arrived.map(([c]) => c.done.t));
        this.finish(arrived.filter(([c]) => c.done.t === best).map(([, i]) => i), 'goal');
    }

    finishLimit() {
        const left = this.cars.map(c => roadDistance(this.track, c.x, c.y));
        const best = Math.min(...left);
        this.finish(this.players.length === 1 ? [] : left.flatMap((d, i) => (d === best ? [i] : [])), 'limit');
    }

    finish(winners, reason) {
        this.phase = 'end';
        this.winners = winners;
        this.reason = reason;
        this.log(winners.length ? `終わり：${winners.map(i => this.players[i].name).join('・')}の勝ち` : '終わり');
        this.pushEvent({ type: 'end', winners: [...winners], reason });
    }

    get logTotal() {
        return this.logDropped + this.logs.length;
    }

    log(text) {
        this.logs.push(text);
        if (this.logs.length > MAX_LOGS) this.logDropped += this.logs.splice(0, this.logs.length - MAX_LOGS).length;
    }

    pushEvent(event) {
        this.events.push({ ...event, seq: ++this.eventSeq });
        if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS);
    }

    fail(message) {
        this.lastError = message;
        return false;
    }

    persist() {
        return {
            players: this.players.map(p => ({ name: p.name, isCPU: p.isCPU, cpuLevel: p.cpuLevel })),
            options: { ...this.options },
            commands: structuredClone(this.commands)
        };
    }

    static replay(players, options, commands) {
        const game = new Game(players, options);
        commands.forEach(({ playerId, command }, index) => {
            if (!game.applyCommand(playerId, command)) throw new Error(`操作 ${index} を再現できませんでした: ${game.lastError}`);
        });
        return game;
    }
}

export default Game;
