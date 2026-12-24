import { describe, it, expect } from 'vitest';
import { GameError } from 'netplay-kit/server/room-service.js';
import definition from '../server/src/game-definition.js';
import adapter, { formatMeasure } from '../public/js/race-adapter.js';
import { createGame, applyCommand, legalDirs, DIRS, DIR_CODES } from '../public/js/game.js';

describe('オンライン（同じ盤で得点を競う）の定義', () => {
    it('ロビーの設定は難しさ・時間・CPU の強さ。知らない値は断る', () => {
        expect(definition.settings.defaults()).toEqual({ level: 'normal', minutes: 3, variant: 'classic', cpuLevel: 'normal', play: 'race' });
        expect(definition.settings.validate({ level: 'hard', minutes: 5 }, definition.settings.defaults())).toEqual({ level: 'hard', minutes: 5, variant: 'classic', cpuLevel: 'normal', play: 'race' });
        expect(() => definition.settings.validate({ level: 'expert' }, definition.settings.defaults())).toThrow(GameError);
        expect(() => definition.settings.validate({ minutes: 4 }, definition.settings.defaults())).toThrow(GameError);
    });

    it('記録は U・R・D・L だけ。1手戻す（Z）と、動かせない向きの手を含む記録は再生しない', () => {
        const settings = { level: 'normal', minutes: 3 };
        const game = createGame({ seed: 7, level: 'normal' });
        for (const dir of ['left', 'up', 'right', 'down', 'left']) applyCommand(game, { type: 'move', dir });
        const log = game.commands;
        expect(adapter.replay({ seed: 7, settings, log }).score).toBe(game.score);
        expect(() => adapter.replay({ seed: 7, settings, log: `${log}Z` })).toThrow();
        // 動かせない向きが出るまで進め、その向きの手を足した記録は断る
        const stuck = createGame({ seed: 7, level: 'normal' });
        let bad = null;
        for (let i = 0; i < 200 && !bad; i++) {
            const legal = legalDirs(stuck.board, stuck.size);
            const illegal = DIRS.find(dir => !legal.includes(dir));
            if (illegal) bad = stuck.commands + DIR_CODES[illegal];
            else applyCommand(stuck, { type: 'move', dir: legal[0] });
        }
        expect(bad).not.toBeNull();
        expect(() => adapter.replay({ seed: 7, settings, log: bad })).toThrow();
    });

    it('結果の文は、得点と最大のタイル', () => {
        expect(formatMeasure({ score: 12345, tile: 512 })).toBe('12,345点・512');
        expect(formatMeasure({ score: 0, tile: 0 })).toBe('0点');
    });

    it('CPU はつよいほど、同じ時間で得点が高い（同じシードの平均）', () => {
        const scoreOf = (cpuLevel) => {
            let total = 0;
            for (let seed = 1; seed <= 3; seed++) {
                let state = seed;
                const random = () => ((state = (state * 48271) % 2147483647) / 2147483647);
                const game = definition.create({ players: [{ name: 'CPU', isCPU: true }, { name: 'あお' }], settings: { level: 'normal', minutes: 3, cpuLevel }, random, now: 0 });
                total += game.players[0].plan.at(-1)?.measure.score ?? 0;
            }
            return total;
        };
        expect(scoreOf('strong')).toBeGreaterThan(scoreOf('easy'));
    });
});
