import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import Game from '../public/js/game.js';
import LocalGameController, { loadSavedGame } from '../public/js/game-controller.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { replayViews } from '../public/js/review-kit.js';
import definition from '../server/src/game-definition.js';

const seats = (cpu = [false, false]) => cpu.map((isCPU, i) => ({ name: `P${i}`, isCPU, cpuLevel: isCPU ? 'easy' : null }));
const clock = { main: 180000 };
// 2人とも並べ終える（時計は、ここから動く）
const ready = (game) => {
    [0, 1].forEach(seat => game.applyCommand(seat, { type: 'setup', good: [4, 5, 6, 7] }));
    return game;
};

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
        const game = ready(new Game(seats([true, true]), { seed: 3, clock }));
        for (let i = 0; i < 4 && !game.isOver(); i++) runCpuStep(game);
        expect(game.commands.length).toBeGreaterThan(0);
        expect(game.commands.every(command => Number.isInteger(command.ms))).toBe(true);
        const { players, options, commands } = game.persist();
        expect(options.clock).toMatchObject(clock);
        expect(Game.replay(players, options, commands).clock).toEqual(game.clock);
    });

    it('時間を使い切った側の負けで、記録と見返しから再現できる', () => {
        const game = ready(new Game(seats(), { seed: 3, clock }));
        const seat = game.clockSeat();
        expect(game.timeout(seat, clock.main)).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(1 - seat);
        expect(game.reason).toBe('timeout');
        expect(game.logs.at(-1)).toContain('時間切れ');
        const { players, options, commands } = game.persist();
        const again = Game.replay(players, options, commands);
        expect(again.timedOut).toBe(seat);
        expect(definition.view(again, 0).timedOut).toBe(seat);
        expect(replayViews(Game, game.persist(), g => createGameView(g, null)).at(-1).over).toBe(true);
    });

    it('持ち時間の項目がない古い保存は、時間なしで読む', () => {
        const old = ready(new Game(seats([true, true]), { seed: 3 }));
        for (let i = 0; i < 4 && !old.isOver(); i++) runCpuStep(old);
        const { players, options, commands } = old.persist();
        expect(options.clock).toBeUndefined();
        expect(commands.every(command => command.ms === undefined)).toBe(true);
        const again = Game.replay(players, options, commands);
        expect(again.clockSeat()).toBe(null);
        expect(again.persist()).toEqual(old.persist());
    });

    it('時間が来たら時間切れにする', () => {
        vi.useFakeTimers();
        const controller = new LocalGameController({ players: seats(), options: { seed: 3, clock } });
        ready(controller.game);
        controller.afterChange();
        const seat = controller.game.clockSeat();
        expect(controller.getView().clock.running).toBe(seat);
        vi.advanceTimersByTime(clock.main + 100);
        expect(controller.getView()).toMatchObject({ timedOut: seat, over: true });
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
        expect(definition.deadline(game)).toBe(null);   // 並べる間は、時計が動かない
        ready(game);
        game.turnStartedAt = 1000;
        const restored = definition.restore(definition.persist(game));
        const seat = restored.clockSeat();
        expect(definition.view(restored, 0).clock).toMatchObject({ running: seat, startedAt: 1000 });
        expect(definition.deadline(restored)).toBe(1000 + clock.main);
        definition.onDeadline({ game: restored, now: () => 1000 + clock.main, ignore: () => {} });
        expect(restored.isOver()).toBe(true);
        expect(restored.timedOut).toBe(seat);
    });

    it('時計があっても、相手と観戦者のビューに正体は出ない', () => {
        const game = definition.create({ players: [{ name: 'P0' }, { name: 'P1' }], settings: { level: 'normal', clock: '3m' }, random: () => 0.5, now: 0 });
        ready(game);
        const view = definition.view(game, 0);
        expect(view.pieces.filter(p => p.seat === 1).every(p => p.type === null)).toBe(true);
        expect(definition.spectatorView(game).pieces.every(p => p.type === null)).toBe(true);
        expect(Object.keys(view.clock).sort()).toEqual(['config', 'running', 'sides', 'startedAt']);
    });
});
