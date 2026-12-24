import { describe, it, expect } from 'vitest';
import { GameError } from 'netplay-kit/server/room-service.js';
import definition from '../server/src/game-definition.js';
import adapter, { formatMeasure, encodeCommand, decodeCommand } from '../public/js/race-adapter.js';
import { createGame, applyCommand, CARDS } from '../public/js/game.js';
import { solve } from '../public/js/solver.js';
import { createSoloRace, checkSoloRaceCommand, applySoloRaceCommand, standings } from '../public/js/solo-race/solo-race.js';

const settings = () => ({ minutes: 20 });
const SOLVABLE_SEEDS = [16, 33, 41]; // ソルバーが調べる局面 30000 までに上がりを見つけるシード

// ソルバーの手順で上がりまで進めた記録
function solvedLog() {
    for (const seed of SOLVABLE_SEEDS) {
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
        expect(definition.settings.defaults()).toEqual({ minutes: 20, rule: 'standard', cpuLevel: 'normal' });
        expect(definition.settings.validate({ minutes: 10 }, definition.settings.defaults())).toEqual({ minutes: 10, rule: 'standard', cpuLevel: 'normal' });
        expect(() => definition.settings.validate({ minutes: 5 }, definition.settings.defaults())).toThrow(GameError);
        expect(() => definition.settings.validate({ minutes: 'x' }, definition.settings.defaults())).toThrow(GameError);
    });

    it('最小の人数は既定のまま（ひとりでは始められない）', () => {
        expect(definition.minHumans).toBeUndefined();
    });

    it('記録の文字は、操作と行き来できる', () => {
        for (const command of [{ type: 'draw' }, { type: 'move', from: 'w', to: 3 }, { type: 'move', from: 2, to: 5 }, { type: 'found', from: 'w' }, { type: 'found', from: 4 }]) {
            expect(decodeCommand(encodeCommand(command))).toEqual(command);
        }
        const bad = ['', 'x', '3', 'dd', 'ww', 'f', 'fx', 'f12', '123', 'w3x', 5, null];
        expect(bad.filter(token => { try { decodeCommand(token); return false; } catch { return true; } })).toHaveLength(bad.length);
    });

    it('同じシードで同じ配牌', () => {
        const a = adapter.create({ seed: 11, settings: settings() });
        const b = adapter.create({ seed: 11, settings: settings() });
        expect(a.stock).toEqual(b.stock);
        expect(a.tableau).toEqual(b.tableau);
        expect(adapter.create({ seed: 12, settings: settings() }).tableau).not.toEqual(a.tableau);
    });

    it('記録を再生すると、同じ局面になる（めくる・組札へ積むも含む）', () => {
        const { seed, game, log } = solvedLog();
        expect(log).toContain('d');
        expect(log.some(token => token.startsWith('f'))).toBe(true);
        const replayed = adapter.replay({ seed, settings: settings(), log });
        expect(replayed.found).toEqual(game.found);
        expect(replayed.waste).toEqual(game.waste);
    });

    it('動かせない手・めくれないとき・知らない文字・上がったあとの手を含む記録は再生しない', () => {
        expect(() => adapter.replay({ seed: 5, settings: settings(), log: ['w0'] })).toThrow(); // めくる前の捨て札から動かせない
        expect(() => adapter.replay({ seed: 5, settings: settings(), log: ['00'] })).toThrow(); // 同じ列
        expect(() => adapter.replay({ seed: 5, settings: settings(), log: ['zz'] })).toThrow();
        expect(() => adapter.replay({ seed: 5, settings: settings(), log: 'd' })).toThrow();
        expect(() => adapter.replay({ seed: 5, settings: settings(), log: new Array(65).fill('d') })).toThrow(); // 山札は64枚
        const { seed, log } = solvedLog();
        expect(adapter.replay({ seed, settings: settings(), log }).won).toBe(true);
        expect(() => adapter.replay({ seed, settings: settings(), log: [...log, 'd'] })).toThrow();
    });

    it('上がると cleared。結果の文は、上がりなら手数、途中なら組札の枚数', () => {
        const { seed, game, log } = solvedLog();
        const measure = adapter.measure(adapter.replay({ seed, settings: settings(), log }));
        expect(measure).toEqual({ score: CARDS, done: true, cleared: true, moves: game.commands.length });
        expect(formatMeasure(measure)).toBe(`上がり（${game.commands.length}手）`);
        expect(formatMeasure({ score: 7, cleared: false, moves: 30 })).toBe('7/104枚');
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
        const partial = createGame({ seed });
        for (const command of solve(partial, { maxNodes: 30000 }).commands.slice(0, 150)) applyCommand(partial, command);
        expect(adapter.measure(partial).score).toBeGreaterThan(0);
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
            for (let seed = 1; seed <= 3; seed++) {
                let state = seed;
                const random = () => ((state = (state * 48271) % 2147483647) / 2147483647);
                const game = definition.create({ players: [{ name: 'CPU', isCPU: true }, { name: 'あお' }], settings: { minutes: 10, cpuLevel }, random, now: 0 });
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
