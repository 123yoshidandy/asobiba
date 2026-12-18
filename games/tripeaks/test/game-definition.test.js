import { describe, it, expect } from 'vitest';
import { GameError } from 'netplay-kit/server/room-service.js';
import definition from '../server/src/game-definition.js';
import adapter, { formatMeasure, encodeCommand, decodeCommand } from '../public/js/race-adapter.js';
import { createGame, applyCommand, legalCommands, isStuck } from '../public/js/game.js';
import { solve } from '../public/js/solver.js';
import { createSoloRace, checkSoloRaceCommand, applySoloRaceCommand, standings } from '../public/js/solo-race/solo-race.js';

const settings = () => ({ minutes: 5 });

// 解けるシードを探し、ソルバーの手順で上がりまで進めた記録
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

describe('オンライン（同じ配牌で得点を競う）の定義', () => {
    it('ロビーの設定は時間・CPU の強さ。知らない値は断る', () => {
        expect(definition.settings.defaults()).toEqual({ minutes: 5, cpuLevel: 'normal' });
        expect(definition.settings.validate({ minutes: 10 }, definition.settings.defaults())).toEqual({ minutes: 10, cpuLevel: 'normal' });
        expect(() => definition.settings.validate({ minutes: 4 }, definition.settings.defaults())).toThrow(GameError);
    });

    it('最小の人数は既定のまま（ひとりでは始められない）。順位は点の高い順', () => {
        expect(definition.minHumans).toBeUndefined();
        expect(adapter.order).toBe('score');
    });

    it('記録の文字は、操作と行き来できる。おかしな文字は断る', () => {
        for (const command of [{ type: 'draw' }, { type: 'take', index: 0 }, { type: 'take', index: 27 }, { type: 'take', index: 13 }]) {
            expect(decodeCommand(encodeCommand(command))).toEqual(command);
        }
        const bad = ['', 't', 't28', 't01', 't-1', 'dd', 'x3', 'T3', 't3 '];
        expect(bad.filter(token => { try { decodeCommand(token); return false; } catch { return true; } })).toHaveLength(bad.length);
        expect(() => decodeCommand(3)).toThrow();
    });

    it('同じシードで同じ配牌。違うシードは違う配牌', () => {
        const a = adapter.create({ seed: 11, settings: settings() });
        expect(adapter.create({ seed: 11, settings: settings() }).tableau).toEqual(a.tableau);
        expect(adapter.create({ seed: 12, settings: settings() }).tableau).not.toEqual(a.tableau);
    });

    it('取れない札・知らない文字・上がったあとの手を含む記録は再生しない', () => {
        expect(() => adapter.replay({ seed: 5, settings: settings(), log: ['t0'] })).toThrow(); // 頂点は隠れている
        expect(() => adapter.replay({ seed: 5, settings: settings(), log: ['d', 'zz'] })).toThrow();
        expect(() => adapter.replay({ seed: 5, settings: settings(), log: 'dd' })).toThrow();
        const { seed, log } = solvedLog();
        expect(adapter.replay({ seed, settings: settings(), log }).won).toBe(true);
        expect(() => adapter.replay({ seed, settings: settings(), log: [...log, 'd'] })).toThrow();
    });

    it('結果は得点。上がると cleared。結果の文は「N点」（上がりは付く）', () => {
        const { seed, game, log } = solvedLog();
        const measure = adapter.measure(adapter.replay({ seed, settings: settings(), log }));
        expect(measure).toEqual({ score: game.score, done: true, cleared: true, removed: 28, moves: game.commands.length });
        expect(formatMeasure(measure)).toBe(`${game.score}点（上がり）`);
        expect(formatMeasure({ score: 42, cleared: false })).toBe('42点');
    });

    it('山札がなくなって取れる札もなくなったら done（上がりではない）', () => {
        for (let seed = 1; seed < 100; seed++) {
            const game = adapter.create({ seed, settings: settings() });
            for (let moves = legalCommands(game); moves.length; moves = legalCommands(game)) applyCommand(game, moves[0]);
            if (game.won) continue;
            expect(isStuck(game)).toBe(true);
            expect(adapter.measure(game)).toMatchObject({ score: game.score, done: true, cleared: false });
            return;
        }
        throw new Error('行き詰まる配置が見つからない');
    });

    it('得点の高い順に並ぶ（同じ得点なら先にその得点になった人が上）', () => {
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
        give(1, log.slice(0, 10), 20000);
        give(2, [], 25000);
        give(0, log, 90000); // 上がったので得点がいちばん高い
        expect(game.phase).toBe('end');
        const ranks = standings(game, adapter.order);
        expect(ranks.map(r => r.seat)).toEqual([0, 1, 2]);
        expect(ranks.map(r => r.rank)).toEqual([1, 2, 3]);
        expect(ranks[0].measure.score).toBeGreaterThan(ranks[1].measure.score);
        expect(ranks[1].measure.score).toBeGreaterThan(0);
    });

    it('CPU は、つよいほど早く終わりまで進む（時間内に必ず止まる）。止まるときは false を返し、無限に続けない', () => {
        const endAtPlan = (cpuLevel) => {
            let total = 0;
            for (let seed = 1; seed <= 4; seed++) {
                let state = seed;
                const random = () => ((state = (state * 48271) % 2147483647) / 2147483647);
                const game = definition.create({ players: [{ name: 'CPU', isCPU: true }, { name: 'あお' }], settings: { minutes: 10, cpuLevel }, random, now: 0 });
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
