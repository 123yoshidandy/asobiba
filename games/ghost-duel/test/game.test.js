import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { zoneOf, exitsOf } from '../public/js/rules.js';
import { players, started, setBoard, alreadyLost, move, snapshot } from './helpers.js';

describe('並べる', () => {
    it('2人が4体ずつ良いおばけを選ぶと始まる', () => {
        const game = new Game(players(), { seed: 3 });
        expect(game.actors()).toEqual([0, 1]);
        expect(game.applyCommand(0, { type: 'setup', good: [0, 1, 2] })).toBe(false);
        expect(game.applyCommand(0, { type: 'setup', good: [0, 1, 1, 2] })).toBe(false);
        expect(game.applyCommand(0, { type: 'setup', good: [0, 1, 2, 3] })).toBe(true);
        expect(game.actors()).toEqual([1]);
        expect(game.applyCommand(1, { type: 'setup', good: [4, 5, 6, 7] })).toBe(true);
        expect(game.phase).toBe('play');
        expect(zoneOf(0).map(c => game.pieces[game.board[c]].type).filter(t => t === 'good')).toHaveLength(4);
        expect(new Set([...zoneOf(0), ...zoneOf(1)]).size).toBe(16);
    });
});

describe('動かして取る', () => {
    it('縦横に1マスだけ。自分の駒のマスへは行けない', () => {
        const game = setBoard(started(), [[0, 'good', 20], [0, 'bad', 21], [1, 'bad', 3]]);
        expect(move(game, 20, 21)).toBe(false);
        expect(move(game, 20, 13)).toBe(false);
        expect(move(game, 20, 14)).toBe(true);
        expect(game.current).toBe(1);
    });

    it('相手の良いおばけを4体とも取れば勝ち', () => {
        const game = alreadyLost(setBoard(started(), [[0, 'bad', 20], [1, 'good', 14], [1, 'bad', 0]]), 1, 'good', 3);
        expect(move(game, 20, 14)).toBe(true);
        expect([game.winner, game.reason]).toEqual([0, 'goods']);
    });

    it('悪いおばけを4体取らせたら、取らせた側の勝ち', () => {
        const game = alreadyLost(setBoard(started(), [[0, 'good', 20], [1, 'good', 0], [1, 'bad', 14]]), 1, 'bad', 3);
        expect(move(game, 20, 14)).toBe(true);
        expect([game.winner, game.reason]).toEqual([1, 'bads']);
    });

    it('出口の良いおばけは外へ出せる。悪いおばけは出せない', () => {
        const [exit] = exitsOf(0);
        const bad = setBoard(started(), [[0, 'bad', exit], [1, 'bad', 20]]);
        expect(move(bad, exit, -1)).toBe(false);
        const game = setBoard(started(), [[0, 'good', exit], [1, 'bad', 20]]);
        expect(move(game, exit, -1)).toBe(true);
        expect([game.winner, game.reason]).toEqual([0, 'exit']);
    });
});

describe('記録からの再現', () => {
    it('並べ方と手から、同じ局面になる', () => {
        const game = started({ seed: 9 });
        for (let i = 0; i < 6; i++) {
            const [m] = game.moves();
            move(game, m.from, m.to);
        }
        const saved = JSON.parse(JSON.stringify(game.persist()));
        expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
    });
});

describe('ビューに隠した正体がない', () => {
    it('盤の上の相手の正体と並べ方、シードは入らない。取った駒は分かる', () => {
        const game = started({ seed: 4 });
        for (const seat of [0, 1, null]) {
            const view = createGameView(game, seat);
            view.pieces.filter(p => p.seat !== seat).forEach(p => expect(p.type).toBeNull());
            expect(JSON.stringify(view)).not.toContain('"seed"');
            expect(view.setup === null).toBe(seat === null);
        }
        const taken = setBoard(started(), [[0, 'good', 20], [1, 'bad', 14], [1, 'good', 0]]);
        move(taken, 20, 14);
        const view = createGameView(taken, 0);
        const captured = view.history.at(-1).captured;
        expect(view.pieces[captured].type).toBe('bad');
        expect(view.pieces[taken.board[0]].type).toBeNull();
    });

    it('相手の並べ方が違っても、こちらのビューは同じ', () => {
        const a = started({ seed: 2, goods: [[0, 1, 2, 3], [0, 1, 2, 3]] });
        const b = started({ seed: 2, goods: [[0, 1, 2, 3], [4, 5, 6, 7]] });
        expect(createGameView(a, 0)).toEqual(createGameView(b, 0));
    });
});
