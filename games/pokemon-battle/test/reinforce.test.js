import { describe, it, expect } from 'vitest';
import { rankSpecies, swapMember, candidateSwaps, findSwap, SPECIES_POOL } from '../public/js/reinforce.js';
import { swapinHtml } from '../public/js/trial-view.js';
import { gymById } from '../public/js/gym.js';
import { brokenBind } from '../public/js/bind.js';
import { normalizeTeam } from '../public/js/game.js';
import { SPECIES_IDS, RULES_VERSION } from '../public/js/data.js';
import { defaultTeam } from '../public/js/team.js';

describe('1匹の入れ替えを探す', () => {
    it('相性で絞り、入れた編成は正しい形。持ち物は重ならず、戦術ルールは引き継ぐ', () => {
        const team = defaultTeam();
        expect(rankSpecies(gymById('e2').team).slice().sort()).toEqual([...SPECIES_IDS].sort());
        const list = candidateSwaps(team, 'e2');
        expect(list.length <= SPECIES_POOL * 6).toBe(true);
        for (const { slot, team: next } of list) {
            expect(normalizeTeam(next, RULES_VERSION)).toBeTruthy();
            expect(next.filter((t, i) => t.id !== team[i].id).length).toBe(1);
            expect(next[slot].rules).toEqual(team[slot].rules);
        }
        expect(swapMember(team, 0, 'mamoswine')[0].id).toBe('mamoswine');
        expect(team).toEqual(defaultTeam());
    });

    it('しばりを守っている編成には、守れる入れ替えだけを出す', () => {
        // ジム1は、ほのおタイプを入れない
        const base = swapMember(defaultTeam(), 0, 'lapras');
        expect(brokenBind('g1', base).length).toBe(0);
        expect(candidateSwaps(base, 'g1', 36).every(c => !brokenBind('g1', c.team).length)).toBe(true);
    });

    it('探し始めると、進み具合を返す', () => {
        const { value } = findSwap({ team: defaultTeam(), control: 'tactics', gym: 'e2' }).next();
        expect(value.done).toBe(1);
        expect(value.total > 500 && value.total < 1500).toBe(true);
    });

    it('替わるものを全部出し、勧めるときだけ「入れる」を出す', () => {
        const team = defaultTeam();
        const result = { swap: { slot: 0, team: swapMember(team, 0, 'mamoswine') }, better: true, before: 30, after: 90, games: 150, bound: true };
        const html = swapinHtml({ team, result });
        for (const word of ['1番目のリザードン', 'マンムー', '技：', '持ち物：', '引き継ぐ', '20%', '60%', 'しばり', 'data-swapin="apply"']) expect(html.includes(word)).toBe(true);
        expect(swapinHtml({ team, result, applied: true }).includes('data-swapin="undo"')).toBe(true);
        expect(html.includes('控えに空きがない')).toBe(true);
        expect(swapinHtml({ team, result, spot: { at: 1, had: false } }).includes('控え2に残します')).toBe(true);
        expect(swapinHtml({ team, result, applied: true, spot: { at: 1, had: false } }).includes('控え2に残しました')).toBe(true);
        expect(swapinHtml({ team, result: { ...result, better: false } }).includes('data-swapin="apply"')).toBe(false);
    });
});
