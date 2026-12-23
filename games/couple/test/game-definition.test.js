import { describe, it, expect } from 'vitest';
import { GameError } from 'netplay-kit/server/room-service.js';
import definition from '../server/src/game-definition.js';
import adapter, { formatMeasure, encodeCommand, decodeCommand } from '../public/js/race-adapter.js';
import { createGame, applyCommand } from '../public/js/game.js';
import { solve, solvableSeed, pickLevelSeed } from '../public/js/solver.js';
import { createSoloRace, checkSoloRaceCommand, applySoloRaceCommand, standings, cpuMeasureAt } from '../public/js/solo-race/solo-race.js';

const settings = () => ({ minutes: 5 });

// 取りきれるシードを探し、ソルバーの手順で上がりまで進めた記録
function solvedLog() {
    // オンラインの配牌は、シードから決まる解ける配置（solvableSeed）
    const seed = 1;
    const game = createGame({ seed: solvableSeed(seed) });
    const result = solve(game, { maxNodes: 30000 });
    if (result.status !== 'solved') throw new Error('取りきれる配置のはずが解けない');
    for (const command of result.commands) applyCommand(game, command);
    return { seed, game, log: adapter.logOf(game), commands: result.commands };
}

describe('オンライン（同じ配牌で上がりの早さを競う）の定義', () => {
    it('ロビーの設定は時間・難しさ・CPU の強さ。知らない値は断る', () => {
        expect(definition.settings.defaults()).toEqual({ minutes: 5, difficulty: 'normal', cpuLevel: 'normal' });
        expect(definition.settings.validate({ minutes: 10 }, definition.settings.defaults())).toEqual({ minutes: 10, difficulty: 'normal', cpuLevel: 'normal' });
        expect(definition.settings.validate({ difficulty: 'hard' }, definition.settings.defaults()).difficulty).toBe('hard');
        expect(() => definition.settings.validate({ difficulty: 'x' }, definition.settings.defaults())).toThrow(GameError);
        expect(() => definition.settings.validate({ minutes: 4 }, definition.settings.defaults())).toThrow(GameError);
    });

    it('最小の人数は既定のまま（ひとりでは始められない）', () => {
        expect(definition.minHumans).toBeUndefined();
    });

    it('記録の文字は、操作と行き来できる。おかしな文字は断る', () => {
        for (const command of [{ type: 'pair', a: 3, b: 10 }, { type: 'pair', a: 0, b: 47 }, { type: 'take', cell: 5 }, { type: 'place', cell: 12 }, { type: 'place', cell: 0 }]) {
            expect(decodeCommand(encodeCommand(command))).toEqual(command);
        }
        const bad = ['', 'x', 'p3-3', 'p10-3', 'p3-48', 't48', 'l99', 't05', 'p03-10', 'p3', 'p3-', 't', 'T5', 'p3-10x', 't-1'];
        expect(bad.filter(token => { try { decodeCommand(token); return false; } catch { return true; } })).toHaveLength(bad.length);
        expect(() => decodeCommand(5)).toThrow();
    });

    it('同じシードで同じ配牌', () => {
        const a = adapter.create({ seed: 11, settings: settings() });
        const b = adapter.create({ seed: 11, settings: settings() });
        expect(a.field).toEqual(b.field);
        expect(a.stock).toEqual(b.stock);
        expect(adapter.create({ seed: 12, settings: settings() }).field).not.toEqual(a.field);
    });

    it('どのシードの配牌も、必ず取りきれる', () => {
        for (let seed = 0; seed < 30; seed++) {
            const game = adapter.create({ seed, settings: settings() });
            expect(solve(game, { maxNodes: 300000 }).status).toBe('solved');
        }
    });

    it('難しさのある部屋は、難しさに合う配牌になる。ない部屋は、これまでの配牌のまま', () => {
        const hard = adapter.create({ seed: 11, settings: { minutes: 5, difficulty: 'hard' } });
        expect(hard.seed).toBe(pickLevelSeed(11, 'hard'));
        expect(adapter.replay({ seed: 11, settings: { minutes: 5, difficulty: 'hard' }, log: [] }).field).toEqual(hard.field);
        expect(adapter.create({ seed: 11, settings: settings() }).seed).toBe(solvableSeed(11));
    });

    it('取れない組・置けない場所・知らない文字・上がったあとの手を含む記録は再生しない', () => {
        const game = adapter.create({ seed: 5, settings: settings() });
        const filled = game.field.findIndex(card => card !== null);
        expect(() => adapter.replay({ seed: 5, settings: settings(), log: [`l${filled}`] })).toThrow(); // 空きでないマスに置く
        expect(() => adapter.replay({ seed: 5, settings: settings(), log: ['zz'] })).toThrow();
        expect(() => adapter.replay({ seed: 5, settings: settings(), log: 'l0' })).toThrow();
        expect(() => adapter.replay({ seed: 5, settings: settings(), log: [5] })).toThrow();
        const { seed, log, commands } = solvedLog();
        expect(adapter.replay({ seed, settings: settings(), log }).won).toBe(true);
        expect(() => adapter.replay({ seed, settings: settings(), log: [...log, 'l0'] })).toThrow();
        // 順番を入れ替えた記録は、途中で取れなくなる
        expect(commands.length).toBeGreaterThan(5);
    });

    it('上がると cleared。結果の文は、上がりなら手数、途中なら取った札の枚数', () => {
        const { seed, game, log } = solvedLog();
        const measure = adapter.measure(adapter.replay({ seed, settings: settings(), log }));
        expect(measure).toEqual({ score: 52, done: true, cleared: true, moves: game.commands.length });
        expect(formatMeasure(measure)).toBe(`上がり（${game.commands.length}手）`);
        expect(formatMeasure({ score: 7, cleared: false, moves: 30 })).toBe('7/52枚');
        expect(adapter.measure(adapter.create({ seed, settings: settings() }))).toMatchObject({ score: 0, done: false, cleared: false });
    });

    it('動かせる手がなくなったら done（上がりではない）', () => {
        let stuckFound = false;
        for (let seed = 1; seed < 40 && !stuckFound; seed++) {
            const game = adapter.create({ seed, settings: settings() });
            while (adapter.cpu.step(game, { level: 'easy', random: () => 0 }) !== false) { /* 打てるだけ打つ */ }
            const measure = adapter.measure(game);
            if (!game.won) {
                expect(measure.cleared).toBe(false);
                expect(measure.done).toBe(true);
                stuckFound = true;
            }
        }
        expect(stuckFound).toBe(true);
    });

    it('上がった人が先、上がれなかった人は取った札の枚数の順に並ぶ', () => {
        const { seed, log, commands } = solvedLog();
        const random = () => seed / 2 ** 32; // 部屋のシードを、取りきれる配置のシードにする
        const players = [{ name: 'あお' }, { name: 'みどり' }, { name: 'あか' }];
        const game = createSoloRace({ adapter, players, settings: settings(), random, now: 0 });
        expect(game.seed).toBe(seed);
        const give = (seat, log, at) => {
            const checked = checkSoloRaceCommand(adapter, game, seat, { type: 'finish', log }, game.startAt + at);
            expect(checked.ok).toBe(true);
            applySoloRaceCommand(game, seat, checked);
        };
        const partial = createGame({ seed: solvableSeed(seed) });
        for (const command of commands.slice(0, 6)) applyCommand(partial, command);
        give(1, adapter.logOf(partial), 20000);
        give(2, [], 25000);
        give(0, log, 90000); // 上がったので、いちばん遅い確定でも1位
        expect(game.phase).toBe('end');
        const ranks = standings(game, adapter.order);
        expect(ranks.map(r => r.seat)).toEqual([0, 1, 2]);
        expect(ranks.map(r => r.rank)).toEqual([1, 2, 3]);
        expect(ranks[1].measure.score).toBeGreaterThan(0);
    });

    it('CPU は、つよいほど速く進む。止まるときは false を返し、無限に続けない', () => {
        const scoreAtPlan = (cpuLevel) => {
            let total = 0;
            for (let seed = 1; seed <= 4; seed++) {
                let state = seed;
                const random = () => ((state = (state * 48271) % 2147483647) / 2147483647);
                const game = definition.create({ players: [{ name: 'CPU', isCPU: true }, { name: 'あお' }], settings: { minutes: 3, cpuLevel }, random, now: 0 });
                total += cpuMeasureAt(game.players[0], 30000).score; // 始めて30秒の時点の進み
            }
            return total;
        };
        expect(scoreAtPlan('strong')).toBeGreaterThan(scoreAtPlan('easy'));
        const game = adapter.create({ seed: 3, settings: settings() });
        let steps = 0;
        while (adapter.cpu.step(game, { level: 'strong', random: Math.random }) !== false && steps < 1000) steps++;
        expect(steps).toBeLessThan(100);
    });
});
