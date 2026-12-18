import { describe, it, expect } from 'vitest';
import { GameError } from 'netplay-kit/server/room-service.js';
import definition from '../server/src/game-definition.js';
import adapter, { formatMeasure, encodeCommand, decodeCommand } from '../public/js/race-adapter.js';
import { createGame, applyCommand, legalCommands, takeError, isStuck } from '../public/js/game.js';
import { solve } from '../public/js/solver.js';
import { createSoloRace, checkSoloRaceCommand, applySoloRaceCommand, standings } from '../public/js/solo-race/solo-race.js';

const settings = (wrap = false) => ({ wrap, minutes: 5 });

// 解けるシードを探し、ソルバーの手順で全部取るまで進めた記録
function solvedLog(wrap = false) {
    for (let seed = 1; seed < 200; seed++) {
        const game = createGame({ seed, wrap });
        const result = solve(game, { maxNodes: 50000 });
        if (result.status !== 'solved') continue;
        for (const command of result.commands) applyCommand(game, command);
        return { seed, game, log: adapter.logOf(game) };
    }
    throw new Error('解ける配置が見つからない');
}

describe('オンライン（同じ配牌の1ホールで、残りの少なさを競う）の定義', () => {
    it('ロビーの設定は A と K・時間・CPU の強さ。知らない値は断る', () => {
        expect(definition.settings.defaults()).toEqual({ wrap: false, minutes: 5, cpuLevel: 'normal' });
        expect(definition.settings.validate({ wrap: true, minutes: 10 }, definition.settings.defaults())).toEqual({ wrap: true, minutes: 10, cpuLevel: 'normal' });
        expect(() => definition.settings.validate({ wrap: 'yes' }, definition.settings.defaults())).toThrow(GameError);
        expect(() => definition.settings.validate({ minutes: 4 }, definition.settings.defaults())).toThrow(GameError);
    });

    it('最小の人数は既定のまま（ひとりでは始められない）。順位は「取った枚数」の多い順（＝残りの少ない順）', () => {
        expect(definition.minHumans).toBeUndefined();
        expect(adapter.order).toBe('score');
    });

    it('記録の文字は、操作と行き来できる。おかしな文字は断る', () => {
        for (const command of [{ type: 'draw' }, { type: 'take', col: 0 }, { type: 'take', col: 6 }]) {
            expect(decodeCommand(encodeCommand(command))).toEqual(command);
        }
        const bad = ['', 't', 't7', 't-1', 't10', 'dd', 'x3', 'T3'];
        expect(bad.filter(token => { try { decodeCommand(token); return false; } catch { return true; } })).toHaveLength(bad.length);
        expect(() => decodeCommand(3)).toThrow();
    });

    it('同じシードで同じ配牌。A と K をつなぐ設定で、再生できる記録が変わる', () => {
        const a = adapter.create({ seed: 11, settings: settings() });
        expect(adapter.create({ seed: 11, settings: settings() }).columns).toEqual(a.columns);
        expect(adapter.create({ seed: 11, settings: settings(true) }).wrap).toBe(true);
        // つなぐときだけ取れる札（A と K）がある配置を探す
        for (let seed = 1; seed < 400; seed++) {
            const plain = createGame({ seed, wrap: false });
            const wrapped = createGame({ seed, wrap: true });
            const command = legalCommands(wrapped).find(c => c.type === 'take' && takeError(plain, c.col));
            if (!command) continue;
            const log = [encodeCommand(command)];
            expect(adapter.replay({ seed, settings: settings(true), log }).commands).toHaveLength(1);
            expect(() => adapter.replay({ seed, settings: settings(false), log })).toThrow();
            return;
        }
        throw new Error('確かめられる配置がなかった');
    });

    it('取れない札・知らない文字・上がったあとの手を含む記録は再生しない', () => {
        expect(() => adapter.replay({ seed: 5, settings: settings(), log: ['t7'] })).toThrow();
        expect(() => adapter.replay({ seed: 5, settings: settings(), log: ['d', 'zz'] })).toThrow();
        expect(() => adapter.replay({ seed: 5, settings: settings(), log: 'dd' })).toThrow();
        const { seed, log } = solvedLog();
        expect(adapter.replay({ seed, settings: settings(), log }).won).toBe(true);
        expect(() => adapter.replay({ seed, settings: settings(), log: [...log, 'd'] })).toThrow();
    });

    it('結果は取った枚数（score）と残り（left）。全部取ると cleared。結果の文は「残りN枚」', () => {
        const { seed, game, log } = solvedLog();
        const measure = adapter.measure(adapter.replay({ seed, settings: settings(), log }));
        expect(measure).toEqual({ score: 35, done: true, cleared: true, left: 0, moves: game.commands.length });
        expect(formatMeasure(measure)).toBe('上がり（残り0枚）');
        expect(formatMeasure({ score: 30, cleared: false, left: 5 })).toBe('残り5枚');
        expect(adapter.measure(adapter.create({ seed: 1, settings: settings() }))).toEqual({ score: 0, done: false, cleared: false, left: 35, moves: 0 });
    });

    it('山札がなくなって取れる札もなくなったら done（上がりではない）', () => {
        for (let seed = 1; seed < 100; seed++) {
            const game = adapter.create({ seed, settings: settings() });
            for (let moves = legalCommands(game); moves.length; moves = legalCommands(game)) applyCommand(game, moves[0]);
            if (game.won) continue;
            expect(isStuck(game)).toBe(true);
            const measure = adapter.measure(game);
            expect(measure).toMatchObject({ done: true, cleared: false });
            expect(measure.score + measure.left).toBe(35);
            return;
        }
        throw new Error('行き詰まる配置が見つからない');
    });

    it('残りの少ない人が先（取った枚数の多い順）。同じ枚数なら先にその枚数になった人が上', () => {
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
        give(1, log.slice(0, 8), 20000);
        give(2, [], 25000);
        give(0, log, 90000); // 全部取ったので、いちばん遅い確定でも1位
        expect(game.phase).toBe('end');
        const ranks = standings(game, adapter.order);
        expect(ranks.map(r => r.seat)).toEqual([0, 1, 2]);
        expect(ranks.map(r => r.rank)).toEqual([1, 2, 3]);
        expect(ranks[0].measure.left).toBe(0);
        expect(ranks[1].measure.left).toBeLessThan(ranks[2].measure.left);
    });

    it('CPU は、つよいほど早く終わりまで進む。止まるときは false を返し、無限に続けない', () => {
        const endAtPlan = (cpuLevel) => {
            let total = 0;
            for (let seed = 1; seed <= 4; seed++) {
                let state = seed;
                const random = () => ((state = (state * 48271) % 2147483647) / 2147483647);
                const game = definition.create({ players: [{ name: 'CPU', isCPU: true }, { name: 'あお' }], settings: { wrap: false, minutes: 10, cpuLevel }, random, now: 0 });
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
