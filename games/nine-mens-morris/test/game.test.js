import { describe, it, expect } from 'vitest';
import Game, { MAX_QUIET } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { ptOf } from '../public/js/rules.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { newGame, setPosition, place, move, remove, snapshot, players } from './helpers.js';

describe('置く段階', () => {
    it('白が先手。交互に空いている点へ置き、手持ちが減る', () => {
        const game = newGame([false, false]);
        expect(game.current).toBe(0);
        expect(game.step()).toBe('place');
        expect(place(game, 0, 'a7')).toBe(true);
        expect(game.hand).toEqual([8, 9]);
        expect(game.current).toBe(1);
        expect(place(game, 1, 'a7')).toBe(false); // 埋まっている点
        expect(game.lastError).toBeTruthy();
        expect(place(game, 1, 'g1')).toBe(true);
        expect(game.board[ptOf('a7')]).toBe(1);
        expect(game.board[ptOf('g1')]).toBe(2);
    });

    it('置く段階では動かせない。違う番の人・正しくない操作は断り、状態を変えない', () => {
        const game = newGame([false, false]);
        place(game, 0, 'a7');
        const before = snapshot(game);
        expect(move(game, 1, 'a7', 'd7')).toBe(false);
        expect(place(game, 0, 'd7')).toBe(false); // 相手の番
        [null, 'place', { type: 'pass' }, { type: 'place', pt: 99 }, { type: 'place', pt: 'a7' }, { type: 'remove', pt: ptOf('a7') }].forEach(command => {
            expect(game.applyCommand(1, command)).toBe(false);
        });
        expect(snapshot(game)).toBe(before);
    });

    it('18回置くと、先手から動かす段階になる', () => {
        const game = newGame([false, false]);
        // ミルにならない点を選んで、18個置く（取る段階を挟まない）
        for (let i = 0; i < 18; i++) {
            const choice = game.legal().place.find(m => !m.mill);
            expect(game.applyCommand(i % 2, { type: 'place', pt: choice.pt })).toBe(true);
        }
        expect(game.hand).toEqual([0, 0]);
        // 盤の駒は18個。先手が動けなければ、ここで負けになる
        expect(game.phase === 'move' || game.reason === 'blocked').toBe(true);
    });
});

describe('ミルと取る', () => {
    it('ミルができると同じ人が取る段階になり、取ったら相手の番になる', () => {
        const game = setPosition(newGame([false, false]), { a7: 1, d7: 1, a1: 2, g1: 2, b4: 2 }, { hand: [7, 6] });
        expect(place(game, 0, 'g7')).toBe(true);
        expect(game.step()).toBe('remove');
        expect(game.current).toBe(0);
        expect(place(game, 0, 'a4')).toBe(false); // 先に取る
        expect(game.lastError).toContain('取る');
        expect(remove(game, 0, 'b4')).toBe(true);
        expect(game.board[ptOf('b4')]).toBe(0);
        expect(game.current).toBe(1);
        expect(game.step()).toBe('place');
        expect(game.countsOf(1).total).toBe(2 + 6);
    });

    it('ミルの中の駒は取れない。取れる駒がほかにあれば、選べない', () => {
        const game = setPosition(newGame([false, false]), { a7: 1, d7: 1, a1: 2, d1: 2, g1: 2, b4: 2 }, { hand: [7, 4] });
        place(game, 0, 'g7');
        expect(remove(game, 0, 'a1')).toBe(false);
        expect(game.lastError).toContain('ミル');
        expect(remove(game, 0, 'd7')).toBe(false); // 自分の駒
        expect(game.legal().remove).toEqual([ptOf('b4')]);
        expect(remove(game, 0, 'b4')).toBe(true);
    });

    it('相手の駒がすべてミルの中なら、どれでも取れる', () => {
        const game = setPosition(newGame([false, false]), { a7: 1, d7: 1, a1: 2, d1: 2, g1: 2 }, { hand: [7, 4] });
        place(game, 0, 'g7');
        expect(game.legal().remove).toHaveLength(3);
        expect(remove(game, 0, 'd1')).toBe(true);
    });

    it('盤の上に取れる駒がなければ、ミルを作っても取る段階にならない（相手の手持ちだけが残るとき）', () => {
        const game = setPosition(newGame([false, false]), { a7: 1, d7: 1 }, { hand: [7, 5] });
        place(game, 0, 'g7');
        expect(game.step()).toBe('place');
        expect(game.current).toBe(1);
    });

    it('動かしてミルを作っても、取る', () => {
        const game = setPosition(newGame([false, false]), { a7: 1, d7: 1, g4: 1, b6: 2, f2: 2, a1: 2, c3: 2 });
        expect(move(game, 0, 'g4', 'g7')).toBe(true);
        expect(game.step()).toBe('remove');
        expect(game.legal().remove).toHaveLength(4);
        expect(remove(game, 0, 'c3')).toBe(true);
        expect(game.current).toBe(1);
    });
});

describe('動かす段階と飛ぶ', () => {
    it('まだ置く駒が残っていると動かせない。隣でない点・自分の駒でないものも断る', () => {
        const game = setPosition(newGame([false, false]), { d7: 1, a1: 2, b6: 1, f2: 2, a4: 1 }, { hand: [1, 1] });
        expect(move(game, 0, 'd7', 'g7')).toBe(false);
        const moving = setPosition(newGame([false, false]), { d7: 1, a1: 2, b6: 1, f2: 2, a4: 1, g1: 2, e5: 2, c3: 1 });
        expect(move(moving, 0, 'd7', 'a1')).toBe(false); // 埋まっている
        expect(move(moving, 0, 'd7', 'f2')).toBe(false);
        expect(move(moving, 0, 'a1', 'd1')).toBe(false); // 相手の駒
        expect(move(moving, 0, 'd7', 'g7')).toBe(true);
        expect(place(moving, 1, 'a7')).toBe(false); // 手持ちがない
    });

    it('駒が3つになった人だけが、どの空き点へも飛べる', () => {
        const game = setPosition(newGame([false, false]), { a7: 1, g7: 1, d1: 1, b6: 2, f6: 2, b2: 2, f2: 2 });
        expect(game.flying(0)).toBe(true);
        expect(game.flying(1)).toBe(false);
        expect(move(game, 0, 'd1', 'c3')).toBe(true);
        expect(game.lastMove).toMatchObject({ type: 'move', to: ptOf('c3') });
        expect(game.events.at(-1).fly).toBe(true);
        // 黒は4つなので、隣でない点へは動かせない
        expect(move(game, 1, 'b6', 'g4')).toBe(false);
        expect(move(game, 1, 'b6', 'b4')).toBe(true);
    });

    it('飛んでミルを作れる', () => {
        const game = setPosition(newGame([false, false]), { a7: 1, d7: 1, c3: 1, b6: 2, f6: 2, b2: 2, f2: 2 });
        expect(move(game, 0, 'c3', 'g7')).toBe(true);
        expect(game.step()).toBe('remove');
    });
});

describe('勝ち負けと引き分け', () => {
    it('相手の駒が2つになったら勝ち（盤の上と手持ちの合計）', () => {
        const game = setPosition(newGame([false, false]), { a7: 1, d7: 1, a1: 2, g1: 2, b4: 2 }, { hand: [7, 0] });
        place(game, 0, 'g7');
        remove(game, 0, 'b4');
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(0);
        expect(game.reason).toBe('pieces');
        expect(game.actors()).toEqual([]);
        expect(place(game, 1, 'a4')).toBe(false);
    });

    it('相手に手持ちが残っていれば、盤の上が少なくても続く', () => {
        const game = setPosition(newGame([false, false]), { a7: 1, d7: 1, a1: 2, g1: 2, b4: 2 }, { hand: [7, 3] });
        place(game, 0, 'g7');
        remove(game, 0, 'b4');
        expect(game.isOver()).toBe(false);
    });

    it('自分の番で動かせる駒がなくなったら負け', () => {
        const game = setPosition(newGame([false, false]), { d1: 1, a4: 1, g4: 1, d6: 1, a1: 2, g1: 2, a7: 2, g7: 2 });
        expect(move(game, 0, 'd6', 'd7')).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(0);
        expect(game.reason).toBe('blocked');
    });

    it('同じ局面が3回出たら引き分け', () => {
        const game = setPosition(newGame([false, false]), { a7: 1, g7: 1, d3: 1, f4: 1, a1: 2, g1: 2, b6: 2, f2: 2 });
        const cycle = [[0, 'a7', 'd7'], [1, 'g1', 'd1'], [0, 'd7', 'a7'], [1, 'd1', 'g1']];
        for (let lap = 0; lap < 3 && !game.isOver(); lap++) cycle.forEach(([seat, from, to]) => { if (!game.isOver()) expect(move(game, seat, from, to)).toBe(true); });
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBeNull();
        expect(game.reason).toBe('repeat');
    });

    it(`駒を取らないまま ${MAX_QUIET} 手続いたら引き分け。取ると数え直す`, () => {
        const game = setPosition(newGame([false, false]), { a7: 1, g7: 1, d3: 1, f4: 1, a1: 2, g1: 2, b6: 2, f2: 2 });
        game.quiet = MAX_QUIET - 1;
        expect(move(game, 0, 'a7', 'a4')).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.reason).toBe('limit');
        const other = setPosition(newGame([false, false]), { a7: 1, d7: 1, g4: 1, b6: 2, f2: 2, a1: 2, c3: 2 });
        other.quiet = MAX_QUIET - 1;
        move(other, 0, 'g4', 'g7');
        remove(other, 0, 'c3');
        expect(other.quiet).toBe(0);
        expect(other.isOver()).toBe(false);
    });
});

describe('ビュー', () => {
    it('盤・手持ち・合法手・ミルの中の駒を持ち、ビューを書き換えてもゲームは変わらない', () => {
        const game = setPosition(newGame([false, false]), { a7: 1, d7: 1, a1: 2, d1: 2, g1: 2, b4: 2 }, { hand: [7, 4] });
        const view = createGameView(game, 0);
        expect(view.step).toBe('place');
        expect(view.hands).toEqual([7, 4]);
        expect(view.totals).toEqual([9, 8]);
        expect(view.legal.place.find(m => m.pt === ptOf('g7')).mill).toBe(true);
        expect(view.legal.place.find(m => m.pt === ptOf('a4')).mill).toBe(false);
        expect(view.inMill[ptOf('d1')]).toBe(true);
        expect(view.inMill[ptOf('b4')]).toBe(false);
        expect(view.mills).toHaveLength(1);
        expect(view.myTurn).toBe(true);
        expect(createGameView(game, 1).myTurn).toBe(false);
        view.board[ptOf('g4')] = 1;
        view.legal.place.length = 0;
        expect(game.board[ptOf('g4')]).toBe(0);
        expect(game.legal().place.length).toBeGreaterThan(0);
    });

    it('取る段階のビューは、取れる駒を出す', () => {
        const game = setPosition(newGame([false, false]), { a7: 1, d7: 1, a1: 2, d1: 2, g1: 2, b4: 2 }, { hand: [7, 4] });
        place(game, 0, 'g7');
        const view = createGameView(game, 0);
        expect(view.step).toBe('remove');
        expect(view.legal.remove).toEqual([ptOf('b4')]);
        expect(view.legal.place).toEqual([]);
    });
});

describe('記録からの再現', () => {
    it('CPU どうしの試合を、記録から同じ状態に再現できる', () => {
        [2, 7].forEach(seed => {
            const game = new Game(players([true, true], 'easy'), { firstSeat: seed % 2 });
            let steps = 0;
            while (!game.isOver() && steps++ < 400) runCpuStep(game);
            const saved = JSON.parse(JSON.stringify(game.persist()));
            const copy = Game.replay(saved.players, saved.options, saved.commands);
            expect(snapshot(copy)).toBe(snapshot(game));
            expect(copy.winner).toBe(game.winner);
        });
    });

    it('先手の席を変えると、白の席が変わる', () => {
        const game = new Game(players([false, false]), { firstSeat: 1 });
        expect(game.current).toBe(1);
        expect(game.seatColor(1)).toBe(1);
        expect(place(game, 1, 'a7')).toBe(true);
        expect(game.board[ptOf('a7')]).toBe(1);
        expect(game.current).toBe(0);
    });

    it('再現できない記録は、例外にする', () => {
        expect(() => Game.replay(players([false, false]), {}, [{ playerId: 1, command: { type: 'place', pt: 0 } }])).toThrow();
    });
});
