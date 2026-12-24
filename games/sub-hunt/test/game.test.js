import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { answerOf, destinations, beliefOf } from '../public/js/rules.js';
import { solo, versus } from './helpers.js';

describe('調べた答え', () => {
    it('ソナーは距離の輪、方位は左右と上下、爆雷は命中・かすり・外れ', () => {
        // 7×7。升目 24 は D4、26 は F4
        expect(answerOf(7, { kind: 'sonar', cell: 24 }, 26)).toBe(2);
        expect(answerOf(7, { kind: 'sonar', cell: 0 }, 48)).toBe(3);
        expect(answerOf(7, { kind: 'bearing', cell: 24, axis: 'x' }, 26)).toBe('E');
        expect(answerOf(7, { kind: 'bearing', cell: 24, axis: 'y' }, 26)).toBe('same');
        expect(answerOf(7, { kind: 'charge', cell: 24 }, 24)).toBe('hit');
        expect(answerOf(7, { kind: 'charge', cell: 24 }, 32)).toBe('near');
        expect(answerOf(7, { kind: 'charge', cell: 24 }, 26)).toBe('miss');
    });

    it('潜水艦は、まっすぐ1〜2マスで盤の中だけ', () => {
        expect(destinations(7, 0).map(d => d.cell).sort((a, b) => a - b)).toEqual([1, 2, 7, 14]);
    });
});

describe('1人用', () => {
    it('潜水艦は動かず、命中で終わる。同じシードは同じ場所', () => {
        const game = solo(4);
        const sub = solo(4).sub;
        expect(game.sub).toBe(sub);
        expect(game.applyCommand(0, { type: 'charge', cell: sub })).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.turns).toBe(1);
        expect(Game.replay(game.persist().players, game.options, game.commands).turns).toBe(1);
    });

    it('海の広さは難しさで決まる', () => {
        expect(solo(1, { difficulty: 'easy' }).size).toBe(6);
        expect(solo(1, { difficulty: 'strong' }).size).toBe(8);
    });
});

describe('2人対戦', () => {
    it('潜る → 調べる → 動く の順で、役を入れ替えて2回', () => {
        const game = versus(1);
        expect(game.applyCommand(0, { type: 'place', cell: 0 })).toBe(false);
        expect(game.applyCommand(1, { type: 'place', cell: 24 })).toBe(true);
        expect(game.applyCommand(0, { type: 'sonar', cell: 24 })).toBe(true);
        expect(game.applyCommand(1, { type: 'move', cell: 24 })).toBe(false);
        expect(game.applyCommand(1, { type: 'move', cell: 26 })).toBe(true);
        expect(game.history.at(-1)).toEqual({ kind: 'move', dir: 'E' });
        expect(game.applyCommand(0, { type: 'charge', cell: 26 })).toBe(true);
        expect([game.round, game.phase, game.searcher]).toEqual([1, 'place', 1]);
        // 2回目は、1回目の手数（2手）まで。見つけられなければ負け
        game.applyCommand(0, { type: 'place', cell: 0 });
        game.applyCommand(1, { type: 'charge', cell: 48 });
        game.applyCommand(0, { type: 'move', cell: 1 });
        game.applyCommand(1, { type: 'charge', cell: 48 });
        expect(game.isOver()).toBe(true);
        expect(game.winners).toEqual([0]);
    });

    it('場所は潜る側にだけ見える。観戦者と探す側には送らない', () => {
        const game = versus(1);
        game.applyCommand(1, { type: 'place', cell: 33 });
        game.applyCommand(0, { type: 'sonar', cell: 0 });
        for (const seat of [0, null]) {
            const view = createGameView(game, seat);
            expect(view.sub).toBe(null);
            expect(view.track).toEqual([]);
            expect(view.moves).toEqual([]);
        }
        expect(createGameView(game, 1).sub).toBe(33);
        expect(createGameView(game, 1).moves.length).toBeGreaterThan(0);
    });

    it('候補の升目には、いつも本当の場所が入る', () => {
        const game = versus(2);
        game.applyCommand(1, { type: 'place', cell: 10 });
        for (let i = 0; i < 6 && game.phase === 'search'; i++) {
            game.applyCommand(0, { type: 'sonar', cell: i * 7 });
            if (game.phase === 'move') game.applyCommand(1, { type: 'move', cell: destinations(7, game.sub)[0].cell });
            expect(beliefOf(7, game.history)[game.sub]).toBeGreaterThan(0);
        }
    });
});
