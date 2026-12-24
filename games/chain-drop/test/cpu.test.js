import { describe, it, expect } from 'vitest';
import { choosePlacement, normalizeLevel, place, placements } from '../public/js/cpu-player.js';
import { emptyBoard, index } from '../public/js/game.js';
import { playing, selfPlay, setBoard } from './helpers.js';

describe('CPU', () => {
    it('空の盤の置き方は 22 通り', () => {
        expect(placements(emptyBoard()).length).toBe(22);
    });

    it('高い列の向こうへは行けない', () => {
        const board = emptyBoard();
        for (let y = 0; y < 12; y++) board[index(1, y)] = 1 + (y % 2);
        expect(placements(board).some(m => m.x === 0)).toBe(false);
    });

    it('強さの読み替え', () => {
        expect(normalizeLevel('hard')).toBe('strong');
        expect(normalizeLevel(undefined)).toBe('normal');
    });

    it('ふつうは、消せる手があれば消す。同じ局面では同じ手', () => {
        const match = playing();
        setBoard(match, ['111...']);
        Object.assign(match.players[0].cur, { a: 1, b: 2 });
        const move = choosePlacement(match, 0, 'normal');
        expect(place(match.players[0].board, match.players[0].cur, move).popped).toBeGreaterThanOrEqual(4);
        expect(choosePlacement(match, 0, 'normal')).toEqual(move);
    });

    it.each(['easy', 'normal', 'strong'])('%s 同士の対戦は、決着まで進む', (level) => {
        const match = selfPlay(21, level, 60 * 900);
        expect(match.phase).toBe('over');
    });
});
