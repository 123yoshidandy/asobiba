import { describe, it, expect } from 'vitest';
import { suggest, advise, winChance } from '../public/js/cpu-player.js';
import { makeGame, snapshot } from './helpers.js';

describe('ヒント（おすすめの手）', () => {
    it.each([[1, 2], [2, 4], [3, 6]])('全員がおすすめの手だけを選んでも、最後まで進む（シード %i・%i人）', (seed, count) => {
        const game = makeGame(seed, count, { hands: 10 });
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
        const game = makeGame(3, 4);
        const other = (game.turn + 1) % 4;
        expect(suggest(game, other)).toBe(null);
        const command = suggest(game, game.turn);
        expect(['fold', 'check', 'call', 'raise', 'allin']).toContain(command.type);
        game.applyCommand(game.turn, { type: 'fold' });
        expect(suggest(game, other === game.turn ? 0 : other) === null || game.actors().length === 1).toBe(true);
    });

    it('選んだ強さに左右されない（同じ局面なら同じ手）', () => {
        const a = makeGame(5, 4);
        const b = makeGame(5, 4);
        b.options.cpuLevel = 'easy';
        expect(suggest(a, a.turn)).toEqual(suggest(b, b.turn));
    });

    it('ハンドの結果では、「次へ」を勧める', () => {
        const game = makeGame(9, 3);
        game.applyCommand(game.turn, { type: 'fold' });
        game.applyCommand(game.turn, { type: 'fold' });
        expect(game.phase).toBe('showdown');
        expect(suggest(game, game.actors()[0])).toEqual({ type: 'ready' });
    });

    it('今の役の名前と、勝つ確率の目安を出す', () => {
        const game = makeGame(4, 3);
        const seat = game.turn;
        const advice = advise(game, seat);
        expect(advice.handName).toMatch(/^(ハイカード|ワンペア)/);
        expect(advice.equity).toBeGreaterThan(0);
        expect(advice.equity).toBeLessThan(1);
        expect(advice.command).toEqual(suggest(game, seat));
        game.players[seat].hole = ['AS', 'AH'];
        expect(advise(game, seat).handName).toBe('ワンペア（A）');
        expect(winChance(game, seat)).toBeGreaterThan(0.6);
        game.players[seat].hole = ['7S', '2H'];
        expect(winChance(game, seat)).toBeLessThan(0.4);
        game.players[seat].folded = true;
        expect(advise(game, seat)).toBe(null);
        expect(winChance(game, seat)).toBe(null);
    });

    it('終わったゲームには出さない', () => {
        const game = makeGame(1, 3);
        game.phase = 'end';
        expect(suggest(game, 0)).toBe(null);
    });
});
