import { describe, it, expect } from 'vitest';
import { GameError } from 'netplay-kit/server/room-service.js';
import definition from '../server/src/game-definition.js';
import adapter, { formatMeasure } from '../public/js/race-adapter.js';
import { createGame, applyCommand, trayPieces, cutOf, pictureOfSeed } from '../public/js/game.js';

const settings = { count: 12, minutes: 3 };

// トレイの先頭から n 枚はめた局面
function play(seed, n, opts = settings) {
    const game = adapter.create({ seed, settings: opts });
    for (let i = 0; i < n && !game.won; i++) applyCommand(game, { type: 'place', piece: trayPieces(game)[0] });
    return game;
}

describe('オンライン（同じ絵・同じ切り口で競う）の定義', () => {
    it('ロビーの設定はピース数・時間・CPU の強さ。知らない値（96 ピースを含む）は断る。人間は2人以上', () => {
        expect(definition.settings.defaults()).toEqual({ count: 24, minutes: 5, rotate: 'off', cpuLevel: 'normal' });
        expect(definition.settings.validate({ count: 48, minutes: 10 }, definition.settings.defaults())).toEqual({ count: 48, minutes: 10, rotate: 'off', cpuLevel: 'normal' });
        expect(() => definition.settings.validate({ count: 96 }, definition.settings.defaults())).toThrow(GameError);
        expect(() => definition.settings.validate({ minutes: 4 }, definition.settings.defaults())).toThrow(GameError);
        expect(definition.minHumans).toBeUndefined();
    });

    it('同じシードで、同じ絵・同じ切り口・同じトレイの並び（絵はシードから決まる）。ピース数が設定で変わる', () => {
        const a = adapter.create({ seed: 5, settings });
        const b = adapter.create({ seed: 5, settings });
        expect(a.order).toEqual(b.order);
        expect(a.picture).toBe(pictureOfSeed(5));
        expect(JSON.stringify(cutOf(a).hEdges)).toBe(JSON.stringify(cutOf(b).hEdges));
        expect(adapter.create({ seed: 5, settings: { count: 24, minutes: 5 } }).count).toBe(24);
        expect(adapter.create({ seed: 6, settings }).order).not.toEqual(a.order);
    });

    it('記録は、はめたピースの番号の列。再生で同じ局面になる', () => {
        const game = play(21, 5);
        const log = JSON.parse(JSON.stringify(adapter.logOf(game)));
        expect(log).toEqual(game.commands.map(c => c.piece));
        const again = adapter.replay({ seed: 21, settings, log });
        expect(again.placed).toEqual(game.placed);
        expect(adapter.measure(again)).toEqual({ ...adapter.measure(game) });
        expect(adapter.measure(game)).toMatchObject({ score: 5, placed: 5, total: 12, done: false, cleared: false });
    });

    it('再生が断る記録：配列でない・整数でない・盤にないピース・すでにはまった・完成したあとの手', () => {
        const ok = adapter.logOf(play(8, 2));
        expect(adapter.replay({ seed: 8, settings, log: ok }).remaining).toBe(10);
        const bad = (log) => expect(() => adapter.replay({ seed: 8, settings, log })).toThrow();
        bad('0');
        bad([{ type: 'place', piece: 0 }]);
        bad(['0']);
        bad([1.5]);
        bad([-1]);
        bad([12]);
        bad([...ok, ok[0]]);
        const full = play(8, 12);
        expect(full.won).toBe(true);
        bad([...adapter.logOf(full), 0]);
    });

    it('全部はめると完成（done・cleared）。結果の文は、完成か、はめた数', () => {
        const game = play(30, 12);
        expect(adapter.measure(game)).toMatchObject({ done: true, cleared: true, score: 12 });
        expect(adapter.cpu.step(game, { level: 'normal', random: Math.random })).toBe(false);
        expect(formatMeasure(adapter.measure(game))).toBe('完成（12ピース）');
        expect(formatMeasure({ placed: 7, total: 12, cleared: false })).toBe('7/12ピース');
    });

    it('CPU はつよいほど、同じ時間の終わりまでにはめる数が多い傾向（同じシードの合計。やさしい < つよい）', () => {
        const scoreOf = (cpuLevel) => {
            let total = 0;
            for (let seed = 1; seed <= 12; seed++) {
                let state = seed;
                const random = () => ((state = (state * 48271) % 2147483647) / 2147483647);
                const game = definition.create({ players: [{ name: 'CPU1', isCPU: true }, { name: 'あお' }], settings: { count: 24, minutes: 3, cpuLevel }, random, now: 0 });
                total += game.players[0].plan.at(-1)?.measure.score ?? 0;
            }
            return total;
        };
        expect(scoreOf('strong')).toBeGreaterThan(scoreOf('easy'));
    });

    it('CPU は、はまったピースの隣から選び（つよい）、ピースをはめ尽くしたら false を返す', () => {
        const game = adapter.create({ seed: 2, settings: { count: 24, minutes: 5 } });
        adapter.cpu.step(game, { level: 'strong', random: () => 0.5 });
        let steps = 1;
        while (adapter.cpu.step(game, { level: 'strong', random: Math.random })) steps++;
        expect(steps).toBe(24);
        expect(game.won).toBe(true);
    });

    it('1枚の時間は、強さが上がるほど短く、ピース数が増えるほど長い', () => {
        const ms = adapter.cpu.msPerStep;
        expect(ms('strong', { count: 24 })).toBeLessThan(ms('normal', { count: 24 }));
        expect(ms('normal', { count: 24 })).toBeLessThan(ms('easy', { count: 24 }));
        expect(ms('normal', { count: 12 })).toBeLessThan(ms('normal', { count: 48 }));
    });

    it('createGame は絵を選ばなければ、絵をシードから決める', () => {
        expect(createGame({ seed: 3, count: 12 }).picture).toBe(pictureOfSeed(3));
    });
});
