import { describe, it, expect } from 'vitest';
import { GameError } from 'netplay-kit/server/room-service.js';
import definition from '../server/src/game-definition.js';
import adapter, { formatMeasure, encodeCommand, decodeCommand, numberOfSeed } from '../public/js/race-adapter.js';
import { createGame, applyCommand, MAX_NUMBER } from '../public/js/game.js';
import { solve } from '../public/js/solver.js';
import { createSoloRace, checkSoloRaceCommand, applySoloRaceCommand, standings } from '../public/js/solo-race/solo-race.js';

const settings = () => ({ minutes: 10 });
const gameOf = (seed) => createGame({ number: numberOfSeed(seed) });

// 解けるシードを探し、ソルバーの手順で上がりまで進めた記録
function solvedLog() {
    for (let seed = 1; seed < 200; seed++) {
        const game = gameOf(seed);
        const result = solve(game, { maxNodes: 60000 });
        if (result.status !== 'solved') continue;
        for (const command of result.commands) applyCommand(game, command);
        return { seed, game, log: adapter.logOf(game) };
    }
    throw new Error('解ける配置が見つからない');
}

describe('オンライン（同じ配牌で上がりの早さを競う）の定義', () => {
    it('ロビーの設定は時間・CPU の強さ。知らない値は断る', () => {
        expect(definition.settings.defaults()).toEqual({ minutes: 10, rule: 'color', cells: 4, cpuLevel: 'normal' });
        expect(definition.settings.validate({ minutes: 5 }, definition.settings.defaults())).toEqual({ minutes: 5, rule: 'color', cells: 4, cpuLevel: 'normal' });
        expect(() => definition.settings.validate({ minutes: 4 }, definition.settings.defaults())).toThrow(GameError);
        expect(() => definition.settings.validate({ minutes: 'x' }, definition.settings.defaults())).toThrow(GameError);
    });

    it('最小の人数は既定のまま（ひとりでは始められない）', () => {
        expect(definition.minHumans).toBeUndefined();
    });

    it('シードから問題の番号（1〜1000000）を作る', () => {
        expect(numberOfSeed(0)).toBe(1);
        expect(numberOfSeed(999999)).toBe(MAX_NUMBER);
        expect(numberOfSeed(1000000)).toBe(1);
        expect(numberOfSeed(2 ** 32 - 1)).toBe(((2 ** 32 - 1) % MAX_NUMBER) + 1);
    });

    it('記録の文字は、操作と行き来できる', () => {
        for (const command of [
            { type: 'move', from: 'c0', to: 't3', count: 1 }, { type: 'move', from: 't1', to: 't4', count: 3 },
            { type: 'move', from: 't2', to: 'f1', count: 1 }, { type: 'move', from: 't7', to: 'c2', count: 1 }, { type: 'move', from: 't0', to: 't6', count: 12 }
        ]) {
            expect(decodeCommand(encodeCommand(command))).toEqual(command);
        }
        const bad = ['', 'x', 'c0', 'c4t0', 't8t1', 'f0t1', 'c0t0123', 't0t1x', 'dd', 'zz', 5, null];
        expect(bad.filter(token => { try { decodeCommand(token); return false; } catch { return true; } })).toHaveLength(bad.length);
    });

    it('同じシードで同じ配牌（問題の番号が同じ）', () => {
        const a = adapter.create({ seed: 11, settings: settings() });
        const b = adapter.create({ seed: 11, settings: settings() });
        expect(a.cols).toEqual(b.cols);
        expect(a.number).toBe(12);
        expect(adapter.create({ seed: 12, settings: settings() }).cols).not.toEqual(a.cols);
    });

    it('記録を再生すると、同じ局面になる（行き先の c・f は場所の名前で記録される）', () => {
        const game = adapter.create({ seed: 5, settings: settings() });
        const first = game.cols.findIndex(col => col.length);
        // 先頭の列の一番上を、空きのフリーセルへ（行き先 'c' は、記録では 'c0'）
        expect(applyCommand(game, { type: 'move', from: `t${first}`, to: 'c', count: 1 }).ok).toBe(true);
        expect(adapter.logOf(game)[0]).toBe(`t${first}c0`);
        const replayed = adapter.replay({ seed: 5, settings: settings(), log: adapter.logOf(game) });
        expect(replayed.cells).toEqual(game.cells);
        expect(replayed.cols).toEqual(game.cols);
    });

    it('動かせない手・知らない文字・上がったあとの手を含む記録は再生しない', () => {
        expect(() => adapter.replay({ seed: 5, settings: settings(), log: ['c0t0'] })).toThrow(); // 空のフリーセルからは動かせない
        expect(() => adapter.replay({ seed: 5, settings: settings(), log: ['zz'] })).toThrow();
        expect(() => adapter.replay({ seed: 5, settings: settings(), log: 'c0t0' })).toThrow();
        const { seed, log } = solvedLog();
        expect(adapter.replay({ seed, settings: settings(), log }).won).toBe(true);
        expect(() => adapter.replay({ seed, settings: settings(), log: [...log, 't0t1'] })).toThrow();
    });

    it('上がると cleared。結果の文は、上がりなら手数、途中なら組札の枚数', () => {
        const { seed, game, log } = solvedLog();
        const measure = adapter.measure(adapter.replay({ seed, settings: settings(), log }));
        expect(measure).toEqual({ score: 52, done: true, cleared: true, moves: game.commands.length });
        expect(formatMeasure(measure)).toBe(`上がり（${game.commands.length}手）`);
        expect(formatMeasure({ score: 7, cleared: false, moves: 30 })).toBe('7/52枚');
    });

    it('上がった人が先、上がれなかった人は組札の枚数の順に並ぶ', () => {
        const { seed, log } = solvedLog();
        const random = () => seed / 2 ** 32; // 部屋のシードを、解ける配置のシードにする
        const players = [{ name: 'あお' }, { name: 'みどり' }, { name: 'あか' }];
        const game = createSoloRace({ adapter, players, settings: settings(), random, now: 0 });
        expect(game.seed).toBe(seed);
        const give = (seat, log, at) => {
            const checked = checkSoloRaceCommand(adapter, game, seat, { type: 'finish', log }, game.startAt + at);
            expect(checked.ok).toBe(true);
            applySoloRaceCommand(game, seat, checked);
        };
        // 途中まで（ソルバーの手順の半分）を打った人は、何も打たない人より先
        const partial = gameOf(seed);
        const steps = solve(partial, { maxNodes: 60000 }).commands;
        for (const command of steps.slice(0, Math.ceil(steps.length * 0.8))) applyCommand(partial, command);
        give(1, adapter.logOf(partial), 20000);
        give(2, [], 25000);
        give(0, log, 90000); // 上がったので、いちばん遅い確定でも1位
        expect(game.phase).toBe('end');
        const ranks = standings(game, adapter.order);
        expect(ranks.map(r => r.seat)).toEqual([0, 1, 2]);
        expect(ranks.map(r => r.rank)).toEqual([1, 2, 3]);
    });

    it('CPU は、つよいほど速く進む。止まるときは false を返し、無限に続けない', () => {
        const scoreAtPlan = (cpuLevel) => {
            let total = 0;
            for (let seed = 1; seed <= 4; seed++) {
                let state = seed;
                const random = () => ((state = (state * 48271) % 2147483647) / 2147483647);
                const game = definition.create({ players: [{ name: 'CPU', isCPU: true }, { name: 'あお' }], settings: { minutes: 5, cpuLevel }, random, now: 0 });
                total += game.players[0].plan.at(-1)?.measure.score ?? 0;
            }
            return total;
        };
        expect(scoreAtPlan('strong')).toBeGreaterThan(scoreAtPlan('easy'));
        const game = adapter.create({ seed: 3, settings: settings() });
        let steps = 0;
        while (adapter.cpu.step(game, { level: 'strong', random: Math.random }) !== false && steps < 20000) steps++;
        expect(steps).toBeLessThan(20000);
    });
});
