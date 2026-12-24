import { describe, it, expect } from 'vitest';
import { LEVELS, COLS, createGame, applyCommand, replay, restore, deal, botSolves, RULES, pairsOf, removePair, connected, suggest } from '../public/js/game.js';
import { normalizeStats, recordGame } from '../public/js/stats.js';

// おすすめの組を選び続け、なければ書き足す打ち手
function play(level, seed) {
    const state = createGame({ level, seed });
    for (let i = 0; i < 2000 && state.phase === 'play'; i++) {
        const move = suggest(state);
        if (move) applyCommand(state, { type: 'pair', ...move });
        else if (!applyCommand(state, { type: 'add' })) applyCommand(state, { type: 'end' });
    }
    return state;
}

describe('ルール', () => {
    it('よこ・たて・ななめ・行またぎで、間が消えていればつながる', () => {
        const cells = [1, 0, 1, 2, 2, 2, 2, 2, 3, 4, 5, 6];
        expect(connected(cells, 0, 2)).toBe(true);
        expect(connected(cells, 8, 9)).toBe(true);
        expect(connected(cells, 0, 9)).toBe(true);
        expect(connected(cells, 0, 10)).toBe(true);
        expect(connected(cells, 2, 9)).toBe(false);
        expect(connected(cells, 3, 9)).toBe(false);
    });

    it('空になった行は詰める', () => {
        const cells = [...Array(COLS - 2).fill(0), 4, 6, 1];
        expect(removePair(cells, COLS - 2, COLS - 1)).toEqual({ cells: [1], rows: 1 });
    });

    it('やさしいは、自動の打ち手が解ける並びから始まる', () => {
        for (let seed = 1; seed <= 30; seed++) expect(botSolves(deal('easy', seed), RULES.easy.adds)).toBe(true);
    });

    it('どの難しさも自動対局が最後まで進む', () => {
        for (const level of LEVELS) {
            const state = play(level, 3);
            expect(state.phase).toBe('over');
            expect(pairsOf(state.cells).length === 0 || state.won).toBe(true);
        }
    });
});

describe('記録からの再現', () => {
    it('同じ記録から同じ局面になり、戻すと1手前になる', () => {
        const state = play('normal', 9);
        expect(replay(state, state.log)).toEqual(state);
        const fresh = createGame({ seed: 5 });
        const move = suggest(fresh);
        const before = structuredClone(fresh);
        applyCommand(fresh, { type: 'pair', ...move });
        applyCommand(fresh, { type: 'undo' });
        expect(fresh).toEqual(before);
    });

    it('途中の保存を読み直せる。壊れた保存は読まない', () => {
        const state = createGame({ seed: 3 });
        applyCommand(state, { type: 'add' });
        expect(restore(JSON.parse(JSON.stringify(state)))).toEqual(state);
        expect(restore({ version: 1, phase: 'play' })).toBeNull();
        const stats = normalizeStats(null);
        expect(recordGame(stats, 'normal', { score: 90, won: true }).best).toBe(true);
    });
});
