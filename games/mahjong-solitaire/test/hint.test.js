import { describe, it, expect } from 'vitest';
import { createGame, applyCommand, LAYOUT_IDS, legalPairs } from '../public/js/game.js';
import { suggest, commandText, undoCountToSolvable } from '../public/js/hint.js';
import { solve } from '../public/js/solver.js';

describe('ヒント', () => {
    it('ヒントの手を打ち続けると、上がる（どの形でも）', () => {
        for (const layout of LAYOUT_IDS) {
            const game = createGame({ seed: 2, layout });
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
        const game = createGame({ seed: 1, layout: 'small' });
        game.won = true;
        expect(suggest(game)).toEqual({ kind: 'none', command: null, undo: null });
    });

    it('取れるペアがない局面では、dead と答える', () => {
        // すべての牌を別の絵柄にする
        const game = createGame({ seed: 1, layout: 'small' });
        game.tiles = game.tiles.map((_, i) => i);
        expect(legalPairs(game)).toHaveLength(0);
        expect(suggest(game)).toMatchObject({ kind: 'dead', command: null });
    });

    it('上限が小さくて手順が決まらないときは、取れるペアを添えて guess と答える', () => {
        const hint = suggest(createGame({ seed: 31, layout: 'turtle' }), { maxNodes: 1 });
        expect(hint.kind).toBe('guess');
        expect(hint.undo).toBeNull();
        expect(applyCommand(createGame({ seed: 31, layout: 'turtle' }), hint.command).ok).toBe(true);
    });

    it('消し切れなくなった局面は、lost と答え、何手戻せばよいかを伝える', () => {
        // 小さな形で、ソルバーの手とはちがう手を選び続けて、行き止まりの局面を探す
        let found = null;
        for (let seed = 1; seed <= 40 && !found; seed++) {
            const game = createGame({ seed, layout: 'small' });
            for (let step = 0; step < 24 && !game.won; step++) {
                const pairs = legalPairs(game);
                if (!pairs.length) break;
                const good = solve(game).commands[0];
                const wrong = pairs.filter(p => !(p.a === good?.a && p.b === good?.b))[0] ?? pairs[0];
                applyCommand(game, { type: 'remove', a: wrong.a, b: wrong.b });
                if (!game.won && legalPairs(game).length && solve(game).status === 'unsolvable') {
                    found = game;
                    break;
                }
            }
        }
        expect(found).not.toBeNull();
        const hint = suggest(found);
        expect(hint.kind).toBe('lost');
        expect(hint.undo).toBeGreaterThan(0);
        expect(undoCountToSolvable(found)).toBe(hint.undo);
        expect(legalPairs(found).some(p => p.a === hint.command.a && p.b === hint.command.b)).toBe(true);
    });

    it('操作の説明の文', () => {
        const game = createGame({ seed: 1, layout: 'small' });
        const { a, b } = legalPairs(game)[0];
        expect(commandText(game, { type: 'remove', a, b })).toMatch(/を消した$/);
        expect(commandText(game, { type: 'shuffle' })).toBe('牌を並べ替えた（残り2回）');
    });
});

describe('ソルバー', () => {
    it('作った問題はすべて解ける（並べ替えなしで）', () => {
        for (const layout of LAYOUT_IDS) {
            for (let seed = 1; seed <= 15; seed++) {
                const game = createGame({ seed, layout });
                const result = solve(game);
                expect(result.status).toBe('solved');
                expect(result.commands).toHaveLength(game.remaining / 2);
                for (const command of result.commands) expect(applyCommand(game, command).ok).toBe(true);
                expect(game.won).toBe(true);
            }
        }
    });

    it('取れるペアがなければ dead', () => {
        const game = createGame({ seed: 1, layout: 'small' });
        game.tiles = game.tiles.map((_, i) => i);
        expect(solve(game).status).toBe('dead');
    });

    it('同じ局面からは、同じ手順が出る', () => {
        const a = solve(createGame({ seed: 7, layout: 'turtle' }));
        const b = solve(createGame({ seed: 7, layout: 'turtle' }));
        expect(a).toEqual(b);
    });
});
