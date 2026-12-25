import { describe, it, expect } from 'vitest';
import Game, { HELD_MESSAGE } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, isCpuTurn } from '../public/js/cpu-player.js';
import { CITIES, STRAIN_CARDS } from '../public/js/cities.js';
import { C, players, makeGame, clearBoard, setCubes, setHand, moveTo } from './helpers.js';

const strainGame = (n = 2, options = {}) => new Game(players(n), { seed: 3, level: 'standard', strain: 'virulent', ...options });
// 盤を空にして、色 0 を強い株にし、指定の効果を出した状態にする
function arrange(keys, options) {
    const game = strainGame(2, options);
    clearBoard(game);
    game.strainColor = 0;
    game.strainSeen = [...keys];
    return game;
}

describe('強い株', () => {
    it('使わない対局は、これまでと同じ並びになる', () => {
        const plain = makeGame(2, { seed: 9 });
        const off = new Game(players(2), { seed: 9, strain: 'none' });
        expect(off.playerDeck).toEqual(plain.playerDeck);
        expect(off.options.strain).toBeUndefined();
        expect(createGameView(off, 0).strain).toBeNull();
    });

    it('伝染の枚数だけ効果を選び、引くまでビューに入れない', () => {
        const game = strainGame();
        expect(game.strainCards).toHaveLength(5);
        expect(new Set(game.strainCards).size).toBe(5);
        const view = JSON.stringify(createGameView(game, 0));
        STRAIN_CARDS.forEach(card => expect(view).not.toMatch(new RegExp(`"${card.key}"(?!:)`)));
    });

    it('最初の伝染で、いちばん多い色が強い株になる', () => {
        const game = strainGame();
        clearBoard(game);
        setCubes(game, { Tokyo: 3, Seoul: 3 });
        game.strainCards = ['complex'];
        game.strainEpidemic(0);
        expect(game.strainColor).toBe(CITIES[C('Tokyo')].color);
        expect(game.strainSeen).toEqual(['complex']);
    });

    it('複雑な分子構造：治療薬に1枚多く要る', () => {
        const game = arrange(['complex']);
        expect(game.needForCure(0, 0)).toBe(game.needForCure(0) + 1);
        expect(game.needForCure(0, 1)).toBe(game.needForCure(0));
        game.cures[0] = 1;
        expect(game.needForCure(0, 0)).toBe(game.needForCure(0));
    });

    it('政府の介入：治療するまで、その都市から出られない', () => {
        const game = arrange(['government']);
        game.current = 0;
        moveTo(game, 0, 'Paris');
        setCubes(game, { Paris: [2, 0, 0, 0] });
        expect(game.applyCommand(0, { type: 'drive', to: C('London') })).toBe(false);
        expect(game.lastError).toBe(HELD_MESSAGE);
        setHand(game, 1, [48]);
        expect(game.applyCommand(1, { type: 'event', card: 48, pawn: 0, to: C('Tokyo') })).toBe(false);
        expect(createGameView(game, 0).strain.held).toEqual([C('Paris')]);
        expect(game.applyCommand(0, { type: 'treat', color: 0 })).toBe(true);
        expect(game.applyCommand(0, { type: 'drive', to: C('London') })).toBe(true);
    });

    it('慢性化：感染で強い株のない都市には2個置く', () => {
        const game = arrange(['chronic']);
        const [city, other] = CITIES.filter(c => c.color === 0 && !game.prevented(c.id, 0)).map(c => c.id);
        game.infectionDeck = [city, other];
        game.rateIndex = 0;
        game.quiet = false;
        game.infectStep();
        expect(game.cubes[city][0]).toBe(2);
        expect(game.cubes[other][0]).toBe(2);
    });

    it('急な悪化：アウトブレイクを2回分に数える', () => {
        const game = arrange(['slope']);
        const city = CITIES.find(c => c.color === 0 && !game.prevented(c.id, 0)).id;
        game.cubes[city][0] = 3;
        game.supply[0] -= 3;
        game.infect(city, 0, 1);
        expect(game.outbreaks).toBeGreaterThanOrEqual(2);
    });

    it('大きな損失と見えない患者', () => {
        const game = arrange([]);
        game.strainCards = ['loss', 'uncounted'];
        game.strainEpidemic(0);
        expect(game.supply[0]).toBe(20);
        expect(game.onBoard(0)).toBe(0);
        const city = CITIES.find(c => c.color === 0 && !game.prevented(c.id, 0)).id;
        game.cubes[city][0] = 1;
        game.supply[0]--;
        game.strainEpidemic(1);
        expect(game.cubes[city][0]).toBe(2);
    });

    it('CPU だけで最後まで進み、記録から同じに再現できる', () => {
        for (let seed = 1; seed <= 4; seed++) {
            const game = new Game(players(2 + (seed % 3), true), { seed, level: 'heroic', strain: 'virulent', events: 'random' });
            for (let i = 0; i < 2000 && !game.isOver() && isCpuTurn(game); i++) expect(runCpuStep(game)).toBe(true);
            expect(game.isOver()).toBe(true);
            const saved = game.persist();
            const again = Game.replay(saved.players, saved.options, saved.commands);
            expect(createGameView(again, 0)).toEqual(createGameView(game, 0));
        }
    });
});
