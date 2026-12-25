import { describe, it, expect } from 'vitest';
import { GameError } from 'netplay-kit/server/room-service.js';
import definition from '../server/src/game-definition.js';
import adapter, { formatMeasure, encodeCommand, decodeCommand } from '../public/js/race-adapter.js';
import { createGame, applyCommand, SETS } from '../public/js/game.js';
import { solve } from '../public/js/solver.js';
import { createSoloRace, checkSoloRaceCommand, applySoloRaceCommand, standings } from '../public/js/solo-race/solo-race.js';

const settings = (suits = 1) => ({ suits, minutes: 20 });

// 解けるシードを探し、ソルバーの手順で上がりまで進めた記録
function solvedLog() {
    for (let seed = 1; seed < 200; seed++) {
        const game = createGame({ seed, suits: 1 });
        const result = solve(game, { maxNodes: 30000 });
        if (result.status !== 'solved') continue;
        for (const command of result.commands) applyCommand(game, command);
        return { seed, game, log: adapter.logOf(game) };
    }
    throw new Error('解ける配置が見つからない');
}

describe('オンライン（同じ配牌で上がりの早さを競う）の定義', () => {
    it('ロビーの設定はマークの種類・時間・CPU の強さ。知らない値は断る', () => {
        expect(definition.settings.defaults()).toEqual({ rule: 'spider', suits: 1, minutes: 20, open: 0, small: 0, cpuLevel: 'normal' });
        expect(definition.settings.validate({ suits: 4, minutes: 10 }, definition.settings.defaults())).toEqual({ rule: 'spider', suits: 4, minutes: 10, open: 0, small: 0, cpuLevel: 'normal' });
        expect(() => definition.settings.validate({ suits: 3 }, definition.settings.defaults())).toThrow(GameError);
        expect(() => definition.settings.validate({ minutes: 5 }, definition.settings.defaults())).toThrow(GameError);
    });

    it('最小の人数は既定のまま（ひとりでは始められない）', () => {
        expect(definition.minHumans).toBeUndefined();
    });

    it('記録の文字は、操作と行き来できる', () => {
        for (const command of [{ type: 'deal' }, { type: 'move', from: 3, to: 7, count: 1 }, { type: 'move', from: 0, to: 5, count: 2 }, { type: 'move', from: 9, to: 0, count: 13 }]) {
            expect(decodeCommand(encodeCommand(command))).toEqual(command);
        }
        const bad = ['', 'x', '3', 'dd', '37x', '3a', '37123', 5, null];
        expect(bad.filter(token => { try { decodeCommand(token); return false; } catch { return true; } })).toHaveLength(bad.length);
    });

    it('同じシードで同じ配牌。マークの種類で配牌のマークが変わる', () => {
        const a = adapter.create({ seed: 11, settings: settings(1) });
        const b = adapter.create({ seed: 11, settings: settings(1) });
        expect(a.stock).toEqual(b.stock);
        expect(a.tableau).toEqual(b.tableau);
        expect(adapter.create({ seed: 11, settings: settings(4) }).suits).toBe(4);
        const game = adapter.create({ seed: 11, settings: settings(2) });
        expect(adapter.replay({ seed: 11, settings: settings(2), log: [] }).suits).toBe(2);
        expect(adapter.replay({ seed: 11, settings: settings(2), log: [] }).tableau).toEqual(game.tableau);
    });

    it('記録を再生すると、同じ局面になる（配るも含む）', () => {
        const { seed, game, log } = solvedLog();
        expect(log).toContain('d');
        const replayed = adapter.replay({ seed, settings: settings(), log });
        expect(replayed.tableau).toEqual(game.tableau);
        expect(replayed.sets).toEqual(game.sets);
    });

    it('動かせない手・配れないとき・知らない文字・上がったあとの手を含む記録は再生しない', () => {
        expect(() => adapter.replay({ seed: 5, settings: settings(), log: ['00'] })).toThrow(); // 同じ列
        expect(() => adapter.replay({ seed: 5, settings: settings(), log: ['zz'] })).toThrow();
        expect(() => adapter.replay({ seed: 5, settings: settings(), log: 'd' })).toThrow();
        expect(() => adapter.replay({ seed: 5, settings: settings(), log: new Array(6).fill('d') })).toThrow(); // 山札は5回まで
        const { seed, log } = solvedLog();
        expect(adapter.replay({ seed, settings: settings(), log }).won).toBe(true);
        expect(() => adapter.replay({ seed, settings: settings(), log: [...log, 'd'] })).toThrow();
    });

    it('上がると cleared。結果の文は、上がりなら手数、途中ならそろえた組の数', () => {
        const { seed, game, log } = solvedLog();
        const measure = adapter.measure(adapter.replay({ seed, settings: settings(), log }));
        expect(measure).toEqual({ score: SETS * 100 + 44, sets: SETS, done: true, cleared: true, moves: game.commands.length });
        expect(formatMeasure(measure)).toBe(`上がり（${game.commands.length}手）`);
        expect(formatMeasure({ sets: 3, cleared: false, moves: 30 })).toBe('3/8組');
        // 組が増えると点が大きく上がり、表にした札だけでも少し上がる
        const start = adapter.measure(adapter.create({ seed, settings: settings() }));
        expect(start).toMatchObject({ score: 0, sets: 0, done: false, cleared: false });
    });

    it('上がった人が先、上がれなかった人はそろえた組・表にした札の順に並ぶ', () => {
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
        const partial = createGame({ seed, suits: 1 });
        for (const command of solve(partial, { maxNodes: 30000 }).commands.slice(0, 60)) applyCommand(partial, command);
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
                const game = definition.create({ players: [{ name: 'CPU', isCPU: true }, { name: 'あお' }], settings: { suits: 1, minutes: 10, cpuLevel }, random, now: 0 });
                total += game.players[0].plan.at(-1)?.measure.score ?? 0;
            }
            return total;
        };
        expect(scoreAtPlan('strong')).toBeGreaterThan(scoreAtPlan('easy'));
        // 手順が見つからない配牌（4種類）でも、止まる
        const game = adapter.create({ seed: 3, settings: settings(4) });
        let steps = 0;
        while (adapter.cpu.step(game, { level: 'strong', random: Math.random }) !== false && steps < 20000) steps++;
        expect(steps).toBeLessThan(20000);
    });
});
