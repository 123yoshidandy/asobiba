import { describe, it, expect } from 'vitest';
import { BINDS, BIND_WINS_KEY, brokenBind, keptBind, loadBindWins, saveBindWin } from '../public/js/bind.js';
import { listHtml, foeHtml } from '../public/js/gym-view.js';
import { defaultTeam } from '../public/js/team.js';
import { GYMS } from '../public/js/gym.js';

const sent = (team) => [{ seat: 0, command: { type: 'team', team } }];

describe('しばり勝ち', () => {
    it('13人すべてに、1行のしばりがある', () => {
        expect(Object.keys(BINDS).sort()).toEqual(GYMS.map(g => g.id).sort());
        for (const bind of Object.values(BINDS)) expect(bind.text.length <= 24).toBe(true);
    });

    it('守れていないポケモンと理由が分かる。判定は対戦の最初に送った編成', () => {
        const team = defaultTeam(); // リザードン・カメックス・フシギバナ・ピカチュウ・カビゴン・ゲンガー
        expect(brokenBind('g1', team).map(b => [b.id, b.why])).toEqual([['charizard', ['ほのおタイプ']]]);
        expect(brokenBind('g2', team).length).toBe(6);
        expect(brokenBind('g2', team.map(t => ({ ...t, item: null })))).toEqual([]);
        expect(brokenBind('champion', team).map(b => b.id)).toEqual(['gengar']);
        expect(keptBind('g1', sent(team))).toBe(false);
        expect(keptBind('g1', sent(team.slice(1)))).toBe(true);
        expect(keptBind('g1', [])).toBe(false);
    });

    it('印は新しいキーに残し、壊れた値は捨てる。一覧と紹介に出る', () => {
        const store = new Map();
        globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
        try {
            for (const text of ['{', '3', '{"done":"g1"}']) {
                store.set(BIND_WINS_KEY, text);
                expect(loadBindWins()).toEqual([]);
            }
            saveBindWin('g2');
            saveBindWin('g2');
            expect(loadBindWins()).toEqual(['g2']);
        } finally {
            delete globalThis.localStorage;
        }
        expect(listHtml({ g1: 1 }, [], ['g1']).includes('■ しばり勝ち')).toBe(true);
        const html = foeHtml('g1', {}, [], ['g1'], defaultTeam());
        expect(html.includes(BINDS.g1.text) && html.includes('守れていない：リザードン') && html.includes('取得ずみ')).toBe(true);
        expect(foeHtml('g2', {}, [], [], defaultTeam()).includes('守れていない：全員')).toBe(true);
    });
});
