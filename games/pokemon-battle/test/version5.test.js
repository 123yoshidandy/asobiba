import { describe, it, expect } from 'vitest';
import Game, { normalizeTeam, downgradeTeam } from '../public/js/game.js';
import { muteFaded, withoutSelfMarks, withoutAddedFaints } from './helpers.js';
import { chooseCommand } from '../public/js/cpu-player.js';
import { planTactics } from '../public/js/rules.js';
import { loadTeam, saveTeam, defaultTeam } from '../public/js/team.js';
import { canonical } from '../public/js/advice.js';
import { RULES_VERSION, START_RULES, DEFAULT_RULES2 } from '../public/js/data.js';
import { withOldSets } from './old-sets.js';

// 版5を入れる前に取った、版4の対戦の指紋（手・記録・局面・結果）
const BEFORE4 = {
    'easy/1': 3115304681,
    'easy/2': 2130175641,
    'easy/3': 2178174506,
    'easy/4': 3830037383,
    'normal/1': 1360453135,
    'normal/2': 1999823067,
    'normal/3': 1735824633,
    'normal/4': 724844297,
    'normal/5': 4074752112,
    'normal/6': 2224402344,
    'normal/7': 3376313062,
    'normal/8': 859280155,
    'strong/1': 396914057,
    'strong/2': 82600730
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

const R = (...list) => list.map(([cond, act]) => ({ cond, act }));
// リザードン（席0）の目の前に、相手を2体だけ置く
function scene() {
    const game = new Game([{ name: 'A' }, { name: 'B' }], { seed: 3, map: 0, first: 0, rules: 5 });
    for (const seat of [0, 1]) game.applyCommand(seat, { type: 'team', team: defaultTeam() });
    game.sides[1].units.forEach((u, i) => { if (i > 1) u.fainted = true; });
    Object.assign(game.sides[0].units[0], { x: 3, y: 5 });
    return game;
}
const put = (game, i, id, x, y, hp) => {
    const u = game.sides[1].units[i];
    Object.assign(u, { types: id, x, y, ...(hp ? { hp } : {}), ability: 'keeneye', item: null });
};

describe('版5', () => {
    it('版4の対戦は、前と同じ結果になる。CPU は版5でも版4と同じ手を指す', () => {
        expect(RULES_VERSION).toBe(8);
        for (const [name, hash] of Object.entries(BEFORE4)) {
            const [level, seed] = name.split('/');
            expect(`${name} ${withOldSets(() => digest(4, Number(seed), level))}`).toBe(`${name} ${hash}`);
            expect(`${name} ${withOldSets(() => digest(5, Number(seed), level))}`).toBe(`${name} ${hash}`);
        }
    });

    it('弱点をつける敵・たおせる敵がいれば狙い、いなければ次の行へ', () => {
        const game = scene();
        put(game, 0, ['water'], 3, 4);
        put(game, 1, ['grass'], 2, 5);
        const weak = planTactics(game, 0, 0, R(['always', 'weakness'], ['always', 'wait']));
        expect([weak.target, weak.rule]).toEqual([1, 0]);
        put(game, 1, ['water'], 2, 5);
        expect(planTactics(game, 0, 0, R(['always', 'weakness'], ['always', 'wait'])).rule).toBe(1);
        expect(planTactics(game, 0, 0, R(['always', 'ko'], ['always', 'wait'])).rule).toBe(1);
        game.sides[1].units[1].hp = 1;
        const ko = planTactics(game, 0, 0, R(['always', 'ko'], ['always', 'wait']));
        expect([ko.target, ko.rule]).toEqual([1, 0]);
        expect(planTactics(game, 0, 0, R(['always', 'weakness'])).rule).toBe(null);
    });

    it('新しい行動は、版4では断る。前の版へは古い行動に直して渡す', () => {
        const team = defaultTeam();
        expect(team[0].rules).toEqual(START_RULES);
        expect(!!normalizeTeam(team, 5)).toBe(true);
        expect(normalizeTeam(team, 4)).toBe(null);
        const old = downgradeTeam(team, 4);
        expect(!!normalizeTeam(old, 4)).toBe(true);
        expect(old[0].rules).toEqual(R(['lowHp', 'heal'], ['inRange', 'weakest']));
        expect(old[0].item).toBe(team[0].item);
        expect(!!normalizeTeam(downgradeTeam(team, 2), 2)).toBe(true);
        expect(downgradeTeam(team, 5)).toEqual(team);
    });

    it('ヒントは、飛ばされる行動の「常時」より下の行も区別する', () => {
        expect(canonical(R(['always', 'ko'], ['inRange', 'weakest'])) === canonical(R(['always', 'ko']))).toBe(false);
        expect(canonical(R(['always', 'wait'], ['inRange', 'weakest']))).toBe(canonical(R(['always', 'wait'])));
        expect(canonical(DEFAULT_RULES2)).toBe(canonical(DEFAULT_RULES2.slice(0, 2)));
    });

    it('編成は新旧の2つのキーで残し、前の版で保存し直したら、そちらを読む', () => {
        const store = new Map();
        globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
        try {
            expect(loadTeam()).toEqual(defaultTeam());
            saveTeam(defaultTeam());
            expect(!!normalizeTeam(JSON.parse(store.get('pokemon-battle.team')), 4)).toBe(true);
            expect(loadTeam()).toEqual(defaultTeam());
            const edited = downgradeTeam(defaultTeam(), 4).map(t => ({ ...t, rules: R(['always', 'wait']) }));
            store.set('pokemon-battle.team', JSON.stringify(edited));
            expect(loadTeam()[0].rules).toEqual(R(['always', 'wait']));
            store.delete('pokemon-battle.team5');
            expect(loadTeam()[0].rules).toEqual(R(['always', 'wait']));
            store.set('pokemon-battle.team5', '{');
            expect(loadTeam()[0].rules).toEqual(R(['always', 'wait']));
        } finally {
            delete globalThis.localStorage;
        }
    });
});
