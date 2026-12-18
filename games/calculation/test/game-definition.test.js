import { describe, it, expect } from 'vitest';
import { GameError } from 'netplay-kit/server/room-service.js';
import definition from '../server/src/game-definition.js';
import adapter, { formatMeasure, encodeCommand, decodeCommand } from '../public/js/race-adapter.js';
import { createGame, applyCommand } from '../public/js/game.js';
import { solve } from '../public/js/solver.js';
import { createSoloRace, checkSoloRaceCommand, applySoloRaceCommand, standings } from '../public/js/solo-race/solo-race.js';

const settings = () => ({ minutes: 10 });

// 解けるシードを探し、ソルバーの手順で上がりまで進めた記録
function solvedLog() {
    for (let seed = 1; seed < 200; seed++) {
        const game = createGame({ seed });
        const result = solve(game, { maxNodes: 30000 });
        if (result.status !== 'solved') continue;
        for (const command of result.commands) applyCommand(game, command);
        return { seed, game, log: adapter.logOf(game) };
    }
    throw new Error('解ける配置が見つからない');
}

describe('オンライン（同じ配牌で上がりの早さを競う）の定義', () => {
    it('ロビーの設定は時間・CPU の強さ。知らない値は断る', () => {
        expect(definition.settings.defaults()).toEqual({ minutes: 10, cpuLevel: 'normal' });
        expect(definition.settings.validate({ minutes: 15 }, definition.settings.defaults())).toEqual({ minutes: 15, cpuLevel: 'normal' });
        expect(() => definition.settings.validate({ minutes: 4 }, definition.settings.defaults())).toThrow(GameError);
    });

    it('最小の人数は既定のまま（ひとりでは始められない）', () => {
        expect(definition.minHumans).toBeUndefined();
    });

    it('記録の文字は、操作と行き来できる。おかしな文字は断る', () => {
        for (const command of [{ type: 'move', from: 's', to: 'w2' }, { type: 'move', from: 's', to: 'f0' }, { type: 'move', from: 'w3', to: 'f1' }, { type: 'move', from: 'w0', to: 'f3' }]) {
            expect(decodeCommand(encodeCommand(command))).toEqual(command);
        }
        const bad = ['', 's', 'sf', 'w4f0', 'sf4', 'f0w1', 'sw0x', 'd', 'swf'];
        expect(bad.filter(token => { try { decodeCommand(token); return false; } catch { return true; } })).toHaveLength(bad.length);
        expect(() => decodeCommand({ from: 's' })).toThrow();
    });

    it('同じシードで同じ配牌。組札は土台の4枚から始まる', () => {
        const a = adapter.create({ seed: 11, settings: settings() });
        expect(adapter.create({ seed: 11, settings: settings() }).stock).toEqual(a.stock);
        expect(adapter.create({ seed: 12, settings: settings() }).stock).not.toEqual(a.stock);
        expect(adapter.measure(a)).toEqual({ score: 0, done: false, cleared: false, moves: 0 });
    });

    it('動かせない手・知らない文字・上がったあとの手を含む記録は再生しない', () => {
        expect(() => adapter.replay({ seed: 5, settings: settings(), log: ['w0f0'] })).toThrow(); // 控えが空
        expect(() => adapter.replay({ seed: 5, settings: settings(), log: ['sw0', 'zz'] })).toThrow();
        expect(() => adapter.replay({ seed: 5, settings: settings(), log: 'sw0' })).toThrow();
        const { seed, log } = solvedLog();
        expect(adapter.replay({ seed, settings: settings(), log }).won).toBe(true);
        expect(() => adapter.replay({ seed, settings: settings(), log: [...log, 'sw0'] })).toThrow();
    });

    it('組札への手は、置く組札の番号で記録する。再生すると同じ局面になる', () => {
        const game = adapter.create({ seed: 21, settings: settings() });
        for (let i = 0; i < 80 && adapter.cpu.step(game, { level: 'strong', random: Math.random }) !== false; i++);
        const log = adapter.logOf(game);
        expect(log.length).toBeGreaterThan(10);
        expect(log.every(token => /^(s|w[0-3])([fw][0-3])$/.test(token))).toBe(true);
        const again = adapter.replay({ seed: 21, settings: settings(), log });
        expect(again.foundations).toEqual(game.foundations);
        expect(again.waste).toEqual(game.waste);
    });

    it('上がると cleared。結果の文は、上がりなら手数、途中なら組札に置いた枚数', () => {
        const { seed, game, log } = solvedLog();
        const measure = adapter.measure(adapter.replay({ seed, settings: settings(), log }));
        expect(measure).toEqual({ score: 48, done: true, cleared: true, moves: game.commands.length });
        expect(formatMeasure(measure)).toBe(`上がり（${game.commands.length}手）`);
        expect(formatMeasure({ score: 7, cleared: false, moves: 30 })).toBe('7/48枚');
    });

    it('山札を使い切って動かせる手がなくなったら done（上がりではない）', () => {
        const game = adapter.create({ seed: 4, settings: settings() });
        while (adapter.cpu.step(game, { level: 'easy', random: Math.random }) !== false);
        const measure = adapter.measure(game);
        expect(measure.done).toBe(true);
        expect(measure.cleared).toBe(game.won);
    });

    it('上がった人が先、上がれなかった人は組札に置いた枚数の順に並ぶ', () => {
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
        give(1, log.slice(0, 25), 20000);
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
