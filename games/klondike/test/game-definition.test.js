import { describe, it, expect } from 'vitest';
import { GameError } from 'netplay-kit/server/room-service.js';
import definition from '../server/src/game-definition.js';
import adapter, { formatMeasure, encodeCommand, decodeCommand } from '../public/js/race-adapter.js';
import { createGame, applyCommand, autoCompleteCommands, canAutoComplete } from '../public/js/game.js';
import { solve } from '../public/js/solver.js';
import { createSoloRace, checkSoloRaceCommand, applySoloRaceCommand, standings } from '../public/js/solo-race/solo-race.js';

const settings = (draw = 1) => ({ draw, minutes: 10 });

// 解けるシードを探し、ソルバーの手順で上がりまで進めた記録
function solvedLog(draw = 1) {
    for (let seed = 1; seed < 200; seed++) {
        const game = createGame({ seed, draw });
        const result = solve(game, { maxNodes: 20000 });
        if (result.status !== 'solved') continue;
        for (const command of result.commands) applyCommand(game, command);
        return { seed, game, log: adapter.logOf(game) };
    }
    throw new Error('解ける配置が見つからない');
}

describe('オンライン（同じ配牌で上がりの早さを競う）の定義', () => {
    it('ロビーの設定はめくる枚数・時間・CPU の強さ。知らない値は断る', () => {
        expect(definition.settings.defaults()).toEqual({ draw: 1, minutes: 10, decks: 1, vegas: false, cpuLevel: 'normal' });
        expect(definition.settings.validate({ draw: 3, minutes: 5 }, definition.settings.defaults())).toEqual({ draw: 3, minutes: 5, decks: 1, vegas: false, cpuLevel: 'normal' });
        expect(() => definition.settings.validate({ vegas: true, decks: 2 }, definition.settings.defaults())).toThrow(GameError);
        expect(() => definition.settings.validate({ draw: 2 }, definition.settings.defaults())).toThrow(GameError);
        expect(() => definition.settings.validate({ minutes: 4 }, definition.settings.defaults())).toThrow(GameError);
    });

    it('最小の人数は既定のまま（ひとりでは始められない）', () => {
        expect(definition.minHumans).toBeUndefined();
    });

    it('記録の文字は、操作と行き来できる', () => {
        for (const command of [{ type: 'draw' }, { type: 'move', from: 'w', to: 't3', count: 1 }, { type: 'move', from: 't1', to: 't4', count: 3 }, { type: 'move', from: 'f2', to: 't0', count: 1 }, { type: 'move', from: 't2', to: 'f1', count: 1 }]) {
            expect(decodeCommand(encodeCommand(command))).toEqual(command);
        }
        expect(['', 'x', 'wt9', 'w', 'dd', 'wt3x', 't9t1', 'wt3123'].filter(token => { try { decodeCommand(token); return false; } catch { return true; } })).toHaveLength(8);
    });

    it('同じシードで同じ配牌。めくる枚数で記録の再生が変わる', () => {
        const a = adapter.create({ seed: 11, settings: settings(1) });
        const b = adapter.create({ seed: 11, settings: settings(1) });
        expect(a.stock).toEqual(b.stock);
        expect(a.tableau).toEqual(b.tableau);
        const game = adapter.create({ seed: 11, settings: settings(3) });
        applyCommand(game, { type: 'draw' });
        expect(game.waste).toHaveLength(3);
        const log = adapter.logOf(game);
        expect(adapter.replay({ seed: 11, settings: settings(3), log }).waste).toEqual(game.waste);
        expect(adapter.replay({ seed: 11, settings: settings(1), log }).waste).toHaveLength(1);
    });

    it('動かせない手・知らない文字・上がったあとの手を含む記録は再生しない', () => {
        const game = adapter.create({ seed: 5, settings: settings() });
        expect(() => adapter.replay({ seed: 5, settings: settings(), log: ['wt0'] })).toThrow(); // めくる前の山札から動かせない
        expect(() => adapter.replay({ seed: 5, settings: settings(), log: ['d', 'zz'] })).toThrow();
        expect(() => adapter.replay({ seed: 5, settings: settings(), log: 'dd' })).toThrow();
        const { seed, log } = solvedLog();
        expect(adapter.replay({ seed, settings: settings(), log }).won).toBe(true);
        expect(() => adapter.replay({ seed, settings: settings(), log: [...log, 'd'] })).toThrow();
        expect(game.commands).toEqual([]);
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
        const partial = createGame({ seed, draw: 1 });
        const first = solve(partial, { maxNodes: 20000 }).commands.slice(0, 12);
        for (const command of first) applyCommand(partial, command);
        give(1, adapter.logOf(partial), 20000);
        give(2, [], 25000);
        give(0, log, 90000); // 上がったので、いちばん遅い確定でも1位
        expect(game.phase).toBe('end');
        const ranks = standings(game, adapter.order);
        expect(ranks.map(r => r.seat)).toEqual([0, 1, 2]);
        expect(ranks.map(r => r.rank)).toEqual([1, 2, 3]);
        expect(ranks[1].measure.score).toBeGreaterThan(0);
    });

    it('自動で上がる手順は、そのまま記録として再生できる', () => {
        for (let seed = 1; seed < 60; seed++) {
            const game = createGame({ seed, draw: 1 });
            const result = solve(game, { maxNodes: 20000 });
            if (result.status !== 'solved') continue;
            // 伏せた札がなくなるまでソルバーの手順を進め、残りを自動で上がる手順にする
            for (const command of result.commands) {
                if (canAutoComplete(game)) break;
                applyCommand(game, command);
            }
            if (!canAutoComplete(game)) continue;
            for (const command of autoCompleteCommands(game)) applyCommand(game, command);
            expect(adapter.replay({ seed, settings: settings(), log: adapter.logOf(game) }).won).toBe(game.won);
            return;
        }
        throw new Error('確かめられる配置がなかった');
    });

    it('CPU は、つよいほど速く進む。止まるときは false を返し、無限に続けない', () => {
        const scoreAtPlan = (cpuLevel) => {
            let total = 0;
            for (let seed = 1; seed <= 4; seed++) {
                let state = seed;
                const random = () => ((state = (state * 48271) % 2147483647) / 2147483647);
                const game = definition.create({ players: [{ name: 'CPU', isCPU: true }, { name: 'あお' }], settings: { draw: 1, minutes: 5, cpuLevel }, random, now: 0 });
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
