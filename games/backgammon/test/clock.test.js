import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import Game from '../public/js/game.js';
import LocalGameController, { loadSavedGame } from '../public/js/game-controller.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import definition from '../server/src/game-definition.js';

const seats = (cpu = [false, false]) => cpu.map((isCPU, i) => ({ name: `P${i}`, isCPU, cpuLevel: isCPU ? 'easy' : null }));
const clock = { main: 180000 };

describe('持ち時間', () => {
    let store;
    beforeEach(() => {
        store = new Map();
        vi.stubGlobal('localStorage', { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) });
    });
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    it('指した手の時間を記録して、記録から再現する', () => {
        const game = new Game(seats([true, true]), { seed: 1, clock });
        for (let i = 0; i < 4 && !game.isOver(); i++) runCpuStep(game);
        expect(game.commands.length).toBeGreaterThan(0);
        expect(game.commands.every(command => Number.isInteger(command.ms))).toBe(true);
        const { players, options, commands } = game.persist();
        expect(options.clock).toMatchObject(clock);
        const again = Game.replay(players, options, commands);
        expect(again.clock).toEqual(game.clock);
    });

    it('時間を使い切った側の負けで、記録から再現できる', () => {
        const game = new Game(seats(), { seed: 1, clock });
        const seat = game.clockSeat();
        expect(game.timeout(seat, clock.main)).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.actors()).toEqual([]);
        const { players, options, commands } = game.persist();
        const again = Game.replay(players, options, commands);
        expect(again.isOver()).toBe(true);
        expect(again.timedOut).toBe(seat);
        expect(definition.view(again, 0).timedOut ?? again.timedOut).toBe(seat);
    });

    it('持ち時間の項目がない古い保存は、時間なしで読む', () => {
        const old = new Game(seats([true, true]), { seed: 1 });
        for (let i = 0; i < 4 && !old.isOver(); i++) runCpuStep(old);
        const { players, options, commands } = old.persist();
        expect(options.clock).toBeUndefined();
        expect(commands.every(command => command.ms === undefined)).toBe(true);
        const again = Game.replay(players, options, commands);
        expect(again.clockSeat()).toBe(null);
        expect(again.persist()).toEqual(old.persist());
    });

    it('時間が来たら時間切れにする（待ったはできない）', () => {
        vi.useFakeTimers();
        const controller = new LocalGameController({ players: seats([false, true]), options: { seed: 1, clock }, level: 'easy' });
        const seat = controller.game.clockSeat();
        expect(controller.getView().clock.running).toBe(seat);
        vi.advanceTimersByTime(clock.main + 100);
        expect(controller.getView()).toMatchObject({ timedOut: seat });
        expect(controller.game.isOver()).toBe(true);
        if (controller.undo) expect(controller.undo()).toBe(false);
        controller.stop();
        const saved = loadSavedGame();
        if (saved) expect(Game.replay(saved.players, saved.options, saved.commands).timedOut).toBe(seat);
    });

    it('オンラインはサーバーの時刻で判定する。項目のない部屋は時間なし', () => {
        const { settings } = definition;
        const set = settings.validate({ clock: '3m' }, settings.defaults());
        expect(settings.defaults().clock).toBe('none');
        expect(set.clock).toBe('3m');
        expect(settings.validate({ clock: 'x' }, set).clock).toBe('3m');
        const old = { ...settings.defaults() };
        delete old.clock;
        expect(settings.validate({}, old).clock).toBe('none');
        const context = { players: [{ name: 'P0', isCPU: false }, { name: 'P1', isCPU: false }], now: 1000, firstSeat: 0, random: () => 0.5 };
        expect(definition.deadline(definition.create({ ...context, settings: settings.defaults() }))).toBe(null);
        const game = definition.create({ ...context, settings: set });
        expect(game.clockConfig).toMatchObject(clock);
        const restored = definition.restore(definition.persist(game));
        const seat = restored.clockSeat();
        expect(definition.view(restored, 0).clock).toMatchObject({ running: seat, startedAt: 1000 });
        expect(definition.deadline(restored)).toBe(1000 + clock.main);
        definition.onDeadline({ game: restored, now: () => 1000 + clock.main, ignore: () => {} });
        expect(restored.isOver()).toBe(true);
        expect(restored.timedOut).toBe(seat);
    });
});

describe('持ち時間とマッチ', () => {
    it('ゲームの間は時計が止まり、残りは次のゲームに持ち越す', () => {
        const game = new Game(seats([true, true]), { seed: 3, matchLength: 3, clock });
        for (let i = 0; i < 2000 && game.state.phase !== 'between' && !game.isOver(); i++) runCpuStep(game);
        if (game.isOver()) return;
        expect(game.clockSeat()).toBe(null);
        const before = structuredClone(game.clock);
        expect(game.applyCommand(0, { type: 'next' }, 60000)).toBe(true);
        expect(game.clock).toEqual(before);
    });
});
