import { describe, it, expect, vi, afterEach } from 'vitest';
import { withClock, withClockController, withClockDefinition, CPU_HURRY_MS } from '../src/clock-kit.js';

// 交互に指すだけのゲーム。3手で終わる
class Base {
    constructor(players, options = {}) {
        this.options = { ...options };
        this.players = players.map((p, id) => ({ id, name: `P${id}`, isCPU: !!p.isCPU, cpuLevel: p.cpuLevel ?? null }));
        this.current = 0;
        this.phase = 'play';
        this.winner = null;
        this.winReason = null;
        this.commands = [];
        this.events = [];
    }
    isOver() { return this.phase === 'end'; }
    actors() { return this.isOver() ? [] : [this.current]; }
    applyCommand(seat, command) {
        if (this.isOver() || seat !== this.current || command.type !== 'move') return false;
        this.commands.push({ playerId: seat, command });
        if (!command.again) this.current = 1 - this.current;
        if (this.commands.length >= 9) { this.phase = 'end'; this.winner = seat; }
        return true;
    }
    pushEvent(event) { this.events.push(event); }
    persist() {
        return { players: this.players.map(p => ({ name: p.name, isCPU: p.isCPU, cpuLevel: p.cpuLevel })), options: { ...this.options }, commands: structuredClone(this.commands) };
    }
}
const Game = withClock(Base, { timeoutFields: () => ({ winLine: [] }) });
const two = [{}, {}];
const move = { type: 'move' };

const running = (options, start = 1000) => {
    let now = start;
    const game = new Game(two, options);
    if (game.clockConfig) {
        game.turnStartedAt = now;
        game.timeNow = () => now;
    }
    return { game, pass: (ms) => { now += ms; }, now: () => now };
};

afterEach(() => vi.useRealTimers());

describe('withClock', () => {
    it('時計なしは元と同じで、項目を足さない', () => {
        const game = new Game(two, {});
        expect(game.applyCommand(0, move)).toBe(true);
        expect(game.persist()).toEqual({ players: expect.any(Array), options: {}, commands: [{ playerId: 0, command: move }] });
        expect('clock' in game).toBe(false);
        expect(game.clockSeat()).toBe(null);
        expect(Game.replay(two, {}, game.persist().commands).current).toBe(1);
    });

    it('かかった時間を引き、加算は手番が移ったときだけ', () => {
        const { game, pass } = running({ clock: { main: 60000, increment: 2000 } });
        pass(10000);
        game.applyCommand(0, { type: 'move', again: true });
        expect(game.clock[0].main).toBe(50000);
        pass(10000);
        game.applyCommand(0, move);
        expect(game.clock[0].main).toBe(42000);
        expect(game.commands.map(c => c.ms)).toEqual([10000, 10000]);
    });

    it('時間を使い切ったら負け。記録から再現でき、項目を足す', () => {
        const { game, pass } = running({ clock: { main: 5000 } });
        pass(5000);
        expect(game.applyCommand(0, move)).toBe(false);
        expect(game.timeout(1, 5000)).toBe(false);
        expect(game.timeout(0, 5000)).toBe(true);
        expect(game).toMatchObject({ phase: 'end', winner: 1, winReason: 'timeout', timedOut: 0, winLine: [] });
        const data = game.persist();
        expect(data.options.clock).toMatchObject({ main: 5000 });
        const again = Game.replay(two, data.options, data.commands);
        expect(again).toMatchObject({ phase: 'end', winner: 1, timedOut: 0 });
    });

    it('残りが少ない CPU は「やさしい」で指すが、保存には選んだ強さを残す', () => {
        let now = 0;
        const game = new Game([{ isCPU: true, cpuLevel: 'strong' }, {}], { clock: { main: 60000 } });
        game.turnStartedAt = 0;
        game.timeNow = () => now;
        expect(game.players[0].cpuLevel).toBe('strong');
        now = 60000 - CPU_HURRY_MS + 1;
        expect(game.players[0].cpuLevel).toBe('easy');
        expect(game.persist().players[0].cpuLevel).toBe('strong');
    });
});

describe('withClockController', () => {
    class Controller {
        constructor(setup, listeners = {}) {
            this.listeners = listeners;
            this.game = new Game(setup.players, setup.options);
        }
        getView() { return {}; }
        send(command) {
            const ok = this.game.applyCommand(this.game.current, command);
            if (ok) this.afterChange();
            return ok;
        }
        afterChange() { this.listeners.onUpdate?.(); }
        stop() {}
    }
    const Clocked = withClockController(Controller);

    it('時間切れで終わった対局は、待ったを使えない', () => {
        vi.useFakeTimers();
        class Undoable extends Controller {
            getView() { return { canUndo: true }; }
            undo() { return true; }
        }
        const c = new (withClockController(Undoable))({ players: [{}, { isCPU: true }], options: { clock: { main: 10000 } } });
        expect(c.getView().canUndo).toBe(true);
        expect(c.undo()).toBe(true);
        vi.advanceTimersByTime(10100);
        expect(c.getView().canUndo).toBe(false);
        expect(c.undo()).toBe(false);
        expect('undo' in Clocked.prototype).toBe(false);
    });

    it('時間が来たら時間切れにする。CPU 戦では隠れている間は止める', () => {
        vi.useFakeTimers();
        const c = new Clocked({ players: [{}, { isCPU: true }], options: { clock: { main: 10000 } } });
        vi.advanceTimersByTime(4000);
        c.pause();
        expect(c.getView().clockPaused).toBe(true);
        vi.advanceTimersByTime(60000);
        expect(c.game.isOver()).toBe(false);
        c.resume();
        vi.advanceTimersByTime(6100);
        expect(c.game).toMatchObject({ phase: 'end', timedOut: 0 });
        expect(c.getView().timedOut).toBe(0);
    });

    // hive・abalone・quoridor・santorini の形（自分の pause() の中で stop() を呼ぶ）
    class Stopping extends Controller {
        pause() { this.stop(); }
        resume() {}
    }
    const ClockedStopping = withClockController(Stopping);

    it('pause() の中で stop() を呼ぶコントローラーでも、戻ったあとに時間切れになる', () => {
        vi.useFakeTimers();
        const c = new ClockedStopping({ players: [{}, { isCPU: true }], options: { clock: { main: 10000 } } });
        vi.advanceTimersByTime(4000);
        c.pause();
        vi.advanceTimersByTime(60000);
        expect(c.game.isOver()).toBe(false);
        c.resume();
        vi.advanceTimersByTime(6100);
        expect(c.game).toMatchObject({ phase: 'end', timedOut: 0 });
    });

    it('2人で遊ぶときは、隠れている間も時計が進む。終えたあとは時間切れにしない', () => {
        vi.useFakeTimers();
        const c = new ClockedStopping({ players: two, options: { clock: { main: 10000 } } });
        c.pause();
        vi.advanceTimersByTime(10100);
        expect(c.game).toMatchObject({ phase: 'end', timedOut: 0 });
        const ended = new ClockedStopping({ players: two, options: { clock: { main: 10000 } } });
        ended.stop();
        vi.advanceTimersByTime(60000);
        expect(ended.game.isOver()).toBe(false);
    });

    it('時計なしのビューは元のまま', () => {
        const c = new Clocked({ players: two, options: {} });
        expect(c.send(move)).toBe(true);
        expect(c.getView()).toEqual({});
    });
});

describe('withClockDefinition', () => {
    const definition = withClockDefinition({
        create: ({ players }) => new Game(players, {}),
        persist: (game) => game.persist(),
        restore: (saved) => Game.replay(saved.players, saved.options, saved.commands),
        view: () => ({}),
        actions: { command: ({ game, seat, message }) => { game.applyCommand(seat, message.command); } }
    });
    const context = (game, time, extra = {}) => ({ game, now: () => time, ignore: () => 'ignored', ...extra });
    const create = (clock) => definition.create({ players: two, settings: { clock }, now: 1000 });

    it('設定を検証する', () => {
        expect(definition.settings.defaults()).toEqual({ clock: 'none' });
        expect(definition.settings.validate({ clock: '3m' }, { clock: 'none' }).clock).toBe('3m');
        expect(definition.settings.validate({ clock: 'x' }, { clock: '5m' }).clock).toBe('5m');
    });

    it('サーバーの時刻で時間を引き、復元しても続く', () => {
        const game = create('3m');
        definition.actions.command(context(game, 4000, { seat: 0, message: { command: move } }));
        expect(game.clock[0].main).toBe(177000);
        expect(definition.deadline(game)).toBe(4000 + 180000);
        const again = definition.restore(definition.persist(game));
        expect(again.turnStartedAt).toBe(4000);
        expect(definition.view(again).clock).toMatchObject({ running: 1, startedAt: 4000 });
    });

    it('期限を過ぎていたら時間切れ。時計なしは何もしない', () => {
        const game = create('3m');
        expect(definition.onDeadline(context(game, 2000))).toBe('ignored');
        definition.onDeadline(context(game, 1000 + 180000));
        expect(game).toMatchObject({ phase: 'end', timedOut: 0 });
        const plain = create('none');
        expect(definition.deadline(plain)).toBe(null);
        expect(definition.persist(plain)).not.toHaveProperty('turnStartedAt');
        expect(definition.view(plain)).toEqual({});
    });
});
