import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { muteFaded, withoutSelfMarks, withoutAddedFaints } from './helpers.js';
import { chooseCommand } from '../public/js/cpu-player.js';
import { tieKey, key } from '../public/js/rules.js';
import { strike } from '../public/js/traits.js';
import { createGameView } from '../public/js/game-view.js';
import { W, H } from '../public/js/data.js';
import { withOldSets } from './old-sets.js';

// 版4を入れる前に取った、版1〜3の対戦の指紋（手・記録・局面・結果）
const BEFORE = {
    '1/easy/1': 2675633742,
    '1/easy/2': 2703706655,
    '1/easy/3': 278295721,
    '1/normal/1': 1149456781,
    '1/normal/2': 3464762703,
    '1/normal/3': 3886229409,
    '1/normal/4': 218398203,
    '1/normal/5': 2222041485,
    '1/normal/6': 3613400217,
    '1/strong/1': 713118161,
    '1/strong/2': 2082857390,
    '2/easy/1': 1165321877,
    '2/easy/2': 3287315713,
    '2/easy/3': 957660318,
    '2/normal/1': 2204158282,
    '2/normal/2': 1470729504,
    '2/normal/3': 3146248710,
    '2/normal/4': 102239188,
    '2/normal/5': 2845746796,
    '2/normal/6': 4039827714,
    '2/strong/1': 1915457289,
    '2/strong/2': 3207430410,
    '3/easy/1': 1260167928,
    '3/easy/2': 729943189,
    '3/easy/3': 3710262283,
    '3/normal/1': 1177159592,
    '3/normal/2': 395733071,
    '3/normal/3': 3638483051,
    '3/normal/4': 2570377289,
    '3/normal/5': 982442252,
    '3/normal/6': 2768492153,
    '3/strong/1': 3385775433,
    '3/strong/2': 2514843498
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

const battle = (rules) => {
    const game = new Game([{ name: 'A' }, { name: 'B', isCPU: true }], { seed: 5, map: 0, first: 0, rules });
    for (const seat of [0, 1]) game.applyCommand(seat, chooseCommand(game, seat, 'normal'));
    return game;
};

describe('版4', () => {
    it('版1〜3の対戦は、前と同じ結果になる', () => {
        for (const [name, hash] of Object.entries(BEFORE)) {
            const [rules, level, seed] = name.split('/');
            expect(`${name} ${withOldSets(() => digest(Number(rules), Number(seed), level))}`).toBe(`${name} ${hash}`);
        }
    });

    it('版4から、同点のマスは、席1では盤を回して比べる', () => {
        const cell = { x: 2, y: 3 };
        const turned = { x: W - 1 - cell.x, y: H - 1 - cell.y };
        expect(tieKey({ ver: 4 }, 1, turned)).toBe(tieKey({ ver: 4 }, 0, cell));
        expect(tieKey({ ver: 3 }, 1, cell)).toBe(key(cell));
    });

    it('かたやぶりは、版4では、いかくを受けない', () => {
        for (const [rules, weaker] of [[3, true], [4, false]]) {
            const game = battle(rules);
            const u = { ...game.sides[0].units[0], ability: 'moldbreaker', item: null, x: 3, y: 3 };
            const t = { ...game.sides[1].units[0], ability: 'intimidate', x: 3, y: 2 };
            // irontail は物理の技（いかくは物理の技にだけ効く）
            expect(strike(game, 0, u, t, 'irontail', 1).tags.includes('いかく')).toBe(weaker);
        }
    });

    it('技の追加効果で上がった能力は、版4ではそのフェイズの終わりに戻らない', () => {
        for (const [rules, atk] of [[3, 0], [4, 1]]) {
            const game = battle(rules);
            const [u, t] = [game.sides[0].units[0], game.sides[1].units[0]];
            Object.assign(u, { moves: ['meteormash', ...u.moves.slice(1)], x: 3, y: 5, item: null, ability: 'keeneye' });
            Object.assign(t, { x: 3, y: 4, hp: 9999, maxHp: 9999, ability: 'keeneye', item: null });
            game.random = () => 0;
            game.resolve(0, 0, { x: 3, y: 5 }, 0, 0);
            game.doEnd(0);
            expect(u.stages.atk).toBe(atk);
        }
    });

    it('相手の戦術ルールの番号は、相手と観戦者には見せない', () => {
        const game = battle(4);
        game.applyCommand(0, { type: 'auto', unit: 0 });
        const last = (seat) => createGameView(game, seat).logs.at(-1).text;
        const tag = /（(ルール\d+|おまかせ)）/;
        expect(tag.test(game.logs.at(-1).text)).toBe(true);
        expect(tag.test(last(0))).toBe(true);
        expect(tag.test(last(1))).toBe(false);
        expect(tag.test(last(null))).toBe(false);
    });
});
