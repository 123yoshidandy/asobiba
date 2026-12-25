import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import {
    DECK, EXCUSE, legalCards, winningPlay, handScore, handValue, discardable, tallyTricks, petitAtEnd
} from '../public/js/rules.js';

const cpus = (n, level = 'normal') => Array.from({ length: n }, (_, i) => ({ name: `p${i}`, isCPU: true, cpuLevel: level }));

function finish(game) {
    for (let i = 0; !game.isOver() && i < 3000; i++) expect(runCpuStep(game)).toBe(true);
    return game;
}

describe('札と点', () => {
    it('78枚で、点の合計は91点', () => {
        expect(new Set(DECK).size).toBe(78);
        expect(handValue(DECK)).toBe(182);
    });

    it('出されたスートがなければ切り札、場より強い切り札があれば出す', () => {
        const trick = [{ seat: 0, card: 'KH' }, { seat: 1, card: 'a10' }];
        expect(legalCards(['a05', 'a12', '2S', EXCUSE], trick).sort()).toEqual([EXCUSE, 'a12'].sort());
        expect(legalCards(['a05', 'a07', '2S'], trick).sort()).toEqual(['a05', 'a07']);
        expect(legalCards(['2H', 'a12'], trick)).toEqual(['2H']);
        expect(winningPlay([...trick, { seat: 2, card: EXCUSE }]).seat).toBe(1);
    });

    it('王と1・21・愚者は伏せられない', () => {
        const rule = discardable(['KS', 'a01', 'a21', EXCUSE, '2S', '3S', '4S', '5S', '6S', '7S', 'a02']);
        expect(rule.cards).toEqual(['2S', '3S', '4S', '5S', '6S', '7S']);
    });

    it('点の式は (25＋超えた点)×倍率', () => {
        expect(handScore({ bid: 'garde', half: 49 * 2, bouts: 2 }).score).toBe((25 + 8) * 2);
        expect(handScore({ bid: 'petite', half: 40 * 2, bouts: 1 }).score).toBe(-(25 + 11));
    });

    it('愚者は出した側に残る。切り札の1の最後のトリックを数える', () => {
        const tricks = [
            { plays: [{ seat: 0, card: 'KS' }, { seat: 1, card: EXCUSE }, { seat: 2, card: '2S' }], winner: 0 },
            { plays: [{ seat: 0, card: 'a01' }, { seat: 1, card: '3S' }, { seat: 2, card: '4S' }], winner: 0 }
        ];
        const { half, bouts } = tallyTricks(tricks, 0, []);
        expect(bouts).toBe(1);
        expect(half).toBe(9 + 1 + 1 + 9 + 1 + 1);
        expect(petitAtEnd(tricks, 0)).toBe(1);
        expect(petitAtEnd(tricks, 1)).toBe(-1);
    });
});

describe('対局', () => {
    for (const n of [3, 4]) {
        it(`${n}人の対局が終わり、記録から同じ状態になる`, () => {
            const game = finish(new Game(cpus(n), { seed: 7 + n }));
            expect(game.isOver()).toBe(true);
            const saved = game.persist();
            const again = Game.replay(saved.players, saved.options, saved.commands);
            expect(again.publicState()).toEqual(game.publicState());
            expect(game.players.reduce((sum, p) => sum + p.score, 0)).toBe(0);
        });
    }

    it('ほかの人の手札と伏せた札は、ビューに入らない', () => {
        const game = new Game(cpus(4), { seed: 3 });
        const view = createGameView(game, 0);
        const text = JSON.stringify(view);
        const hidden = [...game.players.slice(1).flatMap(p => p.hand), ...game.chien];
        for (const card of hidden) expect(text).not.toContain(`"${card}"`);
        expect(text).not.toContain('"seed"');
    });

    it('番でない人の操作は受け付けない', () => {
        const game = new Game(cpus(4), { seed: 3 });
        expect(game.applyCommand((game.turn + 1) % 4, { type: 'pass' })).toBe(false);
    });
});
