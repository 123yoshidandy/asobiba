import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { chooseCommand } from '../public/js/cpu-player.js';
import { analyze, analyzeAll, luckNotes, sameAction, MAX_PICKS, MIN_LOSS } from '../public/js/review.js';
import { startReview } from '../public/js/review-thread.js';
import { turningPoint, turningHtml, NOTABLE_LOSS } from '../public/js/review-view.js';

// 席0を level の強さで打たせて、終わりまで進める
function finished(seed, level = 'normal', first = 0) {
    const game = new Game([{ name: 'A' }, { name: 'B', isCPU: true }], { seed, first, rules: 3, level: 'strong' });
    while (!game.isOver()) {
        const seat = game.actors()[0];
        const command = chooseCommand(game, seat, seat === 0 && game.phase === 'battle' ? level : 'strong');
        expect(game.applyCommand(seat, command), game.lastError).toBe(true);
    }
    return game;
}
const state = (game) => JSON.stringify([game.sides, game.logs, game.commands, game.result]);

describe('対戦のふり返り', () => {
    it('同じ記録なら同じ結果で、元の対戦と記録は変わらない（先手・後手の両方）', () => {
        for (const first of [0, 1]) {
            const game = finished(2, 'normal', first);
            const before = state(game);
            const record = game.persist();
            const copy = JSON.stringify(record);
            const result = analyzeAll(record, 0);
            expect(analyzeAll(record, 0)).toEqual(result);
            expect(JSON.stringify(record)).toBe(copy);
            expect(state(game)).toBe(before);
            expect(result.picks.length <= MAX_PICKS).toBe(true);
            expect(result.picks.every(p => p.loss >= MIN_LOSS && !sameAction(p.actual, p.best))).toBe(true);
            expect(result.points.length).toBe(game.round);
            expect(result.points.every(p => p.value >= -100 && p.value <= 100)).toBe(true);
        }
    });

    it('外れた技は、手の良し悪しとは別に、運として出る', () => {
        const event = (hit) => ({ type: 'attack', seat: 0, unit: 0, target: 0, move: 'thunder', hit, fainted: false });
        const sides = [{ units: [{ name: 'ピカチュウ' }] }, { units: [{ name: 'ギャラドス' }] }];
        const before = { logCount: 0 };
        expect(luckNotes(before, 0, {}, { events: [event(false)], sides, logs: [] }, { events: [event(true)] })).toEqual(['ピカチュウのかみなりは外れた']);
        expect(luckNotes(before, 0, {}, { events: [event(true)], sides, logs: [] }, { events: [event(true)] })).toEqual([]);
        expect(luckNotes(before, 0, {}, { events: [], sides, logs: [{ text: 'ギャラドス は体がしびれて動けない' }] }, { events: [] })).toEqual(['ギャラドスは体がしびれて動けなかった']);
    });

    it('分かれ目は、差がいちばん大きい場面。小さい差だけなら出さない', () => {
        const picks = [{ turn: 1, loss: NOTABLE_LOSS }, { turn: 3, loss: 2 }, { turn: 4, loss: 2 }];
        expect(turningPoint({ picks })).toBe(1);
        expect(turningHtml({ picks }).includes('3ターン目') && turningHtml({ picks }).includes('data-turning="1"')).toBe(true);
        expect(turningPoint({ picks: [{ turn: 1, loss: NOTABLE_LOSS - 0.1 }] })).toBe(null);
        expect(turningHtml({ picks: [] })).toBe('');
        // もう大差で負けていた場面は選ばない。勝敗の点が入った差は、1匹ぶんとして比べる
        expect(turningPoint({ picks: [{ turn: 1, loss: 1.4, gap: 0 }, { turn: 4, loss: 2.5, gap: -5 }] })).toBe(0);
        expect(turningPoint({ picks: [{ turn: 1, loss: 2.4, gap: 0 }, { turn: 9, loss: 96, gap: -2 }] })).toBe(0);
        expect(turningPoint({ picks: [{ turn: 4, loss: 2.5, gap: -5 }] })).toBe(null);
    });

    it('すぐに終わる対戦（フェイズを終えるだけ）でも調べられる', () => {
        const game = new Game([{ name: 'A' }, { name: 'B', isCPU: true }], { seed: 4, first: 0, rules: 3 });
        game.applyCommand(0, chooseCommand(game, 0));
        game.applyCommand(1, chooseCommand(game, 1));
        game.applyCommand(0, { type: 'end' });
        const steps = analyze(game.persist(), 0);
        let last;
        do last = steps.next(); while (!last.done);
        expect(last.value.checked).toBe(1);
        expect(last.value.points).toEqual([]);
    });

    it('Worker が使えなければ画面の側で調べる。やめたら結果は届かない', () => {
        const record = finished(5).persist();
        const run = (stopAfter) => {
            const queue = [];
            const seen = { progress: 0, result: null };
            const stop = startReview(record, 0, {
                onProgress: () => { seen.progress++; },
                onDone: (r) => { seen.result = r; },
                onError: () => { throw new Error('error'); }
            }, { create: () => { throw new Error('no worker'); }, schedule: (fn) => queue.push(fn) });
            for (let n = 0; queue.length; n++) {
                if (n === stopAfter) stop();
                queue.shift()();
            }
            return seen;
        };
        expect(run(-1).result).toEqual(analyzeAll(record, 0));
        expect(run(3).result).toBe(null);
    });
});
