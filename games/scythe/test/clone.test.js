import { describe, it, expect } from 'vitest';
import { makeGame, snapshot } from './helpers.js';
import { MAP, isRiver } from '../public/js/data.js';
import { controllerOf, controlledHexes } from '../public/js/rules.js';

const game = () => makeGame([['nordic', 'industrial'], ['saxony', 'engineering']], 5);

describe('CPU が手を試すための写しと、盤の判定', () => {
    it('写しは同じ中身で、書き換えても元は変わらない', () => {
        const original = game();
        const before = snapshot(original);
        const copy = original.clone();
        for (const key of Object.keys(original)) {
            if (!['commands', 'logs', 'events'].includes(key)) expect(copy[key]).toEqual(original[key]);
        }
        copy.units[0].hex = 0;
        copy.res[0].oil += 1;
        copy.players[0].upgrades.bottom[0] += 1;
        copy.players[0].cards.push(5);
        expect(snapshot(original)).toBe(before);
    });

    it('支配する領地は、領地ごとに調べた結果と同じ（2人いる領地は、だれのものでもない）', () => {
        const g = game();
        const [a, b] = [g.units.find(u => u.seat === 0), g.units.find(u => u.seat === 1)];
        b.hex = a.hex;
        g.structures.push({ seat: 0, type: 'mill', hex: a.hex }, { seat: 1, type: 'mine', hex: MAP.factory });
        for (const seat of [0, 1]) {
            expect(controlledHexes(g, seat)).toEqual(MAP.hexes.slice(0, MAP.boardCount).map(h => h.id).filter(h => controllerOf(g, h) === seat));
        }
        expect(controllerOf(g, a.hex)).toBe(null);
        expect(controlledHexes(g, 1)).toContain(MAP.factory);
    });

    it('川の向こうかどうかは、川の一覧と同じ', () => {
        for (const a of MAP.hexes) {
            for (const b of MAP.hexes) expect(isRiver(a.id, b.id)).toBe(MAP.rivers.has(`${Math.min(a.id, b.id)}-${Math.max(a.id, b.id)}`));
        }
    });
});
