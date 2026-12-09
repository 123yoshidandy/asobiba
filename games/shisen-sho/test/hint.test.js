import { describe, it, expect } from 'vitest';
import { createGame, applyCommand, SIZE_IDS, legalPairs } from '../public/js/game.js';
import { suggest, commandText, undoCountToSolvable } from '../public/js/hint.js';
import { solve } from '../public/js/solver.js';
import { boardOf } from './helpers.js';

describe('ヒント', () => {
    it('ヒントの手を打ち続けると、上がる（どの大きさでも）', () => {
        for (const size of SIZE_IDS) {
            const game = createGame({ seed: 2, size });
            for (let step = 0; step < 100 && !game.won; step++) {
                const hint = suggest(game);
                expect(hint.kind).toBe('solver');
                expect(applyCommand(game, hint.command).ok).toBe(true);
            }
            expect(game.won).toBe(true);
            expect(game.shuffles).toBe(0);
        }
    });

    it('上がった局面では、すすめる手がない', () => {
        const game = createGame({ seed: 1, size: 'small' });
        game.won = true;
        expect(suggest(game)).toEqual({ kind: 'none', command: null, undo: null });
    });

    it('消せるペアがない局面では、dead と答える', () => {
        // 同じ絵柄が、どこにもつなげられない形（3×3 の全面）では、周りの牌どうしは外側からつながるので、別の盤で作る
        const game = createGame({ seed: 1, size: 'small' });
        game.tiles = game.tiles.map((_, i) => i);
        expect(legalPairs(game)).toHaveLength(0);
        expect(suggest(game)).toMatchObject({ kind: 'dead', command: null });
    });

    it('上限が小さくて手順が決まらないときは、つなげられるペアを添えて guess と答える', () => {
        const hint = suggest(createGame({ seed: 31, size: 'large' }), { maxNodes: 1 });
        expect(hint.kind).toBe('guess');
        expect(applyCommand(createGame({ seed: 31, size: 'large' }), hint.command).ok).toBe(true);
    });

    it('消し切れなくなった局面は、lost と答え、何手戻せばよいかを伝える', () => {
        // 小さな盤（シード 10）で、ソルバーの手とはちがう手を9回選ぶと、行き止まりになる
        const game = createGame({ seed: 10, size: 'small' });
        for (let step = 0; step < 9; step++) {
            const pairs = legalPairs(game);
            const good = solve(game).commands[0];
            const wrong = pairs.filter(p => !(p.a === good.a && p.b === good.b)).sort((x, y) => (x.a * 7 + x.b) % 5 - (y.a * 7 + y.b) % 5)[0] ?? pairs[0];
            applyCommand(game, { type: 'remove', a: wrong.a, b: wrong.b });
        }
        expect(solve(game).status).toBe('unsolvable');
        const hint = suggest(game);
        expect(hint.kind).toBe('lost');
        expect(hint.undo).toBeGreaterThan(0);
        expect(undoCountToSolvable(game)).toBe(hint.undo);
        expect(legalPairs(game).some(p => p.a === hint.command.a && p.b === hint.command.b)).toBe(true);
    });

    it('操作の説明の文', () => {
        const game = createGame({ seed: 1, size: 'small' });
        const { a, b } = legalPairs(game)[0];
        expect(commandText(game, { type: 'remove', a, b })).toMatch(/を消した（(まっすぐ|\d回曲がる)）/);
        expect(commandText(game, { type: 'shuffle' })).toBe('牌を並べ替えた（残り2回）');
        expect(boardOf([[0]]).cols).toBe(1);
    });
});

describe('ソルバー', () => {
    it('作った問題はすべて解ける（並べ替えなしで）', () => {
        for (const size of SIZE_IDS) {
            for (let seed = 1; seed <= 15; seed++) {
                const game = createGame({ seed, size });
                const result = solve(game);
                expect(result.status).toBe('solved');
                expect(result.commands).toHaveLength(game.remaining / 2);
                for (const command of result.commands) expect(applyCommand(game, command).ok).toBe(true);
                expect(game.won).toBe(true);
            }
        }
    });

    it('消せるペアがなければ dead', () => {
        const game = createGame({ seed: 1, size: 'small' });
        game.tiles = game.tiles.map((_, i) => i);
        expect(solve(game).status).toBe('dead');
    });
});
