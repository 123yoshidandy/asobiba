import { describe, it, expect } from 'vitest';
import { MODE_IDS, SPEED_IDS, applyCommand, createGame, replay, step, summary } from '../public/js/game.js';
import { playBot } from './helpers.js';

const snapshot = (game) => JSON.stringify({
    snake: game.snake, mate: game.mate, dir: game.dir, queue: game.queue, grow: game.grow, foods: game.foods, rocks: game.rocks,
    score: game.score, eaten: game.eaten, level: game.level, phase: game.phase, t: game.t, frame: game.frame, acc: game.acc
});

describe('記録からの再現', () => {
    for (const mode of MODE_IDS) {
        it.each(SPEED_IDS)(`${mode}・%s：ボットの 1 ゲームを、記録から同じ局面に作り直せる`, (speed) => {
            const game = playBot(77, mode, speed, { maxFrames: 60 * 90 });
            // 2匹協力は、ボットが1匹しか動かさないので、もう1匹がすぐ当たって終わる（2匹の操作は stage-duo.test.js）
            expect(game.log.length).toBeGreaterThan(mode === 'duo' ? 0 : 10);
            const again = replay(77, mode, speed, game.log, { maxFrames: game.frame });
            expect(snapshot(again)).toBe(snapshot(game));
            expect(summary(again)).toEqual(summary(game));
        });
    }

    it('同じシードと同じ操作なら、何度やっても同じ結果', () => {
        const a = playBot(5, 'rocks', 'normal', { maxFrames: 60 * 90 });
        const b = playBot(5, 'rocks', 'normal', { maxFrames: 60 * 90 });
        expect(snapshot(a)).toBe(snapshot(b));
        expect(JSON.stringify(a.log)).toBe(JSON.stringify(b.log));
    });

    it('シードが違えば、エサの場所も違う', () => {
        const a = playBot(1, 'classic', 'normal', { maxFrames: 60 * 30 });
        const b = playBot(2, 'classic', 'normal', { maxFrames: 60 * 30 });
        expect(snapshot(a)).not.toBe(snapshot(b));
    });

    it('操作の時刻（フレーム）が、結果を決める（記録をずらすと、違う局面になる。向きの変更は、次に進むときに反映されるので、1 マス分より大きくずらす）', () => {
        const game = playBot(9, 'classic', 'normal', { maxFrames: 60 * 60 });
        const shifted = game.log.map(entry => ({ ...entry, t: entry.t + 40 }));
        const again = replay(9, 'classic', 'normal', shifted, { maxFrames: game.frame });
        expect(snapshot(again)).not.toBe(snapshot(game));
    });

    it('操作は、遊んでいるときだけ記録される（はじめの待ち・終わったあとは記録しない）', () => {
        const game = createGame(3, 'classic', 'normal');
        applyCommand(game, { type: 'turn', dir: 'up' });
        expect(game.log).toHaveLength(0);
        const over = createGame(3, 'classic', 'normal', { countdown: 0 });
        while (over.phase === 'play') step(over);   // まっすぐ進んで、壁にぶつかる
        expect(over.phase).toBe('over');
        const n = over.log.length;
        expect(applyCommand(over, { type: 'turn', dir: 'up' })).toBe(false);
        expect(over.log.length).toBe(n);
    });

    it('反映されなかった操作（逆向き）も記録に残り、再現しても同じ結果になる', () => {
        const game = createGame(4, 'classic', 'normal', { countdown: 0 });
        applyCommand(game, { type: 'turn', dir: 'left' });   // 逆向き：無視される
        for (let i = 0; i < 30; i++) step(game);
        applyCommand(game, { type: 'turn', dir: 'up' });
        for (let i = 0; i < 60; i++) step(game);
        expect(game.log).toHaveLength(2);
        const again = replay(4, 'classic', 'normal', game.log, { countdown: 0, maxFrames: game.frame });
        expect(snapshot(again)).toBe(snapshot(game));
    });

    it('ボットは、クラシックでかなりエサを食べられる（ルールが遊べる形になっている目安）', () => {
        const game = playBot(11, 'classic', 'easy', { maxFrames: 60 * 60 * 3 });
        expect(game.eaten).toBeGreaterThan(20);
        expect(game.level).toBeGreaterThan(2);
        expect(game.snake.length).toBeGreaterThan(10);
    });
});
