import { describe, it, expect } from 'vitest';
import { GameError } from 'netplay-kit/server/room-service.js';
import definition from '../server/src/game-definition.js';
import adapter, { formatMeasure } from '../public/js/race-adapter.js';
import { createGame, applyCommand, legalMoves } from '../public/js/game.js';

const settings = { moves: 10, minutes: 3 };

// 動かせる手を、先頭から n 手指した盤
function play(seed, n, opts = settings) {
    const game = adapter.create({ seed, settings: opts });
    for (let i = 0; i < n && !game.over; i++) {
        const { a, b } = legalMoves(game)[0];
        applyCommand(game, { type: 'swap', a, b });
    }
    return game;
}

describe('オンライン（同じ盤で競う）の定義', () => {
    it('ロビーの設定は手数・時間・CPU の強さ。知らない値は断る。人間は2人以上', () => {
        expect(definition.settings.defaults()).toEqual({ moves: 20, minutes: 5, cpuLevel: 'normal' });
        expect(definition.settings.validate({ moves: 30, minutes: 10 }, definition.settings.defaults())).toEqual({ moves: 30, minutes: 10, cpuLevel: 'normal' });
        expect(() => definition.settings.validate({ moves: 15 }, definition.settings.defaults())).toThrow(GameError);
        expect(() => definition.settings.validate({ minutes: 4 }, definition.settings.defaults())).toThrow(GameError);
        expect(definition.minHumans).toBeUndefined();
    });

    it('同じシードで同じ盤・同じ新しい和菓子の出かた（記録の再生で同じ得点・同じ盤になる）。手数が設定で変わる', () => {
        expect(createGame({ seed: 5, mode: 'moves' }).tiles).toEqual(createGame({ seed: 5, mode: 'moves' }).tiles);
        const game = play(21, 8);
        const log = JSON.parse(JSON.stringify(adapter.logOf(game)));
        const again = adapter.replay({ seed: 21, settings, log });
        expect(again.tiles).toEqual(game.tiles);
        expect(adapter.measure(again)).toEqual(adapter.measure(game));
        expect(adapter.measure(game).score).toBeGreaterThan(0);
        expect(adapter.create({ seed: 21, settings: { moves: 30, minutes: 5 } }).movesLimit).toBe(30);
    });

    it('記録は \'a-b\' の文字列の配列。並ばずに戻った手は入らない', () => {
        const log = adapter.logOf(play(3, 2));
        expect(log).toHaveLength(2);
        log.forEach(item => expect(item).toMatch(/^\d{1,2}-\d{1,2}$/));
    });

    it('再生が断る記録：配列でない・形が違う・盤の外・並ばない手・end・手数を使い切ったあとの手', () => {
        const ok = adapter.logOf(play(8, 1));
        expect(adapter.replay({ seed: 8, settings, log: ok }).moves).toBe(1);
        const bad = (log) => expect(() => adapter.replay({ seed: 8, settings, log })).toThrow();
        bad('0-1');
        bad(['0,1']);
        bad(['0-100']);
        bad(['0-49']);
        bad([{ type: 'swap', a: 0, b: 1 }]);
        bad([{ type: 'end' }]);
        bad(['0-0']);
        bad(['0-2']); // 隣り合わない
        const game = adapter.create({ seed: 8, settings });
        const moves = legalMoves(game);
        const dud = [...Array(48).keys()].map(a => [a, a + 1]).find(([a, b]) => b % 7 !== 0 && !moves.some(m => m.a === a && m.b === b));
        bad([`${dud[0]}-${dud[1]}`]); // 隣り合うが、並ばない
        const full = play(8, settings.moves);
        expect(full.over).toBe(true);
        const next = legalMoves(full)[0];
        bad([...adapter.logOf(full), `${next.a}-${next.b}`]);
    });

    it('決めた手数を使い切ると確定（done）。結果の文は得点と手数', () => {
        const game = play(30, settings.moves);
        expect(adapter.measure(game)).toMatchObject({ done: true, moves: settings.moves });
        expect(adapter.cpu.step(game, { level: 'normal', random: Math.random })).toBe(false);
        expect(formatMeasure({ score: 1234, moves: 7 })).toBe('1,234点・7手');
    });

    it('CPU はつよいほど、同じ時間の終わりの得点が高い傾向（同じシードの合計。やさしい < つよい）', () => {
        const scoreOf = (cpuLevel) => {
            let total = 0;
            for (let seed = 1; seed <= 12; seed++) {
                let state = seed;
                const random = () => ((state = (state * 48271) % 2147483647) / 2147483647);
                const game = definition.create({ players: [{ name: 'CPU1', isCPU: true }, { name: 'あお' }], settings: { moves: 20, minutes: 10, cpuLevel }, random, now: 0 });
                total += game.players[0].plan.at(-1)?.measure.score ?? 0;
            }
            return total;
        };
        expect(scoreOf('strong')).toBeGreaterThan(scoreOf('easy'));
    });

    it('CPU の1手は有限で、手が尽きたら false を返す', () => {
        const game = adapter.create({ seed: 2, settings });
        let steps = 0;
        while (adapter.cpu.step(game, { level: 'strong', random: Math.random })) steps++;
        expect(steps).toBe(settings.moves);
    });
});
