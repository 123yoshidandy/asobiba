import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { muteFaded, withoutSelfMarks, withoutAddedFaints } from './helpers.js';
import { chooseCommand } from '../public/js/cpu-player.js';
import { RULES_VERSION } from '../public/js/data.js';

// 版7を入れる前に取った、版6の対戦の指紋（手・記録・局面・結果）
const BEFORE6 = {
    'easy/1': 2828612598,
    'easy/2': 1562759177,
    'easy/3': 1758644155,
    'easy/4': 2675310072,
    'normal/1': 148610403,
    'normal/2': 2980234563,
    'normal/3': 3460223145,
    'normal/4': 4165508217,
    'normal/5': 4074752112,
    'normal/6': 2224402344,
    'strong/1': 663619683,
    'strong/2': 847089450,
    'strong/3': 1040664778,
    'strong/4': 233864183,
    'strong/5': 293465517,
    'strong/6': 3660375957,
    'strong/7': 3372601309,
    'strong/8': 4182348242
};

function digest(rules, seed, level) {
    const game = muteFaded(new Game([{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }], { seed, rules, level }));
    for (let n = 0; n < 1000 && !game.isOver(); n++) {
        const seat = game.actors()[0];
        if (!game.applyCommand(seat, chooseCommand(game, seat))) throw new Error(game.lastError);
    }
    const text = JSON.stringify([game.commands, withoutAddedFaints(withoutSelfMarks(game.logs)), game.sides, game.result]);
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
    return h >>> 0;
}

describe('版6', () => {
    it('版6の対戦は、版7を入れる前と同じ結果になる（つよい CPU の手も同じ）', () => {
        expect(RULES_VERSION).toBe(8);
        for (const [name, hash] of Object.entries(BEFORE6)) {
            const [level, seed] = name.split('/');
            expect(`${name} ${digest(6, Number(seed), level)}`).toBe(`${name} ${hash}`);
        }
    });

    it('版7の「つよい」は、版6と違う手を指すことがある（安全な行き先を読む）', () => {
        expect(digest(7, 1, 'strong')).not.toBe(BEFORE6['strong/1']);
    });

    it('リーグ戦の相手は、版7でも版6と同じ手を指す（難しさを変えない）', () => {
        const play = (rules) => {
            const game = new Game([{ name: 'A' }, { name: 'B', isCPU: true }], { seed: 1, rules, level: 'strong', league: 1 });
            const foe = [];
            for (let n = 0; n < 1000 && !game.isOver(); n++) {
                const seat = game.actors()[0];
                const command = seat === 0 && game.phase !== 'setup' ? { type: 'auto', unit: game.sides[0].units.findIndex(u => !u.fainted && !u.acted) } : chooseCommand(game, seat, 'strong');
                if (command.unit < 0) command.type = 'end';
                if (!game.applyCommand(seat, command)) throw new Error(game.lastError);
                if (seat === 1) foe.push(command);
            }
            return foe;
        };
        expect(play(7)).toEqual(play(6));
    });
});
