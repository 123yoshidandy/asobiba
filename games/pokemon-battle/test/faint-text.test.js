import { describe, it, expect } from 'vitest';
import { makeBattle } from './helpers.js';
import { MOVES, EFFECTS } from '../public/js/data.js';

// 反動のない物理技（ゴースト以外は、ノーマルの相手に当たる）
const plain = (id) => MOVES[id].cat === 'p' && !EFFECTS[id]?.recoil && MOVES[id].type !== 'ghost';

// HP が 1 の攻め手が、隣の相手に物理技を当てたときの記録の行
function hit({ item = null, foeAbility = null, foeItem = null }) {
    const game = makeBattle({ seed: 5 });
    game.ver = Math.max(game.ver, 3);
    game.random = () => 0;
    const u = game.sides[0].units.find(f => f.moves.some(plain));
    const i = game.sides[0].units.indexOf(u);
    const t = game.sides[1].units[0];
    const m = u.moves.findIndex(plain);
    Object.assign(u, { x: 3, y: 3, hp: 1, ability: null, item, itemUsed: false });
    Object.assign(t, { x: 4, y: 3, hp: 999, maxHp: 999, ability: foeAbility, item: foeItem, itemUsed: false, guard: false, types: ['normal'] });
    game.events = [];
    game.attack2(0, i, m, 0, '');
    expect(u.fainted).toBe(true);
    return { text: game.logs.at(-1).text, name: u.name };
}

const count = (text) => text.split('たおれた').length - 1;

describe('当てた側が自分で倒れたときの記録', () => {
    it('いのちのたまで倒れたら、そう書く', () => {
        const { text, name } = hit({ item: 'lifeorb' });
        expect(text).toMatch(new RegExp(`いのちのたまで ${name} に \\d+（たおれた）`));
    });

    it('さめはだで倒れたら1回だけ書き、続くゴツゴツメットといのちのたまは出さない', () => {
        const { text, name } = hit({ item: 'lifeorb', foeAbility: 'roughskin', foeItem: 'helmet' });
        expect(text).toMatch(new RegExp(`さめはだで ${name} に \\d+（たおれた）`));
        expect(count(text)).toBe(1);
        expect(text).not.toContain('ゴツゴツメットで');
        expect(text).not.toContain('いのちのたまで');
    });
});
