import { describe, it, expect } from 'vitest';
import { DIFFICULTY_IDS, STAGES, applyCommand, createGame, replay, step, summary } from '../public/js/game.js';
import { createBot, playBot } from './helpers.js';

const snapshot = (game) => JSON.stringify({
    board: game.board, balls: game.balls, items: game.items, paddle: game.paddle, score: game.score, lives: game.lives,
    phase: game.phase, stage: game.stage, t: game.t, frame: game.frame, hits: game.hits, wide: game.wide, slow: game.slow, combo: game.combo
});

describe('記録からの再現', () => {
    it.each(DIFFICULTY_IDS)('%s：ボットの 1 ゲームを、記録から同じ局面に作り直せる', (difficulty) => {
        const game = playBot(77, difficulty, { maxFrames: 60 * 60 * 2 });
        expect(game.log.length).toBeGreaterThan(100);
        const again = replay(77, difficulty, game.log, { maxFrames: game.frame });
        expect(snapshot(again)).toBe(snapshot(game));
        expect(summary(again)).toEqual(summary(game));
    });

    it('途中のステージから始めた遊びも、始めたステージを渡せば作り直せる', () => {
        const game = playBot(5, 'normal', { stage: 6, maxFrames: 60 * 60 * 2 });
        const again = replay(5, 'normal', game.log, { stage: 6, maxFrames: game.frame });
        expect(snapshot(again)).toBe(snapshot(game));
        expect(game.startStage).toBe(6);
    });

    it('ステージをまたぐ遊び（クリア → 次のステージ）も、記録から同じになる', () => {
        const game = playBot(3, 'easy', { maxFrames: 60 * 60 * 6 });
        expect(game.stagesCleared).toBeGreaterThanOrEqual(2);
        const again = replay(3, 'easy', game.log, { maxFrames: game.frame });
        expect(snapshot(again)).toBe(snapshot(game));
    });

    it('ぜんぶクリアまで遊んだ記録も、同じ結果に作り直せる', () => {
        const game = createGame(1, 'easy', { stage: STAGES - 1 });
        const bot = createBot(1);
        while (game.phase !== 'won' && game.phase !== 'over' && game.frame < 60 * 60 * 20) {
            for (const command of bot(game)) applyCommand(game, command);
            step(game);
        }
        expect(game.phase).toBe('won');
        const again = replay(1, 'easy', game.log, { stage: STAGES - 1 });
        expect(again.phase).toBe('won');
        expect(snapshot(again)).toBe(snapshot(game));
    });

    it('同じシードと同じ操作なら、何度やっても同じ結果', () => {
        const a = playBot(5, 'normal', { maxFrames: 60 * 90 });
        const b = playBot(5, 'normal', { maxFrames: 60 * 90 });
        expect(snapshot(a)).toBe(snapshot(b));
        expect(JSON.stringify(a.log)).toBe(JSON.stringify(b.log));
    });

    it('シードが違えば、打ち出す向きやアイテムが違う（局面も違う）', () => {
        const a = playBot(1, 'normal', { maxFrames: 60 * 30 });
        const b = playBot(2, 'normal', { maxFrames: 60 * 30 });
        expect(snapshot(a)).not.toBe(snapshot(b));
    });

    it('操作の時刻（フレーム）が、結果を決める（記録を 1 フレームずらすと、違う局面になる）', () => {
        const game = playBot(9, 'normal', { maxFrames: 60 * 40 });
        const shifted = game.log.map(entry => ({ ...entry, t: entry.t + 1 }));
        const again = replay(9, 'normal', shifted, { maxFrames: game.frame });
        expect(snapshot(again)).not.toBe(snapshot(game));
    });

    it('記録は、効いた操作だけ。終わったあとは記録しない', () => {
        const game = createGame(3, 'normal', { lives: 1 });
        applyCommand(game, { type: 'launch' });
        applyCommand(game, { type: 'aim', x: 20 });
        const bot = createBot(3);
        void bot;
        while (game.phase === 'play') step(game);
        expect(game.phase).toBe('over');
        const n = game.log.length;
        expect(applyCommand(game, { type: 'aim', x: 300 })).toBe(false);
        expect(game.log).toHaveLength(n);
    });

    it('ボットは、やさしいで 3 つ以上のステージをクリアできる（ルールが遊べる形になっている目安）', () => {
        const game = playBot(1, 'easy', { maxFrames: 60 * 60 * 6 });
        expect(game.stagesCleared).toBeGreaterThanOrEqual(3);
        expect(game.broken).toBeGreaterThan(100);
    });
});
