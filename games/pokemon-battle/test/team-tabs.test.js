// 2つのタブで開いて、それぞれが編成を直したとき
import { describe, it, expect, beforeEach } from 'vitest';
import { createTeamStore, loadTeam, defaultTeam } from '../public/js/team.js';
import { swapOrder } from '../public/js/team-board.js';

let data;
let broken;
beforeEach(() => {
    data = new Map();
    broken = false;
    globalThis.localStorage = {
        getItem: (key) => data.get(key) ?? null,
        setItem: (key, value) => {
            if (broken) throw new Error('full');
            data.set(key, String(value));
        },
        removeItem: (key) => data.delete(key)
    };
});

// 2つのタブが、同じ編成を読んだ所から
const open = () => {
    const a = createTeamStore();
    const b = createTeamStore();
    return { a, b, seenA: a.read(), seenB: b.read() };
};
const edit = (team, i, patch) => team.map((t, n) => (n === i ? { ...t, ...patch } : t));
const rules = [{ cond: 'always', act: 'wait' }];
const find = (team, id) => team.find(t => t.id === id);

describe('別のタブの編成を消さない', () => {
    it('片方で組んだ作戦は、もう片方の並べ替えで戻らない', () => {
        const { a, b, seenA, seenB } = open();
        a.change(seenA, edit(seenA, 0, { rules }));
        b.change(seenB, swapOrder(seenB, 0, 3));
        const team = loadTeam();
        expect(team[3].id).toBe(seenA[0].id);
        expect(team[3].rules).toEqual(rules);
    });

    it('ちがう項目は両方残り、同じ項目はあとの側が残る', () => {
        const { a, b, seenA, seenB } = open();
        const id = seenA[1].id;
        a.change(seenA, edit(seenA, 1, { rules }));
        b.change(seenB, edit(seenB, 1, { item: null }));
        expect(find(loadTeam(), id)).toMatchObject({ rules, item: null });
        a.change(a.read(), edit(a.read(), 1, { rules: [] }));
        b.change(seenB, edit(seenB, 1, { rules: [{ cond: 'lowHp', act: 'heal' }] }));
        expect(find(loadTeam(), id).rules).toEqual([{ cond: 'lowHp', act: 'heal' }]);
    });

    it('相手が入れ替えたポケモンは残り、戻らない', () => {
        const { a, b, seenA, seenB } = open();
        const out = seenA[2].id;
        a.change(seenA, edit(seenA, 2, { id: 'milotic', moves: ['surf', 'icebeam', 'hydropump', 'dragonpulse'], item: null }));
        b.change(seenB, edit(seenB, 2, { rules }));
        b.change(seenB, edit(seenB, 0, { rules }));
        const team = loadTeam();
        expect(find(team, out)).toBeUndefined();
        expect(find(team, 'milotic')).toBeTruthy();
        expect(find(team, seenA[0].id).rules).toEqual(rules);
    });

    it('同じ持ち物が重なったら、あとで持たせた方に残す', () => {
        const { a, b, seenA, seenB } = open();
        const bare = (team) => team.map(t => ({ ...t, item: null }));
        a.replace(bare(seenA));
        a.change(bare(seenA), edit(bare(seenA), 0, { item: 'lum' }));
        b.change(bare(seenB), edit(bare(seenB), 1, { item: 'lum' }));
        expect(loadTeam().map(t => t.item)).toEqual([null, 'lum', null, null, null, null]);
    });

    it('書けないときは知らせ、そのタブの変更は持ち続ける', () => {
        const store = createTeamStore();
        const seen = defaultTeam();
        broken = true;
        const first = store.change(seen, edit(seen, 0, { rules }));
        expect(first.ok).toBe(false);
        const second = store.change(first.team, edit(first.team, 1, { rules }));
        expect(second.team[0].rules).toEqual(rules);
        broken = false;
        expect(store.change(second.team, second.team).ok).toBe(true);
        expect(loadTeam().slice(0, 2).map(t => t.rules)).toEqual([rules, rules]);
    });
});
