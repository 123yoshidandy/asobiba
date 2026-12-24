import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { Position, SENTE, GOTE, FU, HI, sqOf, makeMove, makeDrop, moveTo, moveFrom, isDrop, effectiveType } from '../public/js/rules.js';
import { decide } from '../public/js/cpu-player.js';
import { createGameView } from '../public/js/game-view.js';

const annan = (sfen) => {
    const pos = Position.fromSfen(sfen);
    pos.annan = true;
    return pos;
};
const players = [{ name: 'a' }, { name: 'b' }];

describe('安南将棋', () => {
    it('真後ろに味方がいる駒は、その駒の動きになる（敵や空きなら元のまま）', () => {
        const pos = annan('4k4/9/9/9/9/9/2P6/2R6/4K4 b -');
        expect(effectiveType(pos.board, sqOf(7, 7))).toBe(HI);
        expect(pos.legalMoves()).toContain(makeMove(sqOf(7, 7), sqOf(7, 4)));
        expect(effectiveType(pos.board, sqOf(7, 8))).toBe(HI);
    });

    it('最初の局面は、初手で相手の陣に走り込めない', () => {
        const pos = Position.annan();
        expect(pos.legalMoves().filter(m => !isDrop(m) && moveTo(m) < 27)).toEqual([]);
    });

    it('後ろの味方の動きで王手になる', () => {
        // 5三の歩の真後ろに飛。歩が飛の動きで 5一の玉に利く
        const pos = annan('4k4/9/4P4/4R4/9/9/9/9/8K w -');
        expect(pos.inCheck(GOTE)).toBe(true);
    });

    it('歩は、後ろの動きで先へ進めるなら一番奥に打てる', () => {
        const pos = annan('8k/1G7/9/9/9/9/9/9/K8 b P');
        // 8一の後ろ（8二）に金があるので打てる。7一の後ろは空きなので打てない
        const drops = pos.legalMoves().filter(isDrop).map(moveTo);
        expect(drops).toContain(sqOf(8, 1));
        expect(drops).not.toContain(sqOf(7, 1));
        expect(makeDrop(FU, sqOf(8, 1))).toBeGreaterThan(0);
    });

    it('記録から再現でき、ビューに安南の印が入る。指定がなければ今までどおり', () => {
        const game = new Game(players, { annan: true });
        for (let i = 0; i < 20 && !game.isOver(); i++) {
            expect(game.applyCommand(game.current, decide(game, 'normal'))).toBe(true);
        }
        const saved = game.persist();
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(again.pos.toSfen()).toBe(game.pos.toSfen());
        expect(createGameView(again, 0).annan).toBe(true);
        const normal = new Game(players, {});
        expect(normal.options).toEqual({});
        expect(createGameView(normal, 0).annan).toBeUndefined();
    });

    it('駒落ち・ランダム配置とは併用できない', () => {
        expect(() => new Game(players, { annan: true, handicap: 'lance', upper: 1 })).toThrow();
        expect(() => new Game(players, { annan: true, layout: 'random', layoutSeed: 1 })).toThrow();
    });

    it('指して戻すと元に戻る', () => {
        const pos = Position.annan();
        const before = pos.toSfen();
        for (const m of pos.legalMoves()) {
            pos.make(m);
            pos.unmake(m);
            expect(pos.toSfen()).toBe(before);
            expect(moveFrom(m)).toBeLessThan(81);
        }
        expect(pos.side).toBe(SENTE);
    });
});
