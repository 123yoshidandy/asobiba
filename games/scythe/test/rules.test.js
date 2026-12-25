import { describe, it, expect } from 'vitest';
import { OBJECTIVES, tierOf, structureBonusOf, stepTargets, controlledHexes, territoryCount } from '../public/js/rules.js';
import { COMBAT_DECK } from '../public/js/data.js';
import { makeGame, clearUnits, put, hexAt, MAP } from './helpers.js';
import { readFileSync } from 'node:fs';
import Game from '../public/js/game.js';

const pair = (a = ['nordic', 'industrial'], b = ['saxony', 'engineering']) => makeGame([a, b], 5);

// 戦闘の結果だけを決める
function fight(game, attack, defend) {
    game.players[0].power = 7;
    game.players[1].power = 7;
    game.players[0].cards = [...attack.cards];
    game.players[1].cards = [...defend.cards];
    game.combat = { hex: MAP.factory, attacker: 0, defender: 1, choices: { 0: attack, 1: defend } };
    game.step = 'combat';
    game.resumeTo = 'bottom';
    game.resolveCombat();
}

describe('戦闘のあと', () => {
    it('力が0でも戦闘カードを出して負ければ、1枚もらう', () => {
        const game = pair();
        fight(game, { power: 4, cards: [] }, { power: 0, cards: [2] });
        expect(game.players[1].cards).toHaveLength(1);
    });

    it('何も出さずに負けたら、もらわない', () => {
        const game = pair();
        fight(game, { power: 1, cards: [] }, { power: 0, cards: [] });
        expect(game.players[1].cards).toHaveLength(0);
    });

    it('出した力と戦闘カードは失い、カードは捨て札になる', () => {
        const game = pair();
        fight(game, { power: 3, cards: [5] }, { power: 2, cards: [] });
        expect([game.players[0].power, game.players[1].power]).toEqual([4, 5]);
        expect(game.combatDiscard).toEqual([5]);
    });

    it('戦闘の星は、サクソニーでなければ2つまで', () => {
        const game = pair();
        game.players[0].combatStars = 2;
        fight(game, { power: 3, cards: [] }, { power: 0, cards: [] });
        expect(game.players[0].combatStars).toBe(2);
    });
});

describe('目標と星', () => {
    it('「8つ以上の領地」は、工場を1つと数える', () => {
        const game = pair();
        clearUnits(game, 0);
        const others = MAP.hexes.filter(h => h.r !== null && h.terrain !== 'lake' && h.terrain !== 'factory' && !game.units.some(u => u.hex === h.id));
        [MAP.factory, ...others.slice(0, 6).map(h => h.id)].forEach(h => put(game, 0, 'worker', h));
        const test = OBJECTIVES.find(o => o.text === '8つ以上の領地を支配している').test;
        expect([controlledHexes(game, 0).length, territoryCount(game, 0)]).toEqual([7, 9]);
        expect(test(game.boardState(), 0)).toBe(false);
        put(game, 0, 'worker', others[6].id);
        expect(test(game.boardState(), 0)).toBe(true);
    });

    it('終わりの星が置かれたら、次の人の目標は公開しない', () => {
        const game = pair();
        game.players[1].objectives = [11];
        game.players[1].coins = 20;
        game.players[0].stars = { upgrade: true, mech: true, build: true, enlist: true, workers: true, power: true };
        game.turn = 1;
        game.afterCommand();
        expect(game.isOver()).toBe(true);
        expect(game.players[1].doneObjectives).toEqual([]);
    });

    it('目標は1枚まで。サクソニーは2枚とも', () => {
        const game = pair();
        game.players.forEach(p => { p.objectives = [11, 9]; p.coins = 20; p.popularity = 13; p.power = 10; });
        game.checkObjectives(0);
        game.checkObjectives(1);
        expect(game.players.map(p => p.doneObjectives.length)).toEqual([1, 2]);
    });
});

describe('得点と資源', () => {
    it('人気の段の境目は6と7、12と13', () => {
        expect([6, 7, 12, 13].map(n => tierOf(n).star)).toEqual([3, 4, 4, 5]);
    });

    it('建物の得点は、条件に合う数で 0・2・4・6・9', () => {
        const game = pair();
        const tunnels = MAP.hexes.filter(h => h.tunnel).map(h => h.id);
        const points = [0, 1, 2, 3, 4].map(n => {
            game.structures = tunnels.slice(0, n).map(hex => ({ seat: 0, type: 'mill', hex }));
            return structureBonusOf(game, 0, 3).points;
        });
        expect(points).toEqual([0, 2, 4, 6, 9]);
    });

    it('人気と力は上限（18・16）を超えない', () => {
        const game = pair();
        game.gain(0, { popularity: 40, power: 40 });
        expect([game.players[0].popularity, game.players[0].power]).toEqual([18, 16]);
    });

    it('労働者は8人まで。それより多くはもらえない', () => {
        const game = pair();
        game.gain(0, { workers: 20 }, hexAt(0, 5));
        expect(game.units.filter(u => u.seat === 0 && u.kind === 'worker')).toHaveLength(8);
    });

    it('戦闘カードは42枚。山が尽きたら捨て札を混ぜて引き、両方なければ引かない', () => {
        expect(COMBAT_DECK).toHaveLength(42);
        const game = pair();
        game.players[0].cards = [];
        game.combatDeck = [];
        game.combatDiscard = [4];
        game.drawCard(0);
        game.drawCard(0);
        expect(game.players[0].cards).toEqual([4]);
    });

    it('自分の鉱山は、自分にだけトンネルになる', () => {
        const game = pair();
        const from = hexAt(0, 5);
        const to = MAP.hexes.find(h => h.tunnel && !MAP.hexes[from].adj.includes(h.id)).id;
        expect(stepTargets(game, 0, 'worker', from)).not.toContain(to);
        game.structures = [{ seat: 0, type: 'mine', hex: from }];
        expect(stepTargets(game, 0, 'worker', from)).toContain(to);
        expect(stepTargets(game, 1, 'worker', from)).not.toContain(to);
    });
});

describe('版のない記録', () => {
    const { saved, expected } = JSON.parse(readFileSync(new URL('./fixtures/rules1-save.json', import.meta.url), 'utf8'));
    const summary = (game) => ({ turn: game.turn, step: game.step, coins: game.players.map(p => p.coins), stars: game.players.map(p => p.starCount), cards: game.players.map(p => p.cards), units: game.units.map(u => [u.id, u.hex]) });

    it('公開中の版で作った記録は、前の決まりで同じ局面になる', () => {
        const game = Game.replay(saved.players, saved.options, saved.commands);
        expect(game.options.rules).toBeUndefined();
        expect(summary(game)).toEqual(expected);
    });

    it('新しい対局は版2で、記録にも版が残る', () => {
        const game = new Game(saved.players, { seed: saved.options.seed });
        expect(game.persist().options.rules).toBe(2);
        expect(Game.replay(saved.players, game.persist().options, []).options.rules).toBe(2);
    });
});
