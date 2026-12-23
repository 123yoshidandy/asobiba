import { describe, it, expect } from 'vitest';
import { blockReason, sinceMyTurn, otherVp, tieNote } from '../public/js/choices.js';
import { makeGame, setTurn, indCard } from './helpers.js';

describe('選べないアクションの理由', () => {
    const ready = (change) => {
        const game = makeGame(3);
        setTurn(game, 0, [indCard('cotton'), indCard('coal'), indCard('iron')]);
        change?.(game.state.players[0]);
        return game.state;
    };

    it('選べるものは空の文', () => {
        expect(blockReason(ready(), 0, 'network')).toBe('');
        expect(blockReason(ready(), 0, 'loan')).toBe('');
    });

    it('足りないものを言う', () => {
        const poor = ready(p => { p.money = 0; });
        expect(blockReason(poor, 0, 'network')).toContain('お金');
        expect(blockReason(poor, 0, 'build')).toContain('お金');
        expect(blockReason(poor, 0, 'sell')).toContain('売れるタイル');
    });
});

describe('前の自分の番からの出来事', () => {
    const logs = [
        { seq: 1, seat: 1, text: '前', marks: {} },
        { seq: 2, seat: 0, text: '自分', marks: {} },
        { seq: 3, seat: 1, text: '相手1', marks: {} },
        { seq: 4, seat: 2, text: '相手2', marks: {} },
        { seq: 5, seat: 0, text: '収入が払えず' }
    ];

    it('自分の最後のアクションより後を、新しい方から出す。自動の行では区切らない', () => {
        expect(sinceMyTurn(logs, 0, 3).map(l => l.seq)).toEqual([3, 4, 5]);
        expect(sinceMyTurn(logs, 0).map(l => l.seq)).toEqual([4, 5]);
    });
});

describe('結果の内訳', () => {
    const eras = [{ links: 3, tiles: 4 }, { links: 5, tiles: 6 }];
    const a = { seat: 0, rank: 1, vp: 20, income: 5, money: 3, eras };
    const b = { seat: 1, rank: 2, vp: 20, income: 4, money: 9, eras };

    it('時代の得点のほかの分と、同点の決め手', () => {
        expect(otherVp(a)).toBe(2);
        expect(tieNote([a, b], b)).toBe('同点は収入の多い順');
        expect(tieNote([a, { ...b, income: 5 }], a)).toBe('同点・同収入はお金の多い順');
        expect(tieNote([a], a)).toBe('');
    });
});
