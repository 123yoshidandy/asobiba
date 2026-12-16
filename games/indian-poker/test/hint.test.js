import { describe, it, expect } from 'vitest';
import { suggest, advise } from '../public/js/cpu-player.js';
import { makeGame, snapshot } from './helpers.js';

describe('ヒント（おすすめの手）', () => {
    it.each([[1, 2], [2, 3], [3, 4]])('全員がおすすめの手だけを選んでも、最後まで進む（シード %i・%i人）', (seed, count) => {
        const game = makeGame(seed, count, { rounds: 10 });
        for (let i = 0; i < 6000 && !game.isOver(); i++) {
            const seat = game.actors()[0];
            const before = snapshot(game);
            const command = suggest(game, seat);
            expect(snapshot(game)).toBe(before); // 求めるだけでは状態を変えない
            expect(game.applyCommand(seat, command), game.lastError).toBe(true);
        }
        expect(game.isOver()).toBe(true);
    });

    it('動く番の人にだけ出す。ほかの人には出さない', () => {
        const game = makeGame(3, 3);
        const other = (game.turn + 1) % 3;
        expect(suggest(game, other)).toBe(null);
        const command = suggest(game, game.turn);
        expect(['fold', 'check', 'call', 'raise', 'allin']).toContain(command.type);
    });

    it('選んだ強さに左右されない（同じ局面なら同じ手）', () => {
        const a = makeGame(5, 3);
        const b = makeGame(5, 3);
        b.options.cpuLevel = 'easy';
        expect(suggest(a, a.turn)).toEqual(suggest(b, b.turn));
    });

    it('自分の札を知らなくても出せる：自分の札が何でも、同じヒントになる', () => {
        for (let seed = 1; seed <= 30; seed++) {
            const a = makeGame(seed, 3);
            const b = makeGame(seed, 3);
            b.players[b.turn].card = a.players[a.turn].card === 1 ? 2 : 1;
            expect(suggest(b, b.turn)).toEqual(suggest(a, a.turn));
        }
    });

    it('ラウンドの結果では、「次へ」を勧める', () => {
        const game = makeGame(9, 3);
        game.applyCommand(game.turn, { type: 'raise', amount: 20 });
        game.applyCommand(game.turn, { type: 'fold' });
        game.applyCommand(game.turn, { type: 'fold' });
        expect(game.phase).toBe('showdown');
        expect(suggest(game, game.actors()[0])).toEqual({ type: 'ready' });
    });

    it('勝つ確率の目安と、札ごとの見込みを出す。降りた人・脱落した人には出さない', () => {
        const game = makeGame(4, 3);
        const seat = game.turn;
        const advice = advise(game, seat);
        expect(advice.equity).toBeGreaterThan(0);
        expect(advice.equity).toBeLessThan(1);
        expect(advice.post.reduce((s, p) => s + p, 0)).toBeCloseTo(1);
        expect(advice.command).toEqual(suggest(game, seat));
        game.players[seat].folded = true;
        expect(advise(game, seat)).toBe(null);
    });

    it('終わったゲームには出さない', () => {
        const game = makeGame(1, 3);
        game.phase = 'end';
        expect(suggest(game, 0)).toBe(null);
    });
});
