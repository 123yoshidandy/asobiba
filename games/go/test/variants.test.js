import { describe, it, expect } from 'vitest';
import Game, { resultText } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { decide, runCpuStep } from '../public/js/cpu-player.js';
import { neighbors, createBoard, tryMove, legalMoves } from '../public/js/rules.js';
import { FastBoard } from '../public/js/engine.js';
import { createRandom } from '../public/js/random.js';
import { resultCode } from '../public/js/sgf.js';
import definition from '../server/src/game-definition.js';
import { players, newGame, setPosition, at } from './helpers.js';

// 白1子がアタリの局面（黒が (1,2) に打つと取れる）
const atari = ['..X......', '.XO......', '..X......', ...Array(6).fill('.........')];
const position = (goal) => setPosition(newGame([false, false], { size: 9, capture: goal }), ['.X.......', 'XO.......', '.X.......', ...Array(6).fill('.........')]);

describe('石取り', () => {
    it('決めた数を取ったら、その場で勝ち。記録から同じ状態になる', () => {
        const game = new Game(players([false, false]), { size: 9, capture: 1 });
        [[0, 0, 1], [1, 1, 1], [0, 1, 0], [1, 8, 8], [0, 2, 1], [1, 8, 7], [0, 1, 2]].forEach(([seat, r, c]) => {
            expect(game.applyCommand(seat, { type: 'move', sq: at(9, r, c) })).toBe(true);
        });
        expect(game.phase).toBe('end');
        expect(game.result).toEqual({ winner: 0, reason: 'capture', score: null });
        const view = createGameView(game, 1);
        expect(view.score).toBe(null);
        expect(resultText({ result: view.result })).toBe('黒の石取り勝ち');
        expect(resultCode(game.result)).toBe('B+');
        const { players: list, options, commands } = game.persist();
        expect(Game.replay(list, options, commands).result).toEqual(game.result);
    });

    it('数に届かなければ続く。パス2回は、取った数で決める（同じなら引き分け）', () => {
        const game = position(3);
        game.applyCommand(0, { type: 'move', sq: at(9, 1, 2) });
        expect(game.phase).toBe('play');
        game.applyCommand(1, { type: 'pass' });
        game.applyCommand(0, { type: 'pass' });
        expect(game.result).toEqual({ winner: 0, reason: 'passes', score: null });
        const even = newGame([false, false], { size: 9, capture: 3 });
        even.applyCommand(0, { type: 'pass' });
        even.applyCommand(1, { type: 'pass' });
        expect(even.result.winner).toBe(null);
        expect(resultText(even)).toBe('引き分け');
    });

    it('CPU は勝ちになる取りを打ち、自分の石がアタリなら放っておかない', () => {
        expect(decide(createGameView(position(1), 0), 'easy')).toEqual({ type: 'move', sq: at(9, 1, 2) });
        const game = setPosition(newGame([false, false], { size: 9, capture: 1 }), atari, 1);
        game.board[at(9, 0, 2)] = 1;
        game.board[at(9, 1, 3)] = 0;
        const command = decide(createGameView(game, 1), 'normal');
        expect(command).toEqual({ type: 'move', sq: at(9, 1, 3) });
    });

    it('CPU どうしの対局が最後まで進む', () => {
        const game = newGame([true, true], { size: 9, capture: 3 });
        game.players.forEach(p => { p.cpuLevel = 'easy'; });
        let steps = 0;
        while (!game.isOver() && steps++ < 400) runCpuStep(game);
        expect(game.isOver()).toBe(true);
    });

    it('9路以外と置き石は断る。部屋では 9路にする', () => {
        expect(() => new Game(players(), { size: 13, capture: 1 })).toThrow();
        expect(() => new Game(players(), { size: 9, capture: 2 })).toThrow();
        const create = (settings) => definition.create({ players: [{ name: 'A' }, { name: 'B' }], settings, firstSeat: 0, now: 0 });
        expect(create({ size: '19', variant: 'capture5' }).options).toEqual({ size: 9, komi: 0, handicap: 0, capture: 5 });
        expect(create({ size: '13' }).options).toEqual({ size: 13, komi: 6.5, handicap: 0 });
    });
});

describe('一色碁', () => {
    it('ルールは同じで、ビューの設定に入る（両方の画面で同じ見せ方になる）', () => {
        const game = definition.create({ players: [{ name: 'A' }, { name: 'B' }], settings: { size: '9', variant: 'onecolor' }, firstSeat: 0, now: 0 });
        expect(createGameView(game, 0).options.oneColor).toBe(true);
        expect(createGameView(game, 1).options.oneColor).toBe(true);
        expect(game.options.komi).toBe(6.5);
    });
});

describe('2手ずつ', () => {
    const create = (settings) => definition.create({ players: [{ name: 'A' }, { name: 'B' }], settings, firstSeat: 0, now: 0 });
    const move = (game, seat, r, c) => game.applyCommand(seat, { type: 'move', sq: at(9, r, c) });

    it('最初の手番だけ1子で、あとは2子。記録から同じ状態になる', () => {
        const game = create({ size: '9', variant: 'double' });
        expect(game.options.double).toBe(true);
        expect(move(game, 0, 2, 2)).toBe(true);
        expect(game.current).toBe(1);
        expect(move(game, 1, 6, 6)).toBe(true);
        expect(game.current).toBe(1);
        expect(createGameView(game, 1).turn).toEqual({ used: 1, left: 1 });
        expect(move(game, 1, 6, 5)).toBe(true);
        expect(game.current).toBe(0);
        const { players: list, options, commands } = game.persist();
        expect(Game.replay(list, options, commands).board).toEqual(game.board);
    });

    it('手番の途中のパスは番を渡すだけで、終局には数えない', () => {
        const game = create({ size: '9', variant: 'double' });
        move(game, 0, 2, 2);
        move(game, 1, 6, 6);
        game.applyCommand(1, { type: 'pass' });
        expect(game.passes).toBe(0);
        game.applyCommand(0, { type: 'pass' });
        expect(game.phase).toBe('play');
        game.applyCommand(1, { type: 'pass' });
        expect(game.phase).toBe('scoring');
    });

    it('CPU どうしの対局が、3つの強さで打てて、最後まで進む', () => {
        for (const level of ['normal', 'strong']) {
            const game = newGame([true, true], { size: 9, double: true });
            game.players[0].cpuLevel = level;
            runCpuStep(game);
            expect(game.moveNumber).toBe(1);
        }
        const game = newGame([true, true], { size: 9, double: true });
        game.players.forEach(p => { p.cpuLevel = 'easy'; });
        let steps = 0;
        while (!game.isOver() && steps++ < 600) runCpuStep(game);
        expect(game.isOver()).toBe(true);
    });

    it('石取りとは組み合わせない。設定のない保存は、1子ずつ', () => {
        expect(() => new Game(players(), { size: 9, capture: 1, double: true })).toThrow();
        expect(new Game(players(), { size: 9 }).options.double).toBeUndefined();
    });
});

describe('端つながり', () => {
    const create = (settings) => definition.create({ players: [{ name: 'A' }, { name: 'B' }], settings, firstSeat: 0, now: 0 });

    it('隅の石は、反対の端も隣。4方向をふさぐと取れる', () => {
        expect(neighbors(9, true)[0].sort((a, b) => a - b)).toEqual([1, 8, 9, 72]);
        expect(neighbors(9)[0]).toEqual([9, 1]);
        const board = createBoard(9);
        board[0] = 2;
        for (const sq of [1, 8, 9]) board[sq] = 1;
        const res = tryMove(board, 9, 72, 1, -1, true);
        expect(res.captured).toEqual([0]);
        expect(tryMove(board, 9, 72, 1).captured).toEqual([]);
    });

    it('9路・13路だけで、置き石はなし。部屋で19路を選んでいたら13路にする', () => {
        expect(() => new Game(players(), { size: 19, torus: true })).toThrow();
        expect(() => new Game(players(), { size: 9, torus: true, handicap: 2 })).toThrow();
        expect(create({ size: '19', variant: 'torus' }).options).toEqual({ size: 13, komi: 6.5, handicap: 0, torus: true });
        expect(definition.settings.validate({ variant: 'torus' }, { size: '19', variant: 'normal', clock: 'none', level: 'normal' }).size).toBe('13');
        expect(new Game(players(), { size: 9 }).options.torus).toBeUndefined();
    });

    it('速い盤の打てる点と取りは、ルールと同じ', () => {
        const random = createRandom(5);
        const fast = new FastBoard(9, true);
        let board = createBoard(9);
        let ko = -1;
        for (let i = 0; i < 300; i++) {
            const color = i % 2 + 1;
            const legal = legalMoves(board, 9, color, ko, true);
            expect(fast.points.map((p, sq) => sq).filter(sq => fast.isLegal(fast.points[sq], color))).toEqual(legal);
            if (!legal.length) break;
            const sq = legal[Math.floor(random() * legal.length)];
            const res = tryMove(board, 9, sq, color, ko, true);
            expect(fast.play(fast.points[sq], color)).toBe(res.captured.length);
            board = res.board;
            ko = res.ko;
        }
    });

    it('CPU どうしの対局が最後まで進み、記録から同じ盤になる', () => {
        const game = newGame([true, true], { size: 9, torus: true });
        game.players.forEach(p => { p.cpuLevel = 'easy'; });
        let steps = 0;
        while (!game.isOver() && steps++ < 600) runCpuStep(game);
        expect(game.isOver()).toBe(true);
        const { players: list, options, commands } = game.persist();
        expect(Game.replay(list, options, commands).board).toEqual(game.board);
    });
});
