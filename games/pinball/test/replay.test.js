import { describe, it, expect } from 'vitest';
import { createGame, replay, tick, applyCommand } from '../public/js/game.js';
import { playBot } from './helpers.js';

const fingerprint = (game) => JSON.stringify({
    tick: game.tick, phase: game.phase, score: game.score, ballsLeft: game.ballsLeft, multiplier: game.multiplier,
    lanes: game.lanes, ball: game.world.ball, flippers: game.world.flippers, targets: game.world.targetsDown, stats: game.stats
});

describe('記録からの再現', () => {
    it('同じシードと同じ入力なら、同じ結果になる（決定的）', () => {
        const a = playBot(21, { maxTicks: 120 * 40 });
        const b = playBot(21, { maxTicks: 120 * 40 });
        expect(fingerprint(a)).toBe(fingerprint(b));
        expect(a.score).toBeGreaterThan(0);
    });

    it('シードが違えば、打ち出しのばらつきで、動きが変わる', () => {
        const a = playBot(1, { maxTicks: 120 * 20 });
        const b = playBot(2, { maxTicks: 120 * 20 });
        expect(JSON.stringify(a.world.ball)).not.toBe(JSON.stringify(b.world.ball));
    });

    it('操作の記録（log）から再現すると、最後の状態まで同じになる', () => {
        const played = playBot(8, { maxTicks: 120 * 45 });
        const again = replay(8, played.log, { maxTicks: played.tick });
        expect(again.tick).toBe(played.tick);
        expect(fingerprint(again)).toBe(fingerprint(played));
    });

    it('記録を JSON にして戻しても、同じ結果になる（端末に保存できる形）', () => {
        const played = playBot(13, { maxTicks: 120 * 30 });
        const log = JSON.parse(JSON.stringify(played.log));
        expect(fingerprint(replay(13, log, { maxTicks: played.tick }))).toBe(fingerprint(played));
    });

    it('終わりまで遊んだ記録は、終わりまで再現できる（ボールを3個失う）', () => {
        const game = createGame(5);
        applyCommand(game, { type: 'plunger', down: true });
        for (let i = 0; i < 100; i++) tick(game);
        applyCommand(game, { type: 'plunger', down: false });
        let guard = 0;
        let nextLaunch = 0;
        while (game.phase !== 'over' && guard++ < 120 * 60 * 10) {
            tick(game); // フリッパーを使わない：ボールはいつか落ちる
            if (game.phase === 'ready' && !game.charging) {
                if (++nextLaunch > 5) { applyCommand(game, { type: 'plunger', down: true }); nextLaunch = -100; }
            }
            if (game.phase === 'ready' && game.charging && nextLaunch === -1) applyCommand(game, { type: 'plunger', down: false });
            if (game.charging) nextLaunch++;
        }
        expect(game.phase).toBe('over');
        const again = replay(5, game.log);
        expect(again.phase).toBe('over');
        expect(fingerprint(again)).toBe(fingerprint(game));
    });
});
