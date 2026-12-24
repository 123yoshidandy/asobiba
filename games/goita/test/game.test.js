import { describe, it, expect } from 'vitest';
import Game, { DECK, canReceive, legalAttacks, handBonus } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';
import { makeGame, setHands } from './helpers.js';

describe('決まり', () => {
    it('駒は32枚。王は香と し を受けられない', () => {
        expect(DECK.length).toBe(32);
        expect(canReceive('G', 'G')).toBe(true);
        expect(canReceive('G', 'K')).toBe(true);
        expect(canReceive('L', 'K')).toBe(false);
        expect(canReceive('P', 'K')).toBe(false);
    });

    it('王で攻められるのは、王が見えている・2枚持ち・最後の1枚のときだけ', () => {
        expect(legalAttacks(['K', 'G', 'P', 'P'], 'P', false)).toEqual(['G', 'P']);
        expect(legalAttacks(['K', 'G', 'P', 'P'], 'P', true)).toContain('K');
        expect(legalAttacks(['K', 'K', 'G', 'P'], 'P', false)).toContain('K');
        expect(legalAttacks(['K', 'G'], 'G', false)).toEqual(['K']);
    });

    it('し6枚以上の点', () => {
        expect(handBonus(['P', 'P', 'P', 'P', 'P', 'P', 'G', 'G'])).toBe(60);
        expect(handBonus(['P', 'P', 'P', 'P', 'P', 'P', 'G', 'H'])).toBe(40);
        expect(handBonus(['P', 'P', 'P', 'P', 'P', 'P', 'P', 'K'])).toBe(100);
        expect(handBonus(['P', 'P', 'P', 'P', 'P', 'P', 'P', 'P'])).toBe(100);
    });

    it('伏せた駒と同じ駒で上がると2倍。受けて上がると2倍にならない', () => {
        const hands = [['H', 'H'], ['G', 'P'], ['S', 'P'], ['N', 'P']];
        const game = setHands(makeGame(1), hands);
        expect(game.applyCommand(0, { type: 'lead', hide: 'H', attack: 'H' })).toBe(true);
        expect(game.history.at(-1)).toMatchObject({ points: 80, doubled: true, team: 0 });
        const other = setHands(makeGame(1), [['H', 'P', 'P', 'P'], ['H', 'H'], ['S', 'P'], ['N', 'P']]);
        other.applyCommand(0, { type: 'lead', hide: 'P', attack: 'H' });
        expect(other.applyCommand(1, { type: 'receive', piece: 'H', attack: 'H' })).toBe(true);
        expect(other.history.at(-1)).toMatchObject({ points: 40, doubled: false, team: 1 });
    });

    it('3人が「なし」なら、攻めた人がまた伏せて攻める', () => {
        const game = setHands(makeGame(2), [['G', 'G', 'P', 'P'], ['S', 'S'], ['N', 'N'], ['L', 'L']]);
        game.applyCommand(0, { type: 'lead', hide: 'P', attack: 'G' });
        for (const seat of [1, 2, 3]) expect(game.applyCommand(seat, { type: 'pass' })).toBe(true);
        expect([game.phase, game.turn]).toEqual(['lead', 0]);
    });

    it('CPU だけで最後まで進み、記録から同じ局面になる', () => {
        for (let seed = 1; seed <= 30; seed++) {
            const game = makeGame(seed);
            game.players.forEach((p) => { p.isCPU = true; });
            for (let i = 0; i < 4000 && !game.isOver(); i++) expect(runCpuStep(game, seed % 2 ? PROFILES.easy : PROFILES.normal), game.lastError).toBe(true);
            expect(game.isOver()).toBe(true);
            const { players, options, commands } = game.persist();
            const again = Game.replay(players, options, commands);
            expect(again.scores).toEqual(game.scores);
            expect(again.history).toEqual(game.history);
        }
    });

    it('隠した駒だけが違う卓は、ビューに差がない', () => {
        const a = setHands(makeGame(3), [['G', 'G', 'P', 'P'], ['S', 'S'], ['N', 'N'], ['L', 'L']]);
        const b = setHands(makeGame(3), [['G', 'G', 'H', 'P'], ['B', 'B'], ['N', 'N'], ['L', 'L']]);
        a.applyCommand(0, { type: 'lead', hide: 'P', attack: 'G' });
        b.applyCommand(0, { type: 'lead', hide: 'H', attack: 'G' });
        for (const seat of [3, null]) {
            const strip = (game) => JSON.stringify({ ...createGameView(game, seat), hand: null, legal: null });
            expect(strip(a)).toBe(strip(b));
        }
        // 組の相手にも伏せ駒は見えない
        expect(createGameView(a, 2).table[0][0]).toEqual({ kind: 'hide', piece: null });
        expect(createGameView(a, 0).table[0][0]).toEqual({ kind: 'hide', piece: 'P' });
    });
});
