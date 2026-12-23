import { describe, it, expect } from 'vitest';
import { createGame, applyCommand, commandError, replay } from '../public/js/game.js';
import { suggest, undoCountToSolvable, commandText, cardText, reasonText } from '../public/js/hint.js';
import { pickSolvableSeed } from '../public/js/solver.js';
import { makeGame, at } from './helpers.js';

describe('ヒント', () => {
    it('解ける配置では、すすめた手を打ち続けると、上がりまで届く', () => {
        const game = createGame({ seed: pickSolvableSeed(9001) });
        let steps = 0;
        while (!game.won && steps < 200) {
            const hint = suggest(game);
            expect(hint.kind).toBe('solver');
            expect(commandError(game, hint.command)).toBeNull();
            applyCommand(game, hint.command);
            steps++;
        }
        expect(game.won).toBe(true);
    });

    it('取りきれなくなった局面では、取りきれないと伝える', () => {
        const bad = makeGame({ field: { [at(2, 2)]: 5, [at(2, 3)]: 6 }, stock: [3] });
        expect(suggest(bad)).toMatchObject({ kind: 'dead', command: null });
    });

    it('上がっていれば、すすめる手はない', () => {
        const game = createGame({ seed: 1 });
        game.won = true;
        expect(suggest(game)).toEqual({ kind: 'none', command: null, undo: null });
    });

    it('何手戻せば取りきれる局面に戻るかを、二分して探す', () => {
        // 解ける配置で、すすめと違う手を続けて、取りきれなくなるまで進める
        for (let base = 1; base < 40; base++) {
            const seed = pickSolvableSeed(base);
            const game = createGame({ seed });
            let guard = 0;
            while (suggest(game, { maxNodes: 20000 }).kind !== 'dead' && !game.won && guard++ < 60) {
                const hint = suggest(game, { maxNodes: 20000 });
                const others = [{ type: 'place', cell: 0 }, { type: 'place', cell: 1 }, { type: 'place', cell: 2 }, ...Array.from({ length: 48 }, (_, cell) => ({ type: 'place', cell }))]
                    .filter(c => !commandError(game, c) && JSON.stringify(c) !== JSON.stringify(hint.command));
                applyCommand(game, others[0] ?? hint.command);
            }
            if (suggest(game, { maxNodes: 20000 }).kind !== 'dead') continue;
            const back = undoCountToSolvable(game, { maxNodes: 20000 });
            expect(back).toBeGreaterThan(0);
            const at0 = replay({ seed, commands: game.commands.slice(0, game.commands.length - back) });
            expect(suggest(at0, { maxNodes: 20000 }).kind).toBe('solver');
            return;
        }
        throw new Error('取りきれなくなる局面が作れなかった');
    });

    it('すすめる手の理由：取れるようになる札の数と、ふさぐ札の数', () => {
        // 5 の組を取ると、左の 9 が取れるようになる
        const take = makeGame({ field: { [at(2, 2)]: 5, [at(3, 2)]: 5, [at(2, 1)]: 9, [at(1, 1)]: 1, [at(3, 1)]: 2, [at(2, 0)]: 3 } });
        expect(reasonText(take, { type: 'pair', a: at(2, 2), b: at(3, 2) })).toBe('新しく1枚が取れるようになります');
        // まわりに札がない空きに置いても、何もふさがない
        const free = makeGame({ field: { [at(2, 2)]: 5 }, stock: [7] });
        expect(reasonText(free, { type: 'place', cell: at(5, 7) })).toBe('となりの札をふさがない空きです');
    });

    it('操作を短い文にする', () => {
        const game = makeGame({ field: { [at(0, 1)]: 9, [at(2, 3)]: 9 }, stock: [2, 9] });
        expect(cardText(game.stock.at(-1))).toMatch(/^.9$/);
        expect(commandText(game, { type: 'pair', a: at(0, 1), b: at(2, 3) })).toMatch(/を取る/);
        expect(commandText(game, { type: 'take', cell: at(0, 1) })).toMatch(/今の札 .9 で、.9（1段2列）を取る/);
        expect(commandText(game, { type: 'place', cell: at(1, 4) })).toMatch(/今の札 .9 を、2段5列の空きに置く/);
    });
});
