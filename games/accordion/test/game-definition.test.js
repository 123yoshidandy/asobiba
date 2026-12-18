import { describe, it, expect } from 'vitest';
import { GameError } from 'netplay-kit/server/room-service.js';
import definition from '../server/src/game-definition.js';
import adapter, { formatMeasure, encodeCommand, decodeCommand } from '../public/js/race-adapter.js';
import { createGame, applyCommand, legalCommands, isStuck, CARDS } from '../public/js/game.js';
import { solve } from '../public/js/solver.js';
import { createSoloRace, checkSoloRaceCommand, applySoloRaceCommand, standings } from '../public/js/solo-race/solo-race.js';

const settings = () => ({ minutes: 5 });

// 解けるシードを探し、ソルバーの手順で1山にした記録
function solvedLog() {
    for (let seed = 1; seed < 200; seed++) {
        const game = createGame({ seed });
        const result = solve(game, { maxNodes: 20000 });
        if (result.status !== 'solved') continue;
        for (const command of result.commands) applyCommand(game, command);
        return { seed, game, log: adapter.logOf(game) };
    }
    throw new Error('解ける配置が見つからない');
}

// 行き詰まるまで、先頭の手を打つ（上がれないシードを探す）
function stuckGame() {
    for (let seed = 1; seed < 200; seed++) {
        const game = createGame({ seed });
        while (!game.won && legalCommands(game).length) applyCommand(game, legalCommands(game).at(-1));
        if (isStuck(game)) return { seed, game, log: adapter.logOf(game) };
    }
    throw new Error('行き詰まる配置が見つからない');
}

describe('オンライン（同じ配牌で1山にする早さを競う）の定義', () => {
    it('ロビーの設定は時間・CPU の強さ。知らない値は断る', () => {
        expect(definition.settings.defaults()).toEqual({ minutes: 5, cpuLevel: 'normal' });
        expect(definition.settings.validate({ minutes: 10 }, definition.settings.defaults())).toEqual({ minutes: 10, cpuLevel: 'normal' });
        expect(() => definition.settings.validate({ minutes: 4 }, definition.settings.defaults())).toThrow(GameError);
        expect(() => definition.settings.validate({ minutes: 'x' }, definition.settings.defaults())).toThrow(GameError);
    });

    it('最小の人数は既定のまま（ひとりでは始められない）', () => {
        expect(definition.minHumans).toBeUndefined();
    });

    it('記録の文字は、操作と行き来できる', () => {
        for (const command of [{ type: 'move', from: 1, to: 0 }, { type: 'move', from: 12, to: 11 }, { type: 'move', from: 30, to: 27 }, { type: 'move', from: 3, to: 0 }]) {
            expect(decodeCommand(encodeCommand(command))).toEqual(command);
        }
        expect(encodeCommand({ type: 'move', from: 30, to: 27 })).toBe('30b');
        const bad = ['', 'x', '3', 'a', '3c', '123a', '-1a', 'dd', 5, null];
        expect(bad.filter(token => { try { decodeCommand(token); return false; } catch { return true; } })).toHaveLength(bad.length);
    });

    it('同じシードで同じ並び', () => {
        const a = adapter.create({ seed: 11, settings: settings() });
        const b = adapter.create({ seed: 11, settings: settings() });
        expect(a.piles).toEqual(b.piles);
        expect(adapter.create({ seed: 12, settings: settings() }).piles).not.toEqual(a.piles);
    });

    it('記録を再生すると、同じ局面になる', () => {
        const { seed, game, log } = solvedLog();
        expect(log).toHaveLength(CARDS - 1);
        expect(adapter.replay({ seed, settings: settings(), log }).piles).toEqual(game.piles);
    });

    it('重ねられない手・知らない文字・1山になったあとの手を含む記録は再生しない', () => {
        expect(() => adapter.replay({ seed: 5, settings: settings(), log: ['0a'] })).toThrow(); // いちばん左の山は動かせない
        expect(() => adapter.replay({ seed: 5, settings: settings(), log: ['zz'] })).toThrow();
        expect(() => adapter.replay({ seed: 5, settings: settings(), log: '1a' })).toThrow();
        expect(() => adapter.replay({ seed: 5, settings: settings(), log: ['60a'] })).toThrow(); // 山の数より大きい
        const { seed, log } = solvedLog();
        expect(adapter.replay({ seed, settings: settings(), log }).won).toBe(true);
        expect(() => adapter.replay({ seed, settings: settings(), log: [...log, '1a'] })).toThrow();
    });

    it('1山になると cleared、動かせなくなると done。結果の文は、1山なら手数、途中なら残りの山の数', () => {
        const { seed, game, log } = solvedLog();
        const measure = adapter.measure(adapter.replay({ seed, settings: settings(), log }));
        expect(measure).toEqual({ score: CARDS - 1, piles: 1, done: true, cleared: true, moves: game.commands.length });
        expect(formatMeasure(measure)).toBe(`1山（${game.commands.length}手）`);
        expect(formatMeasure({ piles: 7, cleared: false, moves: 30 })).toBe('残り7山');
        const stuck = stuckGame();
        const stuckMeasure = adapter.measure(adapter.replay({ seed: stuck.seed, settings: settings(), log: stuck.log }));
        expect(stuckMeasure).toMatchObject({ done: true, cleared: false });
        expect(stuckMeasure.piles).toBeGreaterThan(1);
        expect(adapter.measure(adapter.create({ seed: stuck.seed, settings: settings() }))).toMatchObject({ score: 0, piles: CARDS, done: false, cleared: false });
    });

    it('1山にした人が先、できなかった人は残りの山が少ない順に並ぶ', () => {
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
        give(1, log.slice(0, 20), 20000);
        give(2, [], 25000);
        give(0, log, 90000); // 1山にしたので、いちばん遅い確定でも1位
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
                const game = definition.create({ players: [{ name: 'CPU', isCPU: true }, { name: 'あお' }], settings: { minutes: 3, cpuLevel }, random, now: 0 });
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
