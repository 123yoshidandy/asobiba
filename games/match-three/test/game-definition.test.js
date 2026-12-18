import { describe, it, expect } from 'vitest';
import { GameError } from 'netplay-kit/server/room-service.js';
import definition from '../server/src/game-definition.js';
import adapter, { formatMeasure } from '../public/js/race-adapter.js';
import { createGame, applyCommand, findMoves, SCORE_MOVES } from '../public/js/game.js';

const settings = { minutes: 3 };

// 消せる手を、先頭から n 手指した盤（記録も返す）
function play(seed, n) {
    const game = adapter.create({ seed, settings });
    for (let i = 0; i < n && !game.over; i++) {
        const move = findMoves(game.board)[0];
        applyCommand(game, { type: 'move', ...move, t: null });
    }
    return game;
}

describe('オンライン（同じ盤で競う）の定義', () => {
    it('ロビーの設定は時間・CPU の強さ。知らない値は断る。人間は2人以上', () => {
        expect(definition.settings.defaults()).toEqual({ minutes: 5, cpuLevel: 'normal' });
        expect(definition.settings.validate({ minutes: 10 }, definition.settings.defaults())).toEqual({ minutes: 10, cpuLevel: 'normal' });
        expect(() => definition.settings.validate({ minutes: 4 }, definition.settings.defaults())).toThrow(GameError);
        expect(definition.minHumans).toBeUndefined();
    });

    it('同じシードで同じ盤・同じ新しい宝石の出かた（記録の再生で同じ得点になる）', () => {
        expect(createGame({ seed: 5, mode: 'score' }).board).toEqual(createGame({ seed: 5, mode: 'score' }).board);
        const game = play(21, 12);
        const log = JSON.parse(JSON.stringify(adapter.logOf(game)));
        const again = adapter.replay({ seed: 21, settings, log });
        expect(again.board).toEqual(game.board);
        expect(adapter.measure(again)).toEqual(adapter.measure(game));
        expect(adapter.measure(game).score).toBeGreaterThan(0);
    });

    it('記録は4桁の文字列の配列。元に戻った手（何も消えない入れ替え）は入らない', () => {
        const game = adapter.create({ seed: 3, settings });
        const before = findMoves(game.board).length;
        expect(before).toBeGreaterThan(0);
        // 隣り合うが消えない入れ替えを探して指す
        let reverted = null;
        for (let y = 0; y < 8 && !reverted; y++) for (let x = 0; x < 7 && !reverted; x++) {
            if (!findMoves(game.board).some(m => m.x1 === x && m.y1 === y && m.x2 === x + 1 && m.y2 === y)) reverted = { x1: x, y1: y, x2: x + 1, y2: y };
        }
        expect(applyCommand(game, { type: 'move', ...reverted, t: null }).ok).toBe(false);
        expect(adapter.logOf(game)).toEqual([]);
        const move = findMoves(game.board)[0];
        applyCommand(game, { type: 'move', ...move, t: null });
        expect(adapter.logOf(game)).toEqual([`${move.x1}${move.y1}${move.x2}${move.y2}`]);
    });

    it('再生が断る記録：配列でない・形が違う・盤の外・何も消えない手・時間つきの操作・30手のあとの手', () => {
        const game = play(8, 1);
        const ok = adapter.logOf(game);
        expect(adapter.replay({ seed: 8, settings, log: ok }).moves).toBe(1);
        const bad = (log) => expect(() => adapter.replay({ seed: 8, settings, log })).toThrow();
        bad('0001');
        bad(['00010']);
        bad(['0008']);
        bad(['abcd']);
        bad([{ type: 'move', x1: 0, y1: 0, x2: 1, y2: 0, t: null }]);
        bad([{ type: 'end', t: 100 }]);
        bad(['0000']); // 同じマス
        bad(['0022']); // 隣り合わない
        const full = play(8, SCORE_MOVES);
        expect(full.over).toBe(true);
        bad([...adapter.logOf(full), '0001']);
    });

    it('消えない入れ替えの記録は断る', () => {
        const game = adapter.create({ seed: 4, settings });
        const moves = findMoves(game.board);
        let dud = null;
        for (let y = 0; y < 8 && !dud; y++) for (let x = 0; x < 7 && !dud; x++) {
            if (!moves.some(m => m.x1 === x && m.y1 === y && m.x2 === x + 1 && m.y2 === y)) dud = `${x}${y}${x + 1}${y}`;
        }
        expect(() => adapter.replay({ seed: 4, settings, log: [dud] })).toThrow();
    });

    it('30手を使い切ると確定（done）。結果の文は得点と手数', () => {
        const game = play(30, SCORE_MOVES);
        expect(adapter.measure(game)).toMatchObject({ done: true, moves: SCORE_MOVES });
        expect(adapter.cpu.step(game, { level: 'normal', random: Math.random })).toBe(false);
        expect(formatMeasure({ score: 1234, moves: 7 })).toBe('1,234点・7手');
    });

    it('CPU はつよいほど、同じ時間の終わりの得点が高い傾向（同じシードの合計。やさしい < つよい）', () => {
        const scoreOf = (cpuLevel) => {
            let total = 0;
            for (let seed = 1; seed <= 12; seed++) {
                let state = seed;
                const random = () => ((state = (state * 48271) % 2147483647) / 2147483647);
                const game = definition.create({ players: [{ name: 'CPU1', isCPU: true }, { name: 'あお' }], settings: { minutes: 10, cpuLevel }, random, now: 0 });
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
        expect(steps).toBe(SCORE_MOVES);
    });
});
