import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { ptOf, initialBoard } from '../public/js/rules.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { newGame, setPosition, place, move, placeAll, snapshot, players, SETTLED } from './helpers.js';

describe('はじめ', () => {
    it('白が先手。盤は空で、置く段階。どの点にも置ける', () => {
        const game = newGame([false, false]);
        expect(game.current).toBe(0);
        expect(game.board).toEqual(initialBoard());
        expect(game.step()).toBe('place');
        expect(game.legal().places).toHaveLength(9);
        expect(game.legal().moves).toEqual([]);
        expect(game.countsOf(0)).toEqual({ on: 0, hand: 4, total: 4 });
    });

    it('先手の席は firstSeat で決まる。白の席が先に置く', () => {
        const game = new Game(players([false, false]), { firstSeat: 1 });
        expect(game.current).toBe(1);
        expect(game.seatColor(1)).toBe(1);
        expect(place(game, 0, '5')).toBe(false);
        expect(place(game, 1, '5')).toBe(true);
        expect(game.current).toBe(0);
    });

    it('2人でなければ作れない', () => {
        expect(() => new Game(players([false]))).toThrow();
    });
});

describe('置く', () => {
    it('交互に置く。置いた点は埋まり、次は相手の番。手持ちが減る', () => {
        const game = newGame([false, false]);
        expect(place(game, 0, '5')).toBe(true);
        expect(game.board[ptOf('5')]).toBe(1);
        expect(game.current).toBe(1);
        expect(game.lastMove).toMatchObject({ seat: 0, type: 'place', to: ptOf('5') });
        expect(game.logs.at(-1)).toContain('5に置く');
        expect(game.countsOf(0)).toEqual({ on: 1, hand: 3, total: 4 });
        expect(place(game, 1, '1')).toBe(true);
        expect(game.step()).toBe('place');
    });

    it('8個を置き終えたら、動かす段階になる（白の番から）', () => {
        const game = placeAll(newGame([false, false]), SETTLED);
        expect(game.isOver()).toBe(false);
        expect(game.phase).toBe('move');
        expect(game.step()).toBe('move');
        expect(game.current).toBe(0);
        expect(game.legal().places).toEqual([]);
        expect(game.countsOf(0)).toEqual({ on: 4, hand: 0, total: 4 });
    });

    it('通らない操作は断り、状態を変えない（相手の番・埋まっている・点が違う・段階が違う・形が違う）', () => {
        const game = newGame([false, false]);
        place(game, 0, '5');
        const before = snapshot(game);
        expect(place(game, 0, '1')).toBe(false);   // 相手の番
        expect(place(game, 1, '5')).toBe(false);   // 埋まっている
        expect(game.lastError).toBeTruthy();
        expect(move(game, 1, '5', '1')).toBe(false); // 動かす段階ではない
        expect(game.lastError).toContain('置く');
        [null, 'place', { type: 'pass' }, { type: 'place', to: 9 }, { type: 'place', to: 'a' }, { type: 'place' }, { type: 'place', to: -1 }, { type: 'remove', to: 0 }].forEach(command => {
            expect(game.applyCommand(1, command)).toBe(false);
        });
        expect(snapshot(game)).toBe(before);
    });
});

describe('動かす', () => {
    it('線でつながった隣の空き点へ動かす。次は相手の番', () => {
        const game = placeAll(newGame([false, false]), SETTLED);
        // 空きは 8。白は 5 から動かせる
        expect(move(game, 0, '5', '8')).toBe(true);
        expect(game.board[ptOf('8')]).toBe(1);
        expect(game.board[ptOf('5')]).toBe(0);
        expect(game.current).toBe(1);
        expect(game.lastMove).toMatchObject({ seat: 0, type: 'move', from: ptOf('5'), to: ptOf('8') });
        expect(game.logs.at(-1)).toContain('5→8');
    });

    it('通らない操作は断り、状態を変えない（相手の駒・埋まっている・つながっていない・置く操作）', () => {
        const game = placeAll(newGame([false, false]), SETTLED);
        const before = snapshot(game);
        expect(move(game, 0, '2', '8')).toBe(false);   // 相手の駒
        expect(move(game, 0, '1', '2')).toBe(false);   // 埋まっている
        expect(move(game, 0, '1', '8')).toBe(false);   // つながっていない（空きは 8）
        expect(move(game, 1, '7', '8')).toBe(false);   // 相手の番
        expect(place(game, 0, '8')).toBe(false);       // 置く段階は終わっている
        expect(game.lastError).toContain('動かす');
        [{ type: 'move', from: 99, to: 1 }, { type: 'move', from: 'a', to: 1 }, { type: 'move', from: 0 }].forEach(command => {
            expect(game.applyCommand(0, command)).toBe(false);
        });
        expect(snapshot(game)).toBe(before);
    });
});

describe('勝ち・引き分け', () => {
    it('置く段階でも、3つ並べたら、その場で勝つ（並びを覚えている）', () => {
        const game = newGame([false, false]);
        placeAll(game, ['1', '4', '2', '5']);
        expect(game.isOver()).toBe(false);
        expect(place(game, 0, '3')).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(0);
        expect(game.reason).toBe('line');
        expect(game.winLine).toEqual([0, 1, 2]);
        expect(game.phase).toBe('end');
        expect(game.actors()).toEqual([]);
        expect(game.legal().places).toEqual([]);
        expect(game.logs.at(-1)).toContain('勝ち');
        expect(place(game, 1, '9')).toBe(false); // 終わったあとは打てない
    });

    it('斜めに並べても勝ち。後手が並べても勝ち', () => {
        const game = newGame([false, false]);
        placeAll(game, ['2', '1', '3', '5', '4']);
        expect(place(game, 1, '9')).toBe(true);
        expect(game.winner).toBe(1);
        expect(game.winLine).toEqual([0, 4, 8]);
    });

    it('動かす段階でも、並べた瞬間に勝つ', () => {
        // 白 2 4 5 9 ／ 黒 1 3 6 7（空きは 8）。白が 9 から 8 へ動くと、2・5・8 の縦が並ぶ
        const game = setPosition(newGame([false, false]), { 2: 1, 5: 1, 9: 1, 4: 1, 1: 2, 3: 2, 6: 2, 7: 2 });
        expect(game.phase).toBe('move');
        expect(move(game, 0, '9', '8')).toBe(true);
        expect(game.winner).toBe(0);
        expect(game.reason).toBe('line');
        expect(game.winLine).toEqual([1, 4, 7]);
    });

    it('置き終えて、先に動かす側が動かせなければ負け', () => {
        // 空きの 1 につながる 2・4・5 がすべて黒。置き終えた時点で、黒（後手）が最後に置き、白は動かせない
        const game = setPosition(newGame([false, false]), { 3: 1, 6: 1, 7: 1, 8: 1, 2: 2, 4: 2, 5: 2 }, { current: 1 });
        expect(game.phase).toBe('place');
        expect(place(game, 1, '9')).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(1);
        expect(game.reason).toBe('blocked');
    });

    it('動かせなくなった側の負け', () => {
        // 白が 1 から 5 へ動くと、空きは 1。1 につながる 2・4・5 がすべて白になり、黒は動かせない
        const game = setPosition(newGame([false, false]), { 1: 1, 2: 1, 4: 1, 9: 1, 3: 2, 6: 2, 7: 2, 8: 2 });
        expect(game.phase).toBe('move');
        expect(move(game, 0, '1', '5')).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(0);
        expect(game.reason).toBe('blocked');
        expect(game.winLine).toBeNull();
        expect(game.legal().moves).toEqual([]);
        expect(game.logs.at(-1)).toContain('勝ち');
        expect(move(game, 1, '3', '2')).toBe(false); // 終わったあとは打てない
    });

    it('同じ局面（手番も同じ）が3回出たら引き分け。1回目は動かす段階のはじめの局面も数える', () => {
        const game = placeAll(newGame([false, false]), SETTLED);
        // 6手で、動かす段階のはじめ（白の番）へ戻る。白 5→8、黒 7→5、白 8→7、黒 5→8、白 7→5、黒 8→7
        const cycle = [[0, '5', '8'], [1, '7', '5'], [0, '8', '7'], [1, '5', '8'], [0, '7', '5'], [1, '8', '7']].map(([seat, from, to]) => ({ seat, from, to }));
        let n = 0;
        while (!game.isOver() && n < 40) {
            const { seat, from, to } = cycle[n % 6];
            expect(move(game, seat, from, to), `${n}`).toBe(true);
            n++;
        }
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBeNull();
        expect(game.reason).toBe('repeat');
        // はじめの局面が 1 回、6 手ごとに 1 回ずつ増える。3 回目（12 手目）で引き分け
        expect(n).toBe(12);
        expect(game.logs.at(-1)).toContain('引き分け');
    });
});

describe('記録・再現', () => {
    it('記録から同じゲームを再現できる。余計な項目は記録しない', () => {
        const game = newGame([false, false]);
        game.applyCommand(0, { type: 'place', to: ptOf('5'), extra: 1 });
        expect(game.commands[0].command).toEqual({ type: 'place', to: ptOf('5') });
        const { players: p, options, commands } = JSON.parse(JSON.stringify(game.persist()));
        expect(snapshot(Game.replay(p, options, commands))).toBe(snapshot(game));
        expect(() => Game.replay(p, options, [{ playerId: 0, command: { type: 'move', from: 0, to: 4 } }])).toThrow();
    });

    it('CPU 同士が最後まで打つと、必ず終わる（同じ局面3回の引き分けがあるので）', () => {
        ['easy', 'normal', 'strong'].forEach(level => {
            const game = new Game(players([true, true], level));
            for (let i = 0; i < 400 && !game.isOver(); i++) runCpuStep(game);
            expect(game.isOver(), level).toBe(true);
        });
    });
});

describe('ビュー', () => {
    it('盤・合法手・手番。隠す情報はない。ビューを書き換えても、ゲームは変わらない', () => {
        const game = newGame([false, false]);
        const view = createGameView(game, 0);
        expect(view.board).toEqual(game.board);
        expect(view.legal.places).toHaveLength(9);
        expect(view.legal.moves).toEqual([]);
        expect(view.myTurn).toBe(true);
        expect(view.step).toBe('place');
        expect(createGameView(game, 1).myTurn).toBe(false);
        expect(createGameView(game, null).myTurn).toBe(false);
        view.legal.places.pop();
        expect(game.legal().places).toHaveLength(9);
        expect(Object.keys(view).some(k => /seed|random|rng/i.test(k))).toBe(false);
    });

    it('動かす段階のビューは、動かせる手を持つ', () => {
        const game = placeAll(newGame([false, false]), SETTLED);
        const view = createGameView(game, 0);
        expect(view.step).toBe('move');
        expect(view.legal.places).toEqual([]);
        expect(view.legal.moves).toEqual([{ from: ptOf('5'), to: ptOf('8') }]);
    });

    it('終わったら、合法手はなく、勝者・理由・並びが入る', () => {
        const game = newGame([false, false]);
        placeAll(game, ['1', '4', '2', '5', '3']);
        const view = createGameView(game, 1);
        expect(view).toMatchObject({ over: true, winner: 0, reason: 'line', winLine: [0, 1, 2], step: null, myTurn: false });
        expect(view.legal.places).toEqual([]);
        expect(view.logs.length).toBeGreaterThan(0);
    });
});
