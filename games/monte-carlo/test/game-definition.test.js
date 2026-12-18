import { describe, it, expect } from 'vitest';
import { GameError } from 'netplay-kit/server/room-service.js';
import definition from '../server/src/game-definition.js';
import adapter, { formatMeasure, encodeCommand, decodeCommand } from '../public/js/race-adapter.js';
import { createGame, applyCommand, isStuck } from '../public/js/game.js';
import { solve } from '../public/js/solver.js';
import { createSoloRace, checkSoloRaceCommand, applySoloRaceCommand, standings } from '../public/js/solo-race/solo-race.js';

const settings = () => ({ minutes: 10 });

// 解けるシードを探し、ソルバーの手順で上がりまで進めた記録
function solvedLog() {
    for (let seed = 1; seed < 400; seed++) {
        const game = createGame({ seed });
        const result = solve(game, { maxNodes: 20000 });
        if (result.status !== 'solved') continue;
        for (const command of result.commands) applyCommand(game, command);
        return { seed, game, log: adapter.logOf(game) };
    }
    throw new Error('解ける配置が見つからない');
}

describe('オンライン（同じ配牌で上がりの早さを競う）の定義', () => {
    it('ロビーの設定は時間・CPU の強さ。知らない値は断る', () => {
        expect(definition.settings.defaults()).toEqual({ minutes: 10, cpuLevel: 'normal' });
        expect(definition.settings.validate({ minutes: 5 }, definition.settings.defaults())).toEqual({ minutes: 5, cpuLevel: 'normal' });
        expect(() => definition.settings.validate({ minutes: 4 }, definition.settings.defaults())).toThrow(GameError);
    });

    it('最小の人数は既定のまま（ひとりでは始められない）', () => {
        expect(definition.minHumans).toBeUndefined();
    });

    it('記録の文字は、操作と行き来できる。小さいほうを先にした形だけを受ける', () => {
        for (const command of [{ type: 'remove', a: 0, b: 1 }, { type: 'remove', a: 5, b: 24 }, { type: 'remove', a: 11, b: 12 }]) {
            expect(decodeCommand(encodeCommand(command))).toEqual(command);
        }
        const bad = ['', 'a', 'abc', 'ba', 'aa', 'az', 'AB', 'a1', 'ab '];
        expect(bad.filter(token => { try { decodeCommand(token); return false; } catch { return true; } })).toHaveLength(bad.length);
        expect(() => decodeCommand(['a', 'b'])).toThrow();
    });

    it('同じシードで同じ配牌。違うシードは違う配牌', () => {
        const a = adapter.create({ seed: 11, settings: settings() });
        expect(adapter.create({ seed: 11, settings: settings() }).grid).toEqual(a.grid);
        expect(adapter.create({ seed: 12, settings: settings() }).grid).not.toEqual(a.grid);
    });

    it('取れない組・知らない文字・上がったあとの手を含む記録は再生しない', () => {
        expect(() => adapter.replay({ seed: 5, settings: settings(), log: ['aa'] })).toThrow();
        expect(() => adapter.replay({ seed: 5, settings: settings(), log: ['zz'] })).toThrow();
        expect(() => adapter.replay({ seed: 5, settings: settings(), log: 'ab' })).toThrow();
        // 隣り合っていない2枚（a と y）は取れない
        expect(() => adapter.replay({ seed: 5, settings: settings(), log: ['ay'] })).toThrow();
        const { seed, log } = solvedLog();
        expect(adapter.replay({ seed, settings: settings(), log }).won).toBe(true);
        expect(() => adapter.replay({ seed, settings: settings(), log: [...log, 'ab'] })).toThrow();
    });

    it('上がると cleared。結果の文は、上がりなら手数、途中なら取った札の枚数', () => {
        const { seed, game, log } = solvedLog();
        const measure = adapter.measure(adapter.replay({ seed, settings: settings(), log }));
        expect(measure).toEqual({ score: 52, done: true, cleared: true, moves: game.commands.length });
        expect(formatMeasure(measure)).toBe(`上がり（${game.commands.length}手）`);
        expect(formatMeasure({ score: 8, cleared: false, moves: 4 })).toBe('8/52枚');
    });

    it('行き詰まっても measure.done は上がりだけ（確定は端末が race.finish() で送る）', () => {
        for (let seed = 1; seed < 100; seed++) {
            const game = adapter.create({ seed, settings: settings() });
            while (adapter.cpu.step(game, { level: 'strong', random: Math.random }) !== false);
            if (!isStuck(game)) continue;
            expect(adapter.measure(game)).toMatchObject({ done: false, cleared: false, score: game.commands.length * 2 });
            return;
        }
        throw new Error('行き詰まる配置が見つからない');
    });

    it('上がった人が先、上がれなかった人は取った札の枚数の順に並ぶ', () => {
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
        give(1, log.slice(0, 3), 20000);
        give(2, [], 25000);
        give(0, log, 90000); // 上がったので、いちばん遅い確定でも1位
        expect(game.phase).toBe('end');
        const ranks = standings(game, adapter.order);
        expect(ranks.map(r => r.seat)).toEqual([0, 1, 2]);
        expect(ranks.map(r => r.rank)).toEqual([1, 2, 3]);
        expect(ranks[1].measure.score).toBe(6);
    });

    it('CPU は、つよいほど早く行き詰まりまで進む（時間内に必ず止まる）。止まるときは false を返し、無限に続けない', () => {
        const endAtPlan = (cpuLevel) => {
            let total = 0;
            for (let seed = 1; seed <= 6; seed++) {
                let state = seed;
                const random = () => ((state = (state * 48271) % 2147483647) / 2147483647);
                const game = definition.create({ players: [{ name: 'CPU', isCPU: true }, { name: 'あお' }], settings: { minutes: 15, cpuLevel }, random, now: 0 });
                total += game.players[0].plan.at(-1)?.at ?? 0;
            }
            return total;
        };
        expect(endAtPlan('strong')).toBeLessThan(endAtPlan('easy'));
        const game = adapter.create({ seed: 3, settings: settings() });
        let steps = 0;
        while (adapter.cpu.step(game, { level: 'strong', random: Math.random }) !== false && steps < 20000) steps++;
        expect(steps).toBeLessThan(20000);
    });
});
