import { describe, it, expect } from 'vitest';
import Game, { LIVES } from '../public/js/game.js';
import { DECK, totalOf } from '../public/js/cards.js';
import { createGameView } from '../public/js/game-view.js';
import { chooseCpuCommand, PROFILES, suggest } from '../public/js/cpu-player.js';
import { playMatch, runMatches } from '../scripts/cpu-match.mjs';

const newGame = (n = 3, seed = 1) => new Game(Array.from({ length: n }, (_, i) => ({ name: `P${i}` })), { seed });

describe('札', () => {
    it('36枚', () => expect(DECK).toHaveLength(36));

    it('? は引き直し、最大→0、×2 の順で数える', () => {
        expect(totalOf([10, 5, 'max'], null).total).toBe(5);
        expect(totalOf([10, -5, 'x2'], null).total).toBe(10);
        const pile = [20, 'x2'];
        const r = totalOf(['?', 3, 'max'], () => pile.pop());
        expect(r).toEqual({ total: 3, drawn: ['x2', 20] });
    });
});

describe('進行', () => {
    it('宣言は前より大きい数だけ。最初の人は「うそだ」と言えない', () => {
        const game = newGame();
        expect(game.applyCommand(game.current, { type: 'doubt' })).toBe(false);
        expect(game.applyCommand(game.current, { type: 'bid', value: 5 })).toBe(true);
        expect(game.applyCommand(game.current, { type: 'bid', value: 5 })).toBe(false);
    });

    it('うそだと言うと開いて、外れた人が命を失い、その人から次の回', () => {
        const game = newGame();
        const bidder = game.current;
        game.applyCommand(bidder, { type: 'bid', value: 400 });
        const doubter = game.current;
        game.applyCommand(doubter, { type: 'doubt' });
        const reveal = game.events.find(e => e.type === 'reveal');
        expect(reveal.loser).toBe(bidder);
        expect(game.state.lives[bidder]).toBe(LIVES - 1);
        expect(game.current).toBe(bidder);
    });

    it('ビューに自分の札・中央・山・シードがなく、観戦には札を見せない', () => {
        const game = newGame();
        const view = createGameView(game, 1);
        expect(view.players[1].card).toBe(null);
        expect(view.players[0].card).toBe(game.state.hands[0]);
        expect(JSON.stringify(view)).not.toMatch(/"seed"|commands|"hands"|"center"|"deck"/);
        expect(createGameView(game, null).players.every(p => p.card === null)).toBe(true);
    });

    it('CPU は自分の札と中央の札を見ない', () => {
        const a = newGame(3, 7);
        const b = newGame(3, 7);
        for (const g of [a, b]) g.applyCommand(g.current, { type: 'bid', value: 12 });
        b.state.hands[b.current] = b.state.hands[b.current] === 20 ? -10 : 20;
        b.state.center = 15;
        for (const level of ['easy', 'normal', 'strong']) expect(chooseCpuCommand(b, b.current, PROFILES[level])).toEqual(chooseCpuCommand(a, a.current, PROFILES[level]));
    });

    it('CPU どうしはどの人数でも最後まで進み、記録から同じ局面になる', () => {
        for (const n of [2, 5, 8]) {
            for (const level of ['easy', 'normal']) {
                const game = playMatch({ levels: Array(n).fill(level), seed: n });
                expect(game.isOver()).toBe(true);
                const saved = game.persist();
                expect(Game.replay(saved.players, saved.options, saved.commands).state).toEqual(game.state);
            }
        }
    });
});

describe('CPU の強さ', () => {
    // 多くの局で測った値（2人 70.8%・81.8%）から、400局の誤差の幅（約4%）を引いた所を下限にする
    it('つよい > ふつう > やさしい（席を入れ替えて、決まったシードで）', () => {
        for (const [a, b, floor] of [['strong', 'normal', 0.65], ['normal', 'easy', 0.77]]) {
            const { winsA, finished, stuck } = runMatches({ games: 400, a, b });
            expect(stuck).toBe(0);
            expect(winsA / finished).toBeGreaterThan(floor);
        }
    }, 60000);
});

describe('ヒント', () => {
    it('打てる手を返し、状態は変えない', () => {
        const game = newGame();
        const before = JSON.stringify(game.persist());
        const hint = suggest(game, game.current);
        expect(JSON.stringify(game.persist())).toBe(before);
        expect(game.applyCommand(game.current, hint)).toBe(true);
    });
});
