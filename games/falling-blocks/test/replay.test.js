import { describe, it, expect } from 'vitest';
import { applyCommand, createGame, replay, step, summary } from '../public/js/game.js';
import { playBot } from './helpers.js';

const snapshot = (game) => JSON.stringify({
    board: game.board, piece: game.piece, hold: game.hold, queue: game.queue.slice(0, 8), score: game.score, lines: game.lines,
    level: game.level, combo: game.combo, phase: game.phase, t: game.t, frame: game.frame, pieces: game.pieces
});

describe('記録からの再現', () => {
    it.each(['marathon', 'sprint', 'ultra'])('%s：ボットの 1 ゲームを、記録から同じ局面に作り直せる', (mode) => {
        const game = playBot(77, mode, { maxFrames: 60 * 60 * 2 });
        expect(game.log.length).toBeGreaterThan(50);
        const again = replay(77, mode, game.log, { maxFrames: game.frame });
        expect(snapshot(again)).toBe(snapshot(game));
        expect(summary(again)).toEqual(summary(game));
    });

    it('同じシードと同じ操作なら、何度やっても同じ結果', () => {
        const a = playBot(5, 'marathon', { maxFrames: 60 * 90 });
        const b = playBot(5, 'marathon', { maxFrames: 60 * 90 });
        expect(snapshot(a)).toBe(snapshot(b));
        expect(JSON.stringify(a.log)).toBe(JSON.stringify(b.log));
    });

    it('シードが違えば、出てくるブロックの順も違う', () => {
        const a = playBot(1, 'marathon', { maxFrames: 60 * 30 });
        const b = playBot(2, 'marathon', { maxFrames: 60 * 30 });
        expect(snapshot(a)).not.toBe(snapshot(b));
    });

    it('操作の時刻（フレーム）が、結果を決める（記録を 1 フレームずらすと、違う局面になる）', () => {
        const game = playBot(9, 'marathon', { maxFrames: 60 * 40 });
        const shifted = game.log.map(entry => ({ ...entry, t: entry.t + 1 }));
        const again = replay(9, 'marathon', shifted, { maxFrames: game.frame });
        expect(snapshot(again)).not.toBe(snapshot(game));
    });

    it('操作は、遊んでいるときだけ記録される（はじめの待ち・終わったあとは記録しない）', () => {
        const game = createGame(3, 'marathon');
        applyCommand(game, { type: 'hard' });
        expect(game.log).toHaveLength(0);
        const over = createGame(3, 'marathon', { countdown: 0 });
        while (over.phase === 'play') applyCommand(over, { type: 'hard' });
        const n = over.log.length;
        expect(applyCommand(over, { type: 'move', dir: 1 })).toBe(false);
        expect(over.log.length).toBe(n);
    });

    it('ボットは、マラソンでかなり列を消せる（ルールが遊べる形になっている目安）', () => {
        const game = playBot(11, 'marathon', { maxFrames: 60 * 60 * 3 });
        expect(game.lines).toBeGreaterThan(40);
        expect(game.level).toBeGreaterThan(2);
    });
});
