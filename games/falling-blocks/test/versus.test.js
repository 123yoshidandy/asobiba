import { describe, it, expect } from 'vitest';
import { createGame, raiseRows } from '../public/js/game.js';
import { GARBAGE, typeOf } from '../public/js/pieces.js';
import { ATTACK, applyVersus, attackOf, createVersus, pendingRows, replayVersus, sendRows, stepVersus } from '../public/js/versus.js';
import { bestText, emptyStats, normalizeStats, recordGame } from '../public/js/stats.js';
import { boardWithRows } from './helpers.js';

const run = (match, frames = 60 * 60 * 20) => {
    for (let i = 0; i < frames && !match.over; i++) stepVersus(match);
    return match;
};

describe('CPU との対戦', () => {
    it('送る列：1 列は 0、4 列は 4。続けて消すと足す', () => {
        expect([1, 2, 3, 4].map(n => attackOf(n, 0))).toEqual(ATTACK.slice(1, 5));
        expect(attackOf(2, 4)).toBe(ATTACK[2] + 2);
        expect(attackOf(1, 20)).toBe(3);
        expect(attackOf(0, 5)).toBe(0);
    });

    it('せり上がりは、穴が 1 つの列。上へ押し出されたら終わり', () => {
        const game = createGame(1, 'marathon', { countdown: 0 });
        raiseRows(game, [3, 3]);
        const bottom = game.board.at(-1);
        expect(bottom[3]).toBe(0);
        expect(bottom.filter(v => v === GARBAGE)).toHaveLength(9);
        expect(typeOf(GARBAGE)).toBe('G');
        expect(game.phase).toBe('play');
        raiseRows(game, new Array(game.board.length).fill(0));
        expect(game.phase).toBe('over');
        expect(game.reason).toBe('garbage');
    });

    it('送る分で、自分に来ている列を打ち消してから、残りを送る', () => {
        const match = createVersus(1, { countdown: 0 });
        const [game] = match.players;
        game.board = boardWithRows([1, 2, 3, 4].map(fromBottom => ({ fromBottom, holes: [0] })));
        game.piece = { type: 'I', rot: 1, x: -2, y: 2 };
        sendRows(match, 0, 3);
        applyVersus(match, { type: 'hard' });
        expect(game.lines).toBe(4);
        expect(pendingRows(match, 0)).toBe(0);
        expect(pendingRows(match, 1)).toBe(1);
    });

    it('列を消さずに固まると、来ている列がせり上がる', () => {
        const match = createVersus(1, { countdown: 0 });
        sendRows(match, 0, 2);
        applyVersus(match, { type: 'hard' });
        expect(match.players[0].board.at(-1).filter(v => v === GARBAGE)).toHaveLength(9);
        expect(pendingRows(match, 0)).toBe(0);
    });

    it('CPU どうしの対戦が、どの強さ・形でも終わる。同じシードから同じ結果', () => {
        for (const options of [{ bots: ['easy', 'easy'] }, { bots: ['normal', 'strong'] }, { bots: ['strong', 'strong'], penta: true, invisible: true }]) {
            const play = () => run(createVersus(7, { ...options, countdown: 0 }));
            const match = play();
            expect(match.over).toBe(true);
            expect(play().players.map(g => g.board)).toEqual(match.players.map(g => g.board));
        }
    });

    it('人の操作の記録から、同じ対戦を作り直せる', () => {
        const match = createVersus(11, { level: 'normal' });
        for (let i = 0; i < 60 * 60 * 20 && !match.over; i++) {
            if (i % 50 === 0) applyVersus(match, { type: 'move', dir: i % 100 ? 1 : -1 });
            if (i % 90 === 0) applyVersus(match, { type: 'hard' });
            stepVersus(match);
        }
        expect(match.over).toBe(true);
        const again = replayVersus(11, match.players[0].log, { level: 'normal' });
        expect(again.winner).toBe(match.winner);
        expect(again.players.map(g => g.board)).toEqual(match.players.map(g => g.board));
    });

    it('記録は強さごとの勝ち負けで、ふつうの記録と混ざらない', () => {
        const stats = emptyStats();
        recordGame(stats, { mode: 'marathon', versus: 'normal', won: true });
        recordGame(stats, { mode: 'marathon', versus: 'normal', won: false });
        const saved = normalizeStats(stats);
        expect(saved.marathon.played).toBe(0);
        expect(bestText(saved, 'marathon', { versus: 'normal' })).toBe('CPU（ふつう）に 1勝 1敗');
        expect(normalizeStats(emptyStats())).toEqual(emptyStats());
    });
});
