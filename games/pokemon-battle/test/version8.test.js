import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { muteFaded, withoutSelfMarks, withoutAddedFaints } from './helpers.js';
import { chooseCommand, pushOf } from '../public/js/cpu-player.js';
import { RULES_VERSION } from '../public/js/data.js';
import { defaultTeam } from '../public/js/team.js';

// 版8を入れる前に取った、版7の「つよい」同士の対戦の指紋（手・記録・局面・結果）。3 は30ターンの判定まで続く対戦
const BEFORE7 = { 3: 2774814155, 6: 3089777911 };

function digest(rules, seed) {
    const game = muteFaded(new Game([{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }], { seed, rules, level: 'strong' }));
    for (let n = 0; n < 1000 && !game.isOver(); n++) {
        const seat = game.actors()[0];
        if (!game.applyCommand(seat, chooseCommand(game, seat))) throw new Error(game.lastError);
    }
    const text = JSON.stringify([game.commands, withoutAddedFaints(withoutSelfMarks(game.logs)), game.sides, game.result]);
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
    return h >>> 0;
}

// ピカチュウ（席0。HPが減っている）と、フシギバナの1対1
function scene(rules, { round = 20, hp = 44, foeHp = 140, options = {} } = {}) {
    const game = new Game([{ name: 'A', isCPU: true }, { name: 'B' }], { seed: 3, map: 0, first: 0, rules, ...options });
    for (const seat of [0, 1]) game.applyCommand(seat, { type: 'team', team: defaultTeam() });
    game.sides.forEach((side, seat) => side.units.forEach((u, i) => {
        if (i !== (seat ? 2 : 3)) Object.assign(u, { fainted: true, hp: 0 });
    }));
    Object.assign(game.sides[0].units[3], { x: 2, y: 8, hp });
    Object.assign(game.sides[1].units[2], { x: 0, y: 4, hp: foeHp });
    game.round = round;
    return game;
}

describe('版8', () => {
    it('今判定したら負けの終盤は、離れて待たずに仕掛ける', () => {
        expect(RULES_VERSION).toBe(8);
        expect(chooseCommand(scene(7), 0, 'strong').move).toBe(null);
        expect(chooseCommand(scene(8), 0, 'strong').target).toBe(2);
        expect(pushOf(scene(8), 0)).toBe(1);
        expect(pushOf(scene(8), 1)).toBe(0); // 勝っている側
        expect(pushOf(scene(8, { round: 8 }), 0)).toBe(0);
        const tied = scene(8);
        for (const side of tied.sides) for (const u of side.units) if (!u.fainted) u.hp = u.maxHp;
        expect(pushOf(tied, 0)).toBe(0);
        for (const options of [{ league: 1 }, { gym: 'brock' }]) expect(pushOf(scene(8, { options }), 0)).toBe(0);
    });

    it('版7の対戦は、版8を入れる前と同じ結果になる（つよい CPU の手も同じ）', () => {
        for (const [seed, hash] of Object.entries(BEFORE7)) expect(`${seed} ${digest(7, Number(seed))}`).toBe(`${seed} ${hash}`);
    });
});
