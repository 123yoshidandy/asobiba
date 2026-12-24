import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { KING, GUARD, ELEPHANT, HORSE, CHARIOT, CANNON, PAWN, CHO, HAN, FORMATIONS, startBoard, pseudoMovesFrom, legalMovesFrom, inCheck, facing, pointsOf, piece } from '../public/js/rules.js';
import { boardOf, sq, newGame, started, gameWith, move } from './helpers.js';

const targets = (board, from) => pseudoMovesFrom(board, from, []).sort((a, b) => a - b);
const cells = (...list) => list.map(([r, c]) => sq(r, c)).sort((a, b) => a - b);

describe('並び', () => {
    it('漢が先に選び、次に楚が選んで、楚の番で始まる', () => {
        const game = newGame([false, false]);
        expect(game.phase).toBe('setup');
        expect(game.current).toBe(1);
        expect(game.applyCommand(0, { type: 'setup', formation: 0 })).toBe(false);
        expect(game.applyCommand(1, { type: 'move', from: 0, to: 9 })).toBe(false);
        expect(game.applyCommand(1, { type: 'setup', formation: 4 })).toBe(false);
        expect(game.applyCommand(1, { type: 'setup', formation: 1 })).toBe(true);
        expect(game.applyCommand(0, { type: 'setup', formation: 2 })).toBe(true);
        expect(game.phase).toBe('play');
        expect(game.current).toBe(0);
        expect(game.board.filter(Boolean)).toHaveLength(32);
    });

    it('並びは自分から見た左右で置く', () => {
        const board = startBoard([FORMATIONS.indexOf('HEHE'), FORMATIONS.indexOf('HEHE')]);
        expect(board[sq(9, 1)]).toBe(piece(HORSE, CHO));
        expect(board[sq(9, 2)]).toBe(piece(ELEPHANT, CHO));
        expect(board[sq(0, 7)]).toBe(piece(HORSE, HAN));
        expect(board[sq(0, 6)]).toBe(piece(ELEPHANT, HAN));
    });
});

describe('駒の動き', () => {
    it('王と士は、宮の線に沿って1歩', () => {
        const board = boardOf([[KING, CHO, 8, 4]]);
        expect(targets(board, sq(8, 4))).toHaveLength(8);
        const corner = boardOf([[GUARD, CHO, 9, 3]]);
        expect(targets(corner, sq(9, 3))).toEqual(cells([8, 3], [8, 4], [9, 4]));
        const edge = boardOf([[GUARD, CHO, 8, 3]]);
        expect(targets(edge, sq(8, 3))).toEqual(cells([7, 3], [9, 3], [8, 4]));
    });

    it('車は、宮の斜めの線も進む', () => {
        const board = boardOf([[CHARIOT, CHO, 2, 3]]);
        expect(targets(board, sq(2, 3))).toEqual(expect.arrayContaining(cells([1, 4], [0, 5])));
    });

    it('砲は、砲でない駒をちょうど1つ跳び越える。砲は取れない', () => {
        const board = boardOf([[CANNON, CHO, 7, 0], [PAWN, CHO, 7, 2], [HORSE, HAN, 7, 5]]);
        expect(targets(board, sq(7, 0))).toEqual(cells([7, 3], [7, 4], [7, 5]));
        board[sq(7, 5)] = piece(CANNON, HAN);
        expect(targets(board, sq(7, 0))).toEqual(cells([7, 3], [7, 4]));
        board[sq(7, 2)] = piece(CANNON, HAN);
        expect(targets(board, sq(7, 0))).toEqual([]);
        expect(targets(boardOf([[CANNON, CHO, 5, 4]]), sq(5, 4))).toEqual([]);
    });

    it('砲は、宮の斜めの線でも跳ぶ', () => {
        const board = boardOf([[CANNON, CHO, 9, 3], [GUARD, CHO, 8, 4]]);
        expect(targets(board, sq(9, 3))).toEqual(expect.arrayContaining(cells([7, 5])));
        board[sq(8, 4)] = piece(CANNON, HAN);
        expect(targets(board, sq(9, 3))).not.toContain(sq(7, 5));
    });

    it('馬と象は、途中の駒で足が止まる', () => {
        const horse = boardOf([[HORSE, CHO, 5, 4]]);
        expect(targets(horse, sq(5, 4))).toHaveLength(8);
        horse[sq(4, 4)] = piece(PAWN, CHO);
        expect(targets(horse, sq(5, 4))).toHaveLength(6);
        const elephant = boardOf([[ELEPHANT, CHO, 5, 4]]);
        expect(targets(elephant, sq(5, 4))).toEqual(expect.arrayContaining(cells([2, 2], [2, 6])));
        elephant[sq(3, 3)] = piece(PAWN, HAN);   // 左上の2点目
        expect(targets(elephant, sq(5, 4))).not.toContain(sq(2, 2));
        expect(targets(elephant, sq(5, 4))).toContain(sq(2, 6));
    });

    it('卒は前と横。相手の宮では斜め前にも進める', () => {
        expect(targets(boardOf([[PAWN, CHO, 5, 4]]), sq(5, 4))).toEqual(cells([4, 4], [5, 3], [5, 5]));
        expect(targets(boardOf([[PAWN, CHO, 2, 3]]), sq(2, 3))).toEqual(cells([1, 3], [2, 2], [2, 4], [1, 4]));
        expect(targets(boardOf([[PAWN, HAN, 7, 5]]), sq(7, 5))).toContain(sq(8, 4));
    });
});

describe('王手・向かい合い・点', () => {
    it('王手を外せない手は指せない。王手のあいだは休めない', () => {
        const game = gameWith(boardOf([[KING, CHO, 8, 4], [KING, HAN, 1, 3], [CHARIOT, HAN, 4, 4]]));
        expect(inCheck(game.board, CHO)).toBe(true);
        expect(game.applyCommand(0, { type: 'pass' })).toBe(false);
        expect(legalMovesFrom(game.board, sq(8, 4)).map(m => m.to)).not.toContain(sq(7, 4));
    });

    it('詰ませると勝ち', () => {
        const game = gameWith(boardOf([[KING, HAN, 0, 4], [KING, CHO, 8, 3], [CHARIOT, CHO, 5, 8], [CHARIOT, CHO, 1, 0]]));
        move(game, sq(5, 8), sq(0, 8));
        expect(game.isOver()).toBe(true);
        expect([game.winner, game.endReason]).toEqual([0, 'mate']);
    });

    it('向かい合わされた側は、解く手か受けるだけ。受けると点の多い側の勝ち', () => {
        const game = gameWith(boardOf([[KING, CHO, 8, 3], [KING, HAN, 1, 4], [CHARIOT, CHO, 9, 0]]));
        move(game, sq(8, 3), sq(8, 4));
        expect(facing(game.board)).toBe(true);
        expect(createGameView(game, 1).bikjang).toBe(true);
        for (const m of game.moves()) {
            const after = [...game.board];
            after[m.to] = after[m.from];
            after[m.from] = 0;
            expect(facing(after)).toBe(false);
        }
        expect(game.applyCommand(1, { type: 'pass' })).toBe(true);
        expect([game.winner, game.endReason]).toEqual([0, 'bikjang']);
    });

    it('点は漢に1.5点を足すので、同じ駒なら漢の勝ち', () => {
        expect(pointsOf(startBoard([0, 0]))).toEqual([72, 73.5]);
    });

    it('同じ局面が3回出たら点で決める', () => {
        const game = started([false, false]);
        for (let i = 0; i < 10 && !game.isOver(); i++) game.applyCommand(game.current, { type: 'pass' });
        expect([game.endReason, game.winner]).toEqual(['repeat', 1]);
    });

    it('王手をかけ続けた繰り返しは、かけた側の負け', () => {
        const game = gameWith(boardOf([[KING, CHO, 9, 3], [KING, HAN, 1, 4], [CHARIOT, CHO, 5, 5]]));
        const cycle = [[sq(5, 5), sq(5, 4)], [sq(1, 4), sq(1, 5)], [sq(5, 4), sq(5, 5)], [sq(1, 5), sq(1, 4)]];
        for (let i = 0; i < 12 && !game.isOver(); i++) move(game, ...cycle[i % 4]);
        expect([game.endReason, game.winner]).toEqual(['perpetual', 1]);
    });
});

describe('記録の再現', () => {
    it('保存した記録から、同じ局面になる', () => {
        const game = started([false, false]);
        for (let i = 0; i < 20 && !game.isOver(); i++) {
            const m = game.moves()[i % game.moves().length];
            move(game, m.from, m.to);
        }
        const again = Game.replay(game.persist().players, game.persist().options, game.persist().commands);
        expect(again.board).toEqual(game.board);
        expect(again.current).toBe(game.current);
    });
});
