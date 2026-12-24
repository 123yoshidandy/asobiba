import { describe, it, expect } from 'vitest';
import { createTestServer } from 'netplay-kit/server/testing.js';
import { GameError } from 'netplay-kit/server/room-service.js';
import definition from '../server/src/game-definition.js';
import adapter, { formatMeasure, startCell, encodeCommand, decodeLog } from '../public/js/race-adapter.js';
import { createGame, applyCommand, replay, LEVEL_IDS, LEVELS, MARK_FLAG } from '../public/js/game.js';

const settingsOf = (level = 'beginner') => ({ level, minutes: 3 });

// 開けるだけの手で、最後まで（勝つか負けるまで）進める
function playOut(seed, level, { max = 400 } = {}) {
    const game = adapter.create({ seed, settings: settingsOf(level) });
    const random = (() => { let s = seed || 1; return () => ((s = (s * 48271) % 2147483647) / 2147483647); })();
    for (let n = 0; n < max && game.status === 'playing'; n++) adapter.cpu.step(game, { level: 'normal', random });
    return game;
}

describe('オンライン（同じ盤を、先に開け切るのを競う）の定義', () => {
    it('ロビーの設定は難しさ・時間・CPU の強さ。知らない値は断る', () => {
        expect(definition.settings.defaults()).toEqual({ level: 'beginner', minutes: 3, torus: 'off', multi: 'off', hex: 'off', path: 'off', liar: 'off', cpuLevel: 'normal' });
        expect(definition.settings.validate({ level: 'expert', minutes: 10 }, definition.settings.defaults())).toEqual({ level: 'expert', minutes: 10, torus: 'off', multi: 'off', hex: 'off', path: 'off', liar: 'off', cpuLevel: 'normal' });
        expect(() => definition.settings.validate({ level: 'hard' }, definition.settings.defaults())).toThrow(GameError);
        expect(() => definition.settings.validate({ minutes: 4 }, definition.settings.defaults())).toThrow(GameError);
    });

    it('最小の人数は既定の2人（minHumans: 1 は宣言しない）。人間1人＋CPU では始められず、人間2人＋CPU なら始められる', async () => {
        expect(definition.minHumans).toBeUndefined();
        const server = createTestServer(definition);
        const [a] = await server.createRoom(['あお']);
        await a.send('addCpu');
        await a.send('start');
        expect(a.last('error').code).toBe('need_humans');
        const [x, y] = await createTestServer(definition).createRoom(['あお', 'みどり']);
        await x.send('addCpu');
        await x.send('start');
        expect(x.last('lobby').status).toBe('playing');
        expect(y.last('state').view.players).toHaveLength(3);
    });

    it.each(LEVEL_IDS)('同じシードなら、最初に開けるマスも地雷の置き方も同じ。最初のマスは開いていて、地雷ではない（%s）', (level) => {
        for (const seed of [1, 99, 123456789]) {
            const a = adapter.create({ seed, settings: settingsOf(level) });
            const b = adapter.create({ seed, settings: settingsOf(level) });
            expect(a).toEqual(b);
            const start = startCell(seed, level);
            expect(a.opened[start]).toBe(1);
            expect(a.mines[start]).toBe(0);
            expect(a.status).toBe('playing');
            expect(a.mines.reduce((sum, m) => sum + m, 0)).toBe(LEVELS[level].mines);
        }
    });

    it('最初の1手の場所に関係なく、地雷の置き方は同じ（全員が同じ盤）', () => {
        const a = adapter.create({ seed: 5, settings: settingsOf() });
        const b = adapter.create({ seed: 5, settings: settingsOf() });
        const closed = a.opened.findIndex((v, i) => !v && !a.mines[i]);
        applyCommand(a, { type: 'open', i: closed });
        expect(a.mines).toEqual(b.mines);
    });

    it.each(LEVEL_IDS)('記録（操作の列の文字）から、同じ局面を再現できる（%s）', (level) => {
        for (const seed of [3, 42, 777]) {
            const game = playOut(seed, level);
            // 旗も混ぜる
            const flagged = adapter.create({ seed, settings: settingsOf(level) });
            const target = flagged.opened.findIndex(v => !v);
            applyCommand(flagged, { type: 'mark', i: target, mark: MARK_FLAG });
            const log = adapter.logOf(flagged);
            expect(adapter.replay({ seed, settings: settingsOf(level), log }).marks[target]).toBe(MARK_FLAG);

            const text = adapter.logOf(game);
            const again = adapter.replay({ seed, settings: settingsOf(level), log: text });
            expect(again).toEqual(game);
            expect(decodeLog(text).map(encodeCommand).join('')).toBe(text);
            expect(adapter.measure(again)).toEqual(adapter.measure(game));
        }
    });

    it('記録の再生は、game.js の replay と同じ局面になる', () => {
        const game = playOut(11, 'intermediate');
        const direct = replay({ seed: 11, level: 'intermediate', start: startCell(11, 'intermediate'), commands: game.commands });
        expect(direct).toEqual(game);
    });

    it('通らない操作・地雷の置き方の指定（layout）・形が違う記録は断る', () => {
        const settings = settingsOf();
        const seed = 8;
        const start = startCell(seed, 'beginner');
        expect(() => adapter.replay({ seed, settings, log: `o${start};` })).toThrow(); // もう開いている
        expect(() => adapter.replay({ seed, settings, log: 'o9999;' })).toThrow(); // 盤の外
        expect(() => adapter.replay({ seed, settings, log: 'x1;' })).toThrow();
        expect(() => adapter.replay({ seed, settings, log: 'o1' })).toThrow(); // 区切りがない
        expect(() => adapter.replay({ seed, settings, log: 'o1;o2;layout' })).toThrow();
        expect(() => adapter.replay({ seed, settings, log: ['o1;'] })).toThrow();
        expect(() => adapter.replay({ seed, settings, log: 'm0.3;' })).toThrow(); // 知らない印
        const closed = createGame({ seed, level: 'beginner', start }).opened.findIndex(v => !v);
        expect(() => adapter.replay({ seed, settings, log: `m${closed}.0;` })).toThrow(); // 印がないマスの印を外す
        expect(() => adapter.replay({ seed, settings, log: `m${closed}.1;o${closed};` })).toThrow(); // 旗のマスは開けない
        // layout つきの操作（地雷の置き方を選ぶ）は、記録の形にできないので、game.js の操作として来ても再生では通らない
        const withLayout = createGame({ seed, level: 'beginner', start });
        applyCommand(withLayout, { type: 'open', i: closed, layout: 1 });
        expect(adapter.logOf(withLayout)).toBe(`o${closed};`); // 記録に残る形では layout が落ちる
    });

    it('結果：全部開けたらクリア、地雷を踏んだら負け（開けたマスの数が点）', () => {
        let won = null;
        let lost = null;
        for (let seed = 1; seed < 60 && (!won || !lost); seed++) {
            const game = adapter.create({ seed, settings: settingsOf() });
            // 地雷でないマスを全部開ける（正解を知っている手）
            const mine = playOut(seed, 'beginner');
            if (mine.status === 'lost') lost ??= mine;
            for (let i = 0; i < game.cols * game.rows; i++) {
                if (!game.mines[i] && !game.opened[i]) applyCommand(game, { type: 'open', i });
            }
            won ??= game;
        }
        expect(adapter.measure(won)).toMatchObject({ cleared: true, done: true, boom: false, score: 71, total: 71 });
        expect(lost).not.toBeNull();
        expect(adapter.measure(lost)).toMatchObject({ cleared: false, done: true, boom: true });
        expect(formatMeasure({ cleared: true, score: 71, total: 71 })).toBe('クリア');
        expect(formatMeasure({ cleared: false, score: 30, total: 71, boom: true })).toBe('30/71マス・地雷');
        expect(formatMeasure({ cleared: false, score: 5, total: 71, boom: false })).toBe('5/71マス');
    });

    it('CPU は確実な手を開けるので、つよいほど（1手が速いほど）、同じ時間で開けたマスが多い', () => {
        const progress = (cpuLevel) => {
            let total = 0;
            for (let seed = 1; seed <= 4; seed++) {
                let state = seed;
                const random = () => ((state = (state * 48271) % 2147483647) / 2147483647);
                const game = definition.create({ players: [{ name: 'CPU', isCPU: true }, { name: 'あお' }], settings: { level: 'intermediate', minutes: 3, cpuLevel }, random, now: 0 });
                total += game.players[0].plan.at(-1)?.measure.score ?? 0;
            }
            return total;
        };
        expect(progress('strong')).toBeGreaterThan(progress('easy'));
    });

    it('CPU の予定を決める時間が長くならない（上級・10分）', () => {
        let state = 7;
        const random = () => ((state = (state * 48271) % 2147483647) / 2147483647);
        const started = performance.now();
        definition.create({ players: [{ name: 'CPU', isCPU: true }, { name: 'あお' }], settings: { level: 'expert', minutes: 10, cpuLevel: 'strong' }, random, now: 0 });
        expect(performance.now() - started).toBeLessThan(3000);
    });
});
