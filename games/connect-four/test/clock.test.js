import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import Game from '../public/js/game.js';
import LocalGameController, { loadSavedGame } from '../public/js/game-controller.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import definition from '../server/src/game-definition.js';

const seats = (cpu = [false, false]) => cpu.map((isCPU, i) => ({ name: `P${i}`, isCPU, cpuLevel: isCPU ? 'easy' : null }));
const clock = { main: 180000 };

// 時計が進むところまで進める（駒を並べる時間があるゲームは、CPU に並べさせる）
function ready(game) {
    while (!game.isOver() && game.clockSeat() === null) {
        const level = game.players.map(p => p.isCPU);
        game.players.forEach(p => { p.isCPU = true; });
        runCpuStep(game);
        game.players.forEach((p, i) => { p.isCPU = level[i]; });
    }
    return game;
}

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

    it('指した手の時間を記録して、記録から残りを再現する', () => {
        const game = new Game(seats([true, true]), { clock });
        for (let i = 0; i < 4 && !game.isOver(); i++) runCpuStep(game);
        expect(game.commands.every(c => Number.isInteger(c.ms))).toBe(true);
        const { players, options, commands } = game.persist();
        expect(options.clock).toMatchObject(clock);
        const again = Game.replay(players, options, commands);
        expect(again.clock).toEqual(game.clock);
        expect(again.board).toEqual(game.board);
    });

    it('時間を使い切った側の負けで、記録から再現できる', () => {
        const game = ready(new Game(seats(), { clock }));
        const seat = game.clockSeat();
        expect(game.timeout(seat, clock.main)).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(1 - seat);
        expect(game.actors()).toEqual([]);
        const { players, options, commands } = game.persist();
        expect(Game.replay(players, options, commands).winner).toBe(1 - seat);
    });

    it('持ち時間の項目がない古い保存は、時間なしで読む', () => {
        const old = new Game(seats([true, true]), {});
        for (let i = 0; i < 4 && !old.isOver(); i++) runCpuStep(old);
        const { players, options, commands } = old.persist();
        expect(commands.every(c => c.ms === undefined)).toBe(true);
        const again = Game.replay(players, options, commands);
        expect(again.clockSeat()).toBe(null);
        expect(again.board).toEqual(old.board);
    });

    it('時間が来たら時間切れにして保存し、「続きから」でも時間切れのまま', () => {
        vi.useFakeTimers();
        const first = ready(new Game(seats(), { clock }));
        const { players, options, commands } = first.persist();
        const controller = new LocalGameController({ players, options, commands });
        const seat = controller.game.clockSeat();
        expect(controller.getView().clock.running).toBe(seat);
        vi.advanceTimersByTime(clock.main + 100);
        expect(controller.getView()).toMatchObject({ timedOut: seat, winner: 1 - seat });
        controller.stop();
        const saved = loadSavedGame();
        if (saved) expect(Game.replay(saved.players, saved.options, saved.commands).timedOut).toBe(seat);
    });

    it('オンラインはサーバーの時刻で判定する', () => {
        const { settings } = definition;
        const set = settings.validate({ clock: '3m' }, settings.defaults());
        expect(settings.defaults().clock).toBe('none');
        expect(set.clock).toBe('3m');
        expect(settings.validate({ clock: 'x' }, set).clock).toBe('3m');
        const players = [{ name: 'P0', isCPU: false }, { name: 'P1', isCPU: false }];
        const context = { players, now: 0, firstSeat: 0, random: () => 0.5 };
        const plain = definition.create({ ...context, settings: settings.defaults() });
        expect(definition.deadline(plain)).toBe(null);
        const game = definition.create({ ...context, settings: set, now: 1000 });
        expect(game.clockConfig).toMatchObject(clock);
        ready(game);
        game.turnStartedAt = 1000;
        const restored = definition.restore(definition.persist(game));
        const seat = restored.clockSeat();
        expect(definition.view(restored, 0).clock).toMatchObject({ running: seat, startedAt: 1000 });
        expect(definition.deadline(restored)).toBe(1000 + clock.main);
        definition.onDeadline({ game: restored, now: () => 1000 + clock.main, ignore: () => {} });
        expect(restored).toMatchObject({ winner: 1 - seat, timedOut: seat });
        if (definition.result) expect(definition.result(restored)).toEqual({ winners: [1 - seat] });
    });

    it('協力（席が3つ）では、持ち時間を使わない', () => {
        const three = [...seats(), ...seats([true]).map(p => ({ ...p, name: 'C' }))];
        const game = new Game(three, { coop: true, clock });
        expect(game.clockConfig).toBeUndefined();
        expect(game.persist().options.clock).toBeUndefined();
        const set = definition.settings.validate({ clock: '3m', team: 'coop' }, definition.settings.defaults());
        const online = definition.create({ players: seats(), now: 0, firstSeat: 0, random: () => 0.5, settings: set });
        expect(definition.deadline(online)).toBe(null);
        expect(definition.view(online, 0).clock).toBeUndefined();
    });
});
