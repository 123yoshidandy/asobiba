import { describe, it, expect } from 'vitest';
import { advise, candidates, canonical, applyChange, isBetter, seedBases, adviceLevel, isHeavy } from '../public/js/advice.js';
import { adviceHtml, changeText } from '../public/js/advice-view.js';
import { normalizeTeam } from '../public/js/game.js';
import { defaultTeam } from '../public/js/team.js';
import { RULES_VERSION } from '../public/js/data.js';

const finish = (steps) => {
    let next = steps.next();
    while (!next.done) next = steps.next();
    return next.value;
};
const small = { stages: [{ games: 2, keep: 4 }, { games: 6, keep: 1 }], confirm: 40 };

describe('ルールのヒント', () => {
    it('候補はどれも編成の検査を通り、1匹のルールだけが変わる', () => {
        const team = defaultTeam();
        const list = candidates(team);
        expect(list.length > 100).toBe(true);
        for (const change of list) {
            const next = applyChange(team, change);
            expect(!!normalizeTeam(next, RULES_VERSION)).toBe(true);
            expect(next.filter((t, i) => canonical(t.rules) !== canonical(team[i].rules)).length).toBe(1);
        }
    });

    it('入れても、元の編成は変わらない（元に戻せる）', () => {
        const team = defaultTeam();
        const before = JSON.stringify(team);
        applyChange(team, candidates(team)[0]);
        expect(JSON.stringify(team)).toBe(before);
    });

    it('同じ編成なら同じ結果。勧めは確かめで勝ちが増えたものだけ', () => {
        const setup = { team: defaultTeam(), level: 'normal', ...small };
        const first = finish(advise(setup));
        expect(finish(advise(setup))).toEqual(first);
        if (first.change) expect(first.after.wins > first.before.wins).toBe(true);
    });

    it('偶然の範囲は勧めない。シードは選ぶ用と確かめ用で分ける', () => {
        expect(isBetter(10, 8)).toBe(false);
        expect(isBetter(80, 30)).toBe(true);
        expect(isBetter(0, 0)).toBe(false);
        const { select, confirm } = seedBases(defaultTeam());
        expect(confirm - select > 100000).toBe(true);
        expect(select > 100000).toBe(true);
        expect(adviceLevel('strong')).toBe('normal');
        expect(adviceLevel('easy')).toBe('easy');
    });

    it('ジムの相手には、その相手に向けて探す。「つよい」のジムは候補を減らす', () => {
        const team = defaultTeam();
        expect([isHeavy('g1'), isHeavy('g4'), isHeavy(undefined)]).toEqual([false, true, false]);
        const narrow = candidates(team, true);
        expect(narrow.length < candidates(team).length).toBe(true);
        for (const c of narrow.filter(c => c.type === 'replace')) {
            const old = team[c.slot].rules[c.at];
            expect(c.rules[c.at].cond === old.cond || c.rules[c.at].act === old.act).toBe(true);
        }
        expect(seedBases(team, 'g4').select === seedBases(team).select).toBe(false);
        const got = finish(advise({ team, level: 'strong', gym: 'g1', ...small }));
        expect(got.level).toBe('normal');
        expect(adviceHtml({ level: 'normal', gym: 'g4', team }).includes('ジム')).toBe(true);
    });

    it('画面の言葉', () => {
        const team = defaultTeam();
        const change = candidates(team).find(c => c.type === 'replace');
        const result = { change, level: 'normal', before: { wins: 20, games: 40 }, after: { wins: 30, games: 40 } };
        const html = adviceHtml({ level: 'normal', team, result });
        expect(html.includes(changeText(change, team[change.slot].rules))).toBe(true);
        expect(html.includes('50% → 75%')).toBe(true);
        expect(adviceHtml({ level: 'normal', team, result: { change: null } }).includes('見つかりませんでした')).toBe(true);
        expect(adviceHtml({ level: 'strong' }).includes('ふつう')).toBe(true);
    });
});
