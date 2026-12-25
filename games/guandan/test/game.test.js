import { describe, it, expect } from 'vitest';
import Game, { HAND_SIZE } from '../public/js/game.js';
import { readPlay, readings, legalPlays, DECK } from '../public/js/rules.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { makeGame, setupPlay, play, pass } from './helpers.js';

const kindOf = (cards, level = 5, field = null) => readPlay(cards, field, level).play?.kind ?? null;
const run = (game) => {
    for (let i = 0; i < 20000 && !game.isOver(); i++) runCpuStep(game, game.actors()[0]);
    return game;
};

describe('役の読み方', () => {
    it('108枚で、27枚ずつ配る', () => {
        expect(new Set(DECK).size).toBe(108);
        expect(makeGame(1).players.map(p => p.hand.length)).toEqual([HAND_SIZE, HAND_SIZE, HAND_SIZE, HAND_SIZE]);
    });

    it('形を読み分ける', () => {
        expect(kindOf(['3S0', '4H0', '5D0', '6C0', '7S0'])).toBe('straight');
        expect(kindOf(['AS0', '2H0', '3D0', '4C0', '5S0'])).toBe('straight');
        expect(kindOf(['3S0', '4S0', '5S0', '6S0', '7S0'])).toBe('flush');
        expect(kindOf(['3S0', '3H0', '4D0', '4C0', '5S1', '5S0'])).toBe('tube');
        expect(kindOf(['3S0', '3H0', '3D0', '4C0', '4S0', '4D0'])).toBe('plate');
        expect(kindOf(['x10', 'x11'])).toBe('pair');
        expect(kindOf(['x10', 'x20'])).toBe(null);
        expect(kindOf(['x10', 'x11', 'x20', 'x21'])).toBe('kings');
        expect(kindOf(['QS0', 'KS0', 'AS0', '2S0', '3S0'])).toBe(null);
    });

    it('万能札は、ジョーカー以外の代わりになる', () => {
        expect(kindOf(['9S0', '9H0', '9D0', '5H0'])).toBe('bomb');
        expect(kindOf(['x10', '5H0'])).toBe(null);
        expect(readings(['5H0', '5H1'], 5)[0]).toMatchObject({ kind: 'pair', key: 15 });
    });

    it('爆弾の強さの順', () => {
        const five = readPlay(['3S0', '3H0', '3D0', '3C0', '3S1'], null, 2).play;
        expect(kindOf(['4S0', '5S0', '6S0', '7S0', '8S0'], 2, five)).toBe('flush');
        const flush = readPlay(['4S0', '5S0', '6S0', '7S0', '8S0'], null, 2).play;
        expect(kindOf(['3S0', '3H0', '3D0', '3C0', '3S1', '3H1'], 2, flush)).toBe('bomb');
        expect(kindOf(['AS0', 'AH0', 'AD0', 'AC0', 'AS1'], 2, flush)).toBe(null);
    });

    it('級の札は A より強い', () => {
        const ace = readPlay(['AS0'], null, 5).play;
        expect(kindOf(['5S0'], 5, ace)).toBe('single');
    });

    it('並べた出し方は、すべて手札の札で、実際に出せる', () => {
        for (let seed = 1; seed <= 20; seed++) {
            const game = makeGame(seed);
            const hand = game.players[0].hand;
            for (const p of legalPlays(hand, null, game.level)) {
                expect(p.cards.every(c => hand.includes(c))).toBe(true);
                expect(new Set(p.cards).size).toBe(p.cards.length);
                expect(readPlay(p.cards, null, game.level).play).not.toBe(null);
            }
        }
    });
});

describe('進行', () => {
    it('上がった人の場がそのまま流れたら、味方が引き継ぐ', () => {
        const game = makeGame(1);
        setupPlay(game, { hands: [['AS0'], ['3S0', '4S0'], ['3H0', '4H0'], ['3D0', '4D0']] });
        play(game, 0, ['AS0']);
        pass(game, 1);
        pass(game, 2);
        pass(game, 3);
        expect(game.turn).toBe(2);
        expect(game.field).toBe(null);
    });

    it('組の2人が上がったら回が終わり、味方が2番目なら3段上がる', () => {
        const game = makeGame(1);
        setupPlay(game, { hands: [['AS0'], ['3S0', '4S0'], ['x20'], ['3D0', '4D0']] });
        play(game, 0, ['AS0']);
        pass(game, 1);
        play(game, 2, ['x20']);
        expect(game.levels).toEqual([5, 2]);
        expect(game.level).toBe(5);
        expect(game.tribute.length === 2 || game.events.some(e => e.type === 'noTribute')).toBe(true);
    });

    it('貢ぎ札を返すのは10以下', () => {
        let found = false;
        for (let seed = 1; seed <= 30 && !found; seed++) {
            const game = makeGame(seed, { cpu: true });
            for (let i = 0; i < 3000 && game.phase !== 'return' && !game.isOver(); i++) runCpuStep(game, game.actors()[0]);
            if (game.phase !== 'return') continue;
            found = true;
            const seat = game.turn;
            const high = game.players[seat].hand[0];
            expect(game.applyCommand(seat, { type: 'give', card: high })).toBe(game.returnable(seat).includes(high));
        }
        expect(found).toBe(true);
    });

    it('断った操作は状態を変えない', () => {
        const game = makeGame(3);
        const before = JSON.stringify(game.persist());
        expect(game.applyCommand((game.turn + 1) % 4, { type: 'pass' })).toBe(false);
        expect(game.applyCommand(game.turn, { type: 'pass' })).toBe(false);
        expect(game.applyCommand(game.turn, { type: 'play', cards: ['zz'] })).toBe(false);
        expect(JSON.stringify(game.persist())).toBe(before);
    });

    it.each(['r4', 'to6', 'toA'])('CPU どうしで必ず終わり、記録から同じになる（%s）', (length) => {
        const game = run(makeGame(7, { length, cpu: true }));
        expect(game.isOver()).toBe(true);
        expect(game.winners.length).toBe(2);
        const { players, options, commands } = game.persist();
        expect(Game.replay(players, options, commands).publicState()).toEqual(game.publicState());
    });

    it('ビューに、ほかの人の手札と種は入らない', () => {
        const game = makeGame(5);
        const view = createGameView(game, 0);
        const text = JSON.stringify(view);
        expect(text).not.toContain('seed');
        for (const card of game.players[1].hand) expect(text).not.toContain(`"${card}"`);
    });
});
