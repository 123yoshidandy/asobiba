import { describe, it, expect } from 'vitest';
import { GameError } from 'netplay-kit/server/room-service.js';
import definition from '../server/src/game-definition.js';
import adapter, { formatMeasure, encodeCommand, decodeCommand } from '../public/js/race-adapter.js';
import { createGame, applyCommand, generate, legalPairs } from '../public/js/game.js';
import { createSoloRace, checkSoloRaceCommand, applySoloRaceCommand, standings, cpuMeasureAt } from '../public/js/solo-race/solo-race.js';

const settings = (layout = 'small', shuffles = 3) => ({ layout, shuffles, minutes: 10 });

// 問題を作ったときの消す順（並べ替えなしで消し切れる）を、記録の文字にしたもの
function solvedLog(seed = 7, layout = 'small') {
    const log = generate(seed, layout).solution.map(([a, b]) => encodeCommand({ type: 'remove', a, b }));
    return { seed, log };
}

describe('オンライン（同じ盤で上がりの早さを競う）の定義', () => {
    it('ロビーの設定は盤の形・並べ替え・時間・CPU の強さ。知らない値は断る', () => {
        expect(definition.settings.defaults()).toEqual({ layout: 'turtle', shuffles: 3, minutes: 10, cpuLevel: 'normal', play: 'race' });
        const defaults = definition.settings.defaults();
        expect(definition.settings.validate({ layout: 'small', shuffles: 0, minutes: 5 }, defaults)).toEqual({ layout: 'small', shuffles: 0, minutes: 5, cpuLevel: 'normal', play: 'race' });
        expect(() => definition.settings.validate({ layout: 'moon' }, defaults)).toThrow(GameError);
        expect(() => definition.settings.validate({ shuffles: 2 }, defaults)).toThrow(GameError);
        expect(() => definition.settings.validate({ minutes: 4 }, defaults)).toThrow(GameError);
    });

    it('最小の人数は既定のまま（ひとりでは始められない）', () => {
        expect(definition.minHumans).toBeUndefined();
    });

    it('記録の文字は、操作と行き来できる。おかしな文字は断る', () => {
        for (const command of [{ type: 'shuffle' }, { type: 'remove', a: 0, b: 143 }, { type: 'remove', a: 12, b: 40 }, { type: 'remove', a: 7, b: 1 }]) {
            expect(decodeCommand(encodeCommand(command))).toEqual(command);
        }
        const bad = ['', 'x', 'r1', 'r1.', 'r.2', 'r01.2', 'r1.02', 'r1.2x', 'r1.2.3', 'r1000.2', 'R1.2', 'ss', 's1', 'r-1.2'];
        expect(bad.filter(token => { try { decodeCommand(token); return false; } catch { return true; } })).toHaveLength(bad.length);
        expect(() => decodeCommand(5)).toThrow();
    });

    it('同じシードで同じ盤。盤の形が変わると牌の数も変わる', () => {
        const a = adapter.create({ seed: 11, settings: settings() });
        const b = adapter.create({ seed: 11, settings: settings() });
        expect(a.tiles).toEqual(b.tiles);
        expect(adapter.create({ seed: 12, settings: settings() }).tiles).not.toEqual(a.tiles);
        expect(adapter.create({ seed: 11, settings: settings('turtle') }).tiles).toHaveLength(144);
        expect(a.tiles).toHaveLength(48);
    });

    it('取れない牌・絵柄の違う組・知らない文字・回数のない並べ替え・上がったあとの手を含む記録は再生しない', () => {
        const { seed, log } = solvedLog();
        const game = createGame({ seed, layout: 'small' });
        const kinds = (i) => game.tiles[i];
        // 絵柄が違う2枚
        const a = 0;
        const b = game.tiles.findIndex((kind, i) => i !== a && kind !== kinds(a));
        expect(() => adapter.replay({ seed, settings: settings(), log: [encodeCommand({ type: 'remove', a, b })] })).toThrow();
        expect(() => adapter.replay({ seed, settings: settings(), log: ['zz'] })).toThrow();
        expect(() => adapter.replay({ seed, settings: settings(), log: 's' })).toThrow();
        expect(() => adapter.replay({ seed, settings: settings(), log: ['s', 's', 's', 's'] })).toThrow(); // 3回まで
        expect(() => adapter.replay({ seed, settings: settings('small', 0), log: ['s'] })).toThrow();
        expect(() => adapter.replay({ seed, settings: settings(), log: ['r0.999'] })).toThrow(); // 盤にない牌
        expect(adapter.replay({ seed, settings: settings(), log }).won).toBe(true);
        expect(() => adapter.replay({ seed, settings: settings(), log: [...log, 's'] })).toThrow();
        // 並べ替えは、置き方がシードと回数から決まるので、同じ記録なら同じ盤になる
        expect(adapter.replay({ seed, settings: settings(), log: ['s'] }).tiles).toEqual(adapter.replay({ seed, settings: settings(), log: ['s'] }).tiles);
    });

    it('上がると cleared。結果の文は、上がりなら手数、途中なら消した牌の枚数', () => {
        const { seed, log } = solvedLog();
        const measure = adapter.measure(adapter.replay({ seed, settings: settings(), log }));
        expect(measure).toEqual({ score: 48, done: true, cleared: true, moves: 24, total: 48 });
        expect(formatMeasure(measure)).toBe('上がり（24手）');
        expect(formatMeasure({ score: 8, cleared: false, moves: 4, total: 48 })).toBe('8/48枚');
        expect(adapter.measure(adapter.replay({ seed, settings: settings(), log: log.slice(0, 3) }))).toMatchObject({ score: 6, done: false, cleared: false });
    });

    it('取れるペアも並べ替えの回数もなければ done（上がりではない）。回数が残っていれば done ではない', () => {
        const game = adapter.create({ seed: 9, settings: settings('small', 0) });
        while (adapter.cpu.step(game, { level: 'easy', random: () => 0 }) !== false) { /* 打てるだけ打つ */ }
        const measure = adapter.measure(game);
        if (game.won) {
            expect(measure.cleared).toBe(true);
        } else {
            expect(measure).toMatchObject({ done: true, cleared: false });
            expect(legalPairs(game)).toHaveLength(0);
        }
        // 並べ替えが残っているあいだは、行き詰まっても done ではない
        const spare = adapter.create({ seed: 9, settings: settings('small', 5) });
        let steps = 0;
        while (legalPairs(spare).length && !spare.won && steps++ < 100) {
            const pair = legalPairs(spare)[0];
            applyCommand(spare, { type: 'remove', a: pair.a, b: pair.b });
        }
        if (!spare.won) expect(adapter.measure(spare).done).toBe(false);
    });

    it('上がった人が先、上がれなかった人は消した牌の枚数の順に並ぶ', () => {
        const { seed, log } = solvedLog();
        const random = () => seed / 2 ** 32; // 部屋のシードを、解ける盤のシードにする
        const players = [{ name: 'あお' }, { name: 'みどり' }, { name: 'あか' }];
        const game = createSoloRace({ adapter, players, settings: settings(), random, now: 0 });
        expect(game.seed).toBe(seed);
        const give = (seat, log, at) => {
            const checked = checkSoloRaceCommand(adapter, game, seat, { type: 'finish', log }, game.startAt + at);
            expect(checked.ok).toBe(true);
            applySoloRaceCommand(game, seat, checked);
        };
        give(1, log.slice(0, 6), 20000);
        give(2, [], 25000);
        give(0, log, 90000); // 上がったので、いちばん遅い確定でも1位
        expect(game.phase).toBe('end');
        const ranks = standings(game, adapter.order);
        expect(ranks.map(r => r.seat)).toEqual([0, 1, 2]);
        expect(ranks.map(r => r.rank)).toEqual([1, 2, 3]);
        expect(ranks[1].measure.score).toBe(12);
    });

    it('CPU は、つよいほど速く進む。止まるときは false を返し、無限に続けない', () => {
        const scoreAtPlan = (cpuLevel) => {
            let total = 0;
            for (let seed = 1; seed <= 4; seed++) {
                let state = seed;
                const random = () => ((state = (state * 48271) % 2147483647) / 2147483647);
                const game = definition.create({ players: [{ name: 'CPU', isCPU: true }, { name: 'あお' }], settings: { layout: 'turtle', shuffles: 3, minutes: 5, cpuLevel }, random, now: 0 });
                total += cpuMeasureAt(game.players[0], 30000).score; // 始めて30秒の時点の進み
            }
            return total;
        };
        expect(scoreAtPlan('strong')).toBeGreaterThan(scoreAtPlan('easy'));
        for (const shuffles of [0, 3]) {
            const game = adapter.create({ seed: 3, settings: settings('turtle', shuffles) });
            let steps = 0;
            while (adapter.cpu.step(game, { level: 'strong', random: Math.random }) !== false && steps < 5000) steps++;
            expect(steps).toBeLessThan(5000);
        }
    });
});
