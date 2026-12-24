import { describe, it, expect } from 'vitest';
import { createGame, applyCommand, replay, foundationTop, legalCommands } from '../public/js/game.js';
import { heuristicCommand, suggest } from '../public/js/hint.js';
import adapter from '../public/js/race-adapter.js';
import { normalizeStats, recordGame } from '../public/js/stats.js';

const cardsOf = (game) => [...game.stock, ...game.waste, ...(game.foundationCards?.flat() ?? []), ...game.tableau.flatMap(p => [...p.down, ...p.up])];

describe('2組のトランプ', () => {
    it('104枚を9列に配り、組札は8つ。1組の局面は変わらない', () => {
        const game = createGame({ seed: 1, decks: 2 });
        expect(game.tableau.map(p => p.down.length + p.up.length)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
        expect(game.stock).toHaveLength(59);
        expect(game.foundations).toHaveLength(8);
        expect(new Set(cardsOf(game)).size).toBe(104);
        expect(createGame({ seed: 1 }).decks).toBeUndefined();
    });

    it('同じ札の2枚を、別々の組札に置ける', () => {
        const game = createGame({ seed: 1, decks: 2 });
        game.waste = [0, 52];
        game.tableau = game.tableau.map(() => ({ down: [], up: [] }));
        applyCommand(game, { type: 'move', from: 'w', to: 'f' });
        applyCommand(game, { type: 'move', from: 'w', to: 'f' });
        expect([foundationTop(game, 0), foundationTop(game, 4)]).toEqual([52, 0]);
    });

    it('進む手を打ち続けても札は増減せず、記録から同じ局面になる', () => {
        const game = createGame({ seed: 7, decks: 2 });
        expect(suggest(game).kind).toBe('guess');
        for (let i = 0; i < 400; i++) {
            const command = heuristicCommand(game);
            if (!command) break;
            expect(applyCommand(game, command).ok).toBe(true);
        }
        expect(new Set(cardsOf(game)).size).toBe(104);
        expect(replay(game)).toEqual(game);
        expect(game.won || legalCommands(game).length > 0).toBe(true); // 上がったあとは、打てる手がない
    });

    it('部屋の設定と記録を分ける', () => {
        const settings = adapter.settings.validate({ draw: 1, minutes: 5, decks: 2 });
        const game = adapter.create({ seed: 3, settings });
        adapter.cpu.step(game, { level: 'strong', random: () => 0.9 });
        expect(adapter.replay({ seed: 3, settings, log: adapter.logOf(game) }).tableau).toEqual(game.tableau);
        const stats = normalizeStats(null);
        recordGame(stats, 1, { won: true, moves: 200, ms: 1000, decks: 2 });
        expect(stats.free[1].played).toBe(0);
        expect(normalizeStats(JSON.parse(JSON.stringify(stats))).free['d2-1'].won).toBe(1);
    });
});
