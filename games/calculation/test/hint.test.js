import { describe, it, expect } from 'vitest';
import { createGame, applyCommand, moveError, replay } from '../public/js/game.js';
import { suggest, undoCountToSolvable, commandText, cardText } from '../public/js/hint.js';
import { pickSolvableSeed } from '../public/js/solver.js';
import { makeGame } from './helpers.js';

describe('ヒント', () => {
    it('解ける配置では、すすめた手を打ち続けると、上がりまで届く', () => {
        const game = createGame({ seed: pickSolvableSeed(9001) });
        let steps = 0;
        while (!game.won && steps < 200) {
            const hint = suggest(game);
            expect(hint.kind).toBe('solver');
            expect(moveError(game, hint.command)).toBeNull();
            applyCommand(game, hint.command);
            steps++;
        }
        expect(game.won).toBe(true);
    });

    it('手順を見つけた配置では、途中で探し直して見失わずに上がる', () => {
        // この配置は、毎回探し直すと、途中で手順が決まらなくなって上がれなかった
        const game = createGame({ seed: 2822419537 });
        for (let step = 0; step < 200 && !game.won; step++) {
            const hint = suggest(game);
            expect(hint.kind).toBe('solver');
            applyCommand(game, hint.command);
        }
        expect(game.won).toBe(true);
    }, 60_000);

    it('上がれなくなった局面では、上がれないと伝える', () => {
        const bad = makeGame({ waste: [[12, 13]], found: [11, 13, 13, 13] });
        expect(suggest(bad)).toMatchObject({ kind: 'dead', command: null });
    });

    it('上がっていれば、すすめる手はない', () => {
        const game = createGame({ seed: 1 });
        game.won = true;
        expect(suggest(game)).toEqual({ kind: 'none', command: null, undo: null });
    });

    it('何手戻せば上がれる局面に戻るかを、二分して探す', () => {
        const seed = pickSolvableSeed(31337);
        const game = createGame({ seed });
        // 上がれる手順の途中から、わざと最初の手と違う手を続けて打ち、上がれなくなるまで進める
        let guard = 0;
        while (suggest(game, { maxNodes: 20000 }).kind !== 'dead' && !game.won && game.stock.length && guard++ < 60) {
            const hint = suggest(game, { maxNodes: 20000 });
            const worst = ['w0', 'w1', 'w2', 'w3'].map(to => ({ type: 'move', from: 's', to })).find(c => !moveError(game, c) && (hint.command?.to !== c.to));
            applyCommand(game, worst ?? hint.command);
        }
        if (suggest(game, { maxNodes: 20000 }).kind !== 'dead') return; // 上がれなくならなければ、試すことがない
        const back = undoCountToSolvable(game, { maxNodes: 20000 });
        expect(back).toBeGreaterThan(0);
        const at = replay({ seed, commands: game.commands.slice(0, game.commands.length - back) });
        expect(suggest(at, { maxNodes: 20000 }).kind).toBe('solver');
    });

    it('操作を短い文にする', () => {
        const game = makeGame({ stock: [9, 2], waste: [[5]] });
        expect(cardText(game.stock.at(-1))).toMatch(/^.2$/);
        expect(commandText(game, { type: 'move', from: 's', to: 'f0' })).toMatch(/2 を組札へ/);
        expect(commandText(game, { type: 'move', from: 's', to: 'w0' })).toMatch(/を控えの .5 の上へ/);
        expect(commandText(game, { type: 'move', from: 's', to: 'w1' })).toMatch(/を空いた控えへ/);
    });
});
