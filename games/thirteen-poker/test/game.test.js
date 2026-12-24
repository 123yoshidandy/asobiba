import { describe, it, expect } from 'vitest';
import { valueOf, handName, foulReason, comparePair } from '../public/js/hands.js';
import { greedyArrange, autoArrange } from '../public/js/cpu-player.js';
import { createGameView } from '../public/js/game-view.js';
import { makeGame, snapshot } from './helpers.js';

const hand = (text) => text.split(' ');

describe('役と分け方', () => {
    it('役の強さと、A-5 のストレート', () => {
        expect(handName(hand('AS 2D 3C 4H 5S'))).toBe('ストレート');
        expect(valueOf(hand('AS 2D 3C 4H 5S'))).toBeLessThan(valueOf(hand('2S 3D 4C 5H 6S')));
        expect(handName(hand('5C 6C 7C 8C 9C'))).toBe('ストレートフラッシュ');
        expect(handName(hand('QS QD QC'))).toBe('スリーカード');
    });

    it('前の段が強いと反則で、理由が出る', () => {
        expect(foulReason([hand('AS AD 2C'), hand('KS KD 3C 4H 5S'), hand('6C 7C 8C 9C TC')])).toContain('前の段');
        expect(foulReason([hand('2S 3D 4C'), hand('6C 7C 8C 9C TC'), hand('KS KD 3S 4H 5S')])).toContain('中の段');
        expect(foulReason([hand('QS QD 2C'), hand('QC QH 3C 4H 5S'), hand('6C 7C 8C 9C TC')])).toBe(null);
    });

    it('3段全部に勝つと3点の上乗せ', () => {
        expect(comparePair([3, 3, 3], [1, 1, 1], false).points).toBe(6);
        expect(comparePair([3, 3, 1], [1, 1, 3], false).points).toBe(1);
    });

    it('自動の並べ方は、反則にならない', () => {
        for (let seed = 1; seed <= 40; seed++) {
            const game = makeGame(seed, 4);
            game.hands.forEach(cards => {
                expect(foulReason(greedyArrange(cards))).toBe(null);
                expect(foulReason(autoArrange(cards))).toBe(null);
            });
        }
    });
});

describe('進行とビュー', () => {
    it('反則や、持っていない札は断り、状態を変えない', () => {
        const game = makeGame(2, 2);
        const before = snapshot(game);
        expect(game.applyCommand(0, { type: 'set', rows: greedyArrange(game.hands[1]) })).toBe(false);
        expect(game.applyCommand(0, { type: 'next' })).toBe(false);
        expect(snapshot(game)).toBe(before);
    });

    it('全員がそろうまで、ほかの人の手札と並べ方はビューに出ない', () => {
        const game = makeGame(3, 3);
        game.applyCommand(1, { type: 'set', rows: greedyArrange(game.hands[1]) });
        const before = [createGameView(game, 0), createGameView(game, null)];
        // 隠れた札だけが違う卓
        const other = makeGame(3, 3);
        other.applyCommand(1, { type: 'set', rows: autoArrange(other.hands[1]) });
        [other.hands[1], other.hands[2]] = [other.hands[2], other.hands[1]];
        other.rows[1] = null;
        other.rows[1] = greedyArrange(other.hands[1]);
        expect([createGameView(other, 0), createGameView(other, null)]).toEqual(before);
        expect(JSON.stringify(before)).not.toContain('seed');
        expect(before[0].result).toBe(null);
    });

    it('そろうと手が開き、全員の「次へ」で次の局', () => {
        const game = makeGame(4, 2);
        [0, 1].forEach(seat => game.applyCommand(seat, { type: 'set', rows: greedyArrange(game.hands[seat]) }));
        expect(game.phase).toBe('show');
        expect(createGameView(game, 0).result.rows).toHaveLength(2);
        expect(game.result.delta[0] + game.result.delta[1]).toBe(0);
        game.applyCommand(0, { type: 'next' });
        expect(game.phase).toBe('show');
        game.applyCommand(1, { type: 'next' });
        expect(game.phase).toBe('set');
        expect(game.round).toBe(2);
    });
});
