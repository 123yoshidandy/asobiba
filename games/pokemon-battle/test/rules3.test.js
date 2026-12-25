import { describe, it, expect } from 'vitest';
import Game, { normalizeTeam, downgradeTeam } from '../public/js/game.js';
import { SPECIES, SPECIES_IDS, SPECIES_IDS_OLD, DEFAULT_RULES2 } from '../public/js/data.js';
import { ABILITIES, ABILITY_OF, ITEMS, ITEM_PICKS, strike, pickItems } from '../public/js/traits.js';
import { cpuTeam, chooseCommand } from '../public/js/cpu-player.js';
import { defaultTeam } from '../public/js/team.js';

const team3 = (ids, items = []) => ids.map((id, i) => ({ id, moves: [...SPECIES[id].set], rules: DEFAULT_RULES2, item: items[i] ?? null }));
const A = ['garchomp', 'gengar', 'golem', 'lapras', 'blissey', 'scizor'];
const B = ['snorlax', 'dragonite', 'pikachu', 'weavile', 'mimikyu', 'crobat'];

function battle(a = team3(A), b = team3(B)) {
    const game = new Game([{ name: 'A' }, { name: 'B' }], { seed: 5, map: 0, first: 0, rules: 3 });
    expect(game.applyCommand(0, { type: 'team', team: a }), game.lastError).toBe(true);
    expect(game.applyCommand(1, { type: 'team', team: b }), game.lastError).toBe(true);
    return game;
}

describe('版3：特性と持ち物', () => {
    it('どのポケモンにも特性とおすすめの持ち物がある。コマの略称は重ならない', () => {
        expect(SPECIES_IDS.length).toBe(36);
        expect(SPECIES_IDS_OLD.length).toBe(24);
        expect(new Set(SPECIES_IDS.map(id => SPECIES[id].short)).size).toBe(36);
        for (const id of SPECIES_IDS) {
            expect(ABILITIES[ABILITY_OF[id]]).toBeTruthy();
            expect(ITEM_PICKS[id].every(x => Object.hasOwn(ITEMS, x))).toBe(true);
        }
        expect(new Set(pickItems(A)).size).toBe(6);
    });

    it('同じ持ち物は1チームに1つ。持ち物なしの保存はそのまま読める', () => {
        expect(normalizeTeam(team3(A, ['lum', 'lum']), 3)).toBe(null);
        const old = team3(A).map(({ item, ...rest }) => rest);
        expect(normalizeTeam(old, 3).every(t => t.item === null)).toBe(true);
        expect(new Set(defaultTeam().map(t => t.item)).size).toBe(6);
    });

    it('前の版には、新しいポケモンと持ち物を送らない。CPU も前の版は24種から選ぶ', () => {
        const down = downgradeTeam(team3(A, pickItems(A)), 2);
        expect(normalizeTeam(down, 2)).toBeTruthy();
        expect(down.every(t => !('item' in t))).toBe(true);
        for (let seed = 1; seed <= 50; seed++) {
            expect(cpuTeam(seed, 0, 'strong', 2).every(t => SPECIES_IDS_OLD.includes(t.id))).toBe(true);
        }
    });

    it('じめんはふゆうに効かず、きあいのタスキは満タンから1残す', () => {
        const game = battle(team3(A), team3(B, ['sash']));
        const chomp = game.sides[0].units[0];
        const gengarSide = battle(team3(B), team3(A)).sides[1].units[1];
        expect(strike(game, 0, chomp, gengarSide, 'earthquake', 1).damage).toBe(0);
        const target = { ...game.sides[1].units[0], hp: 10, maxHp: 10 };
        const hit = strike(game, 0, chomp, target, 'earthquake', 1);
        expect(hit.damage).toBe(9);
        expect(hit.endure).toBe('item');
    });

    it('つよい CPU 同士の対局は、記録から同じ結果になる', () => {
        const game = new Game([{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }], { seed: 9, rules: 3, level: 'strong' });
        let n = 0;
        while (!game.isOver() && n++ < 2000) {
            const seat = game.actors()[0];
            expect(game.applyCommand(seat, chooseCommand(game, seat, 'strong')), game.lastError).toBe(true);
        }
        const replay = Game.replay(game.players, game.options, game.commands);
        expect(replay.sides).toEqual(game.sides);
    });
});
