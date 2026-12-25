import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { DECK, bidValue, canBid, legalCards, winningPlay, effSuit, handScore } from '../public/js/rules.js';

const four = () => [0, 1, 2, 3].map(i => ({ name: `CPU${i + 1}`, isCPU: true }));
const ctx = (trump, extra = {}) => ({ trump, jokerSuit: null, misere: false, ledSuits: [], ...extra });
const bid = (tricks, suit) => ({ kind: 'tricks', tricks, suit });

describe('ファイブハンドレッドの決まり', () => {
    it('43枚を10枚ずつ配り、3枚を伏せる', () => {
        expect(DECK).toHaveLength(43);
        const game = new Game(four(), { seed: 1 });
        expect(game.players.map(p => p.hand.length)).toEqual([10, 10, 10, 10]);
        expect(game.kitty).toHaveLength(3);
    });

    it('宣言の点と強さの順', () => {
        expect([bidValue(bid(6, 'S')), bidValue(bid(8, 'H')), bidValue(bid(10, 'N'))]).toEqual([40, 300, 520]);
        expect(canBid({ kind: 'misere' }, bid(6, 'N'))).toBe(false);
        expect(canBid({ kind: 'misere' }, bid(7, 'N'))).toBe(true);
        expect(canBid(bid(8, 'S'), { kind: 'misere' })).toBe(true);
        expect(canBid({ kind: 'open' }, bid(10, 'D'))).toBe(true);
        expect(canBid({ kind: 'open' }, bid(10, 'H'))).toBe(false);
    });

    it('ジョーカー、右ジャック、左ジャックの順に強く、左ジャックは切り札の仲間', () => {
        expect(effSuit('JD', ctx('H'))).toBe('H');
        const trick = [{ seat: 0, card: 'AH' }, { seat: 1, card: 'JD' }, { seat: 2, card: 'JH' }, { seat: 3, card: 'JK' }];
        expect(winningPlay(trick, ctx('H')).seat).toBe(3);
        expect(winningPlay(trick.slice(0, 3), ctx('H')).seat).toBe(2);
        expect(legalCards(['JD', 'AD', '5C'], [{ seat: 0, card: '4D' }], ctx('H'))).toEqual(['AD']);
    });

    it('ミゼールでは、出されたスートがなければジョーカーを出す', () => {
        const trick = [{ seat: 0, card: '5S', led: 'S' }];
        expect(legalCards(['JK', 'AH'], trick, ctx(null, { misere: true }))).toEqual(['JK']);
        expect(legalCards(['JK', 'AH'], trick, ctx(null))).toEqual(['JK', 'AH']);
    });

    it('点：失敗は引かれ、相手はトリックごとに10点。全部取ると最低250点', () => {
        expect(handScore({ seat: 0, ...bid(7, 'S') }, [3, 2, 3, 2])).toMatchObject({ made: false, delta: [-140, 40] });
        expect(handScore({ seat: 1, ...bid(6, 'S') }, [0, 6, 0, 4])).toMatchObject({ made: true, slam: true, delta: [0, 250] });
        expect(handScore({ seat: 0, kind: 'misere' }, [0, 5, 0, 5]).delta).toEqual([250, 0]);
    });
});

describe('ビューと再現', () => {
    it('ほかの人の手札・場の3枚・種は、ビューにも出来事にも入らない', () => {
        const game = new Game(four(), { seed: 2 });
        const view = createGameView(game, 0);
        const text = JSON.stringify(view);
        for (const card of [...game.players[1].hand, ...game.kitty]) expect(text).not.toContain(`"${card}"`);
        expect(text).not.toContain('seed');
        expect(createGameView(game, null).hand).toEqual([]);
    });

    it('落札した人だけが、取った3枚と捨てた3枚を見る', () => {
        const game = new Game(four(), { seed: 2 });
        const first = game.turn;
        game.applyCommand(first, { type: 'bid', tricks: 6, suit: 'S' });
        for (let i = 0; i < 3; i++) game.applyCommand(game.turn, { type: 'pass' });
        const other = (first + 1) % 4;
        expect(createGameView(game, first).events.at(-1).added).toHaveLength(3);
        expect(createGameView(game, other).events.at(-1).added).toBeUndefined();
        game.applyCommand(first, { type: 'discard', cards: game.players[first].hand.slice(-3) });
        expect(createGameView(game, first).discards).toHaveLength(3);
        expect(createGameView(game, other).discards).toEqual([]);
    });

    it('CPU の対戦が終わり、記録から同じ局面になる', () => {
        for (let seed = 1; seed <= 6; seed++) {
            const game = new Game(four().map(p => ({ ...p, cpuLevel: 'normal' })), { seed });
            for (let step = 0; step < 4000 && !game.isOver(); step++) expect(runCpuStep(game)).toBe(true);
            expect(game.isOver()).toBe(true);
            const saved = game.persist();
            const again = Game.replay(saved.players, saved.options, saved.commands);
            expect(createGameView(again, 0)).toEqual(createGameView(game, 0));
        }
    });
});
