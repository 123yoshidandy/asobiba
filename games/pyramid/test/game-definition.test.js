import { describe, it, expect } from 'vitest';
import { GameError } from 'netplay-kit/server/room-service.js';
import definition from '../server/src/game-definition.js';
import adapter, { formatMeasure, encodeCommand, decodeCommand } from '../public/js/race-adapter.js';
import { createGame, applyCommand } from '../public/js/game.js';
import { solve } from '../public/js/solver.js';
import { createSoloRace, checkSoloRaceCommand, applySoloRaceCommand, standings } from '../public/js/solo-race/solo-race.js';

const settings = (redeals = 2) => ({ redeals, minutes: 10 });

// 解けるシードを探し、ソルバーの手順で上がりまで進めた記録
function solvedLog(redeals = 2) {
    for (let seed = 1; seed < 200; seed++) {
        const game = createGame({ seed, redeals });
        const result = solve(game, { maxNodes: 20000 });
        if (result.status !== 'solved') continue;
        for (const command of result.commands) applyCommand(game, command);
        return { seed, game, log: adapter.logOf(game) };
    }
    throw new Error('解ける配置が見つからない');
}

describe('オンライン（同じ配牌で上がりの早さを競う）の定義', () => {
    it('ロビーの設定はめくり直し・時間・CPU の強さ。知らない値は断る', () => {
        expect(definition.settings.defaults()).toEqual({ redeals: 2, minutes: 10, cpuLevel: 'normal' });
        expect(definition.settings.validate({ redeals: 0, minutes: 5 }, definition.settings.defaults())).toEqual({ redeals: 0, minutes: 5, cpuLevel: 'normal' });
        expect(() => definition.settings.validate({ redeals: 4 }, definition.settings.defaults())).toThrow(GameError);
        expect(() => definition.settings.validate({ minutes: 4 }, definition.settings.defaults())).toThrow(GameError);
    });

    it('最小の人数は既定のまま（ひとりでは始められない）', () => {
        expect(definition.minHumans).toBeUndefined();
    });

    it('記録の文字は、操作と行き来できる。おかしな文字は断る', () => {
        for (const command of [{ type: 'draw' }, { type: 'remove', a: 'p27' }, { type: 'remove', a: 'w', b: 'p5' }, { type: 'remove', a: 'p3', b: 'p10' }, { type: 'remove', a: 'p0', b: 'w' }]) {
            expect(decodeCommand(encodeCommand(command))).toEqual(command);
        }
        const bad = ['', 'x', 'p28', 'p01', 'p', 'dd', 'wp5x', 'p1p2p3', 'p100', 'P3'];
        expect(bad.filter(token => { try { decodeCommand(token); return false; } catch { return true; } })).toHaveLength(bad.length);
        expect(() => decodeCommand(5)).toThrow();
    });

    it('同じシードで同じ配牌。めくり直しの回数で記録の再生が変わる', () => {
        const a = adapter.create({ seed: 11, settings: settings() });
        const b = adapter.create({ seed: 11, settings: settings() });
        expect(a.pyramid).toEqual(b.pyramid);
        expect(a.stock).toEqual(b.stock);
        // 山札を全部めくって、戻して、もう一度全部めくる（50回）：1回までのめくり直しでは最後の1回が通らない
        const log = Array(50).fill('d');
        expect(() => adapter.replay({ seed: 11, settings: settings(1), log })).toThrow();
        expect(adapter.replay({ seed: 11, settings: settings(2), log }).recycled).toBe(2);
        expect(adapter.replay({ seed: 11, settings: settings(0), log }).recycled).toBe(2);
    });

    it('取れない組・知らない文字・上がったあとの手を含む記録は再生しない', () => {
        expect(() => adapter.replay({ seed: 5, settings: settings(), log: ['p0'] })).toThrow(); // 隠れている札（K 以外）
        expect(() => adapter.replay({ seed: 5, settings: settings(), log: ['d', 'zz'] })).toThrow();
        expect(() => adapter.replay({ seed: 5, settings: settings(), log: 'dd' })).toThrow();
        expect(() => adapter.replay({ seed: 5, settings: settings(), log: ['ww'] })).toThrow();
        const { seed, log } = solvedLog();
        expect(adapter.replay({ seed, settings: settings(), log }).won).toBe(true);
        expect(() => adapter.replay({ seed, settings: settings(), log: [...log, 'd'] })).toThrow();
    });

    it('上がると cleared。結果の文は、上がりなら手数、途中なら取った札の枚数', () => {
        const { seed, game, log } = solvedLog();
        const measure = adapter.measure(adapter.replay({ seed, settings: settings(), log }));
        expect(measure).toEqual({ score: 28, done: true, cleared: true, moves: game.commands.length });
        expect(formatMeasure(measure)).toBe(`上がり（${game.commands.length}手）`);
        expect(formatMeasure({ score: 7, cleared: false, moves: 30 })).toBe('7/28枚');
    });

    it('動かせる手がなくなったら done（上がりではない）', () => {
        const game = adapter.create({ seed: 9, settings: settings(1) });
        for (let i = 0; i < 300 && !adapter.measure(game).done; i++) {
            const moves = adapter.cpu.step(game, { level: 'strong', random: Math.random });
            if (moves === false) break;
        }
        // CPU が止まっても、めくれる手が残っていれば done ではない。残りの手を全部打って行き詰まらせる
        for (let i = 0; i < 300 && !adapter.measure(game).done; i++) applyCommand(game, { type: 'draw' });
        const measure = adapter.measure(game);
        expect(measure.done).toBe(true);
        expect(measure.cleared).toBe(game.won);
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
        const partial = createGame({ seed, redeals: 2 });
        for (const command of solve(partial, { maxNodes: 20000 }).commands.slice(0, 6)) applyCommand(partial, command);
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
                const game = definition.create({ players: [{ name: 'CPU', isCPU: true }, { name: 'あお' }], settings: { redeals: 2, minutes: 5, cpuLevel }, random, now: 0 });
                total += game.players[0].plan.at(-1)?.measure.score ?? 0;
            }
            return total;
        };
        expect(scoreAtPlan('strong')).toBeGreaterThan(scoreAtPlan('easy'));
        for (const redeals of [1, 0]) {
            const game = adapter.create({ seed: 3, settings: settings(redeals) });
            let steps = 0;
            while (adapter.cpu.step(game, { level: 'strong', random: Math.random }) !== false && steps < 20000) steps++;
            expect(steps).toBeLessThan(20000);
        }
    });
});
