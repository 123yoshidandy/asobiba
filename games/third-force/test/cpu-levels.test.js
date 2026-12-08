import { describe, it, expect } from 'vitest';
import { runBattle } from '../public/js/battle.js';
import { BUILTIN, CPU_LEVELS, BUILTIN_LIST, normalizeLevel, isKnownLevel, cpuTactic } from '../public/js/cpu-tactics.js';

// 席を交互にして、a が b に勝った数・負けた数を数える（シードで決まるので、何度流しても同じ）
const record = (a, b, games = 10) => {
    let win = 0;
    let lose = 0;
    for (let i = 0; i < games; i++) {
        const side = i % 2;
        const battle = runBattle({ seed: 1000 + i, tactics: side === 0 ? [BUILTIN[a], BUILTIN[b]] : [BUILTIN[b], BUILTIN[a]] });
        if (battle.winner === side) win++;
        else if (battle.winner !== null) lose++;
    }
    return { win, lose };
};

describe('CPU の強さ（3段階）', () => {
    it('やさしい・ふつう・つよいの3つだけ。守りは組み込みの戦術の一覧にだけ残る', () => {
        expect(CPU_LEVELS.map((l) => l.label)).toEqual(['やさしい', 'ふつう', 'つよい']);
        expect(BUILTIN_LIST.map((l) => l.id)).toEqual(['random', 'sample', 'offense', 'defense']);
        expect(BUILTIN.defense).toBeTruthy();
    });

    it('旧い強さの id は、今の3段階に読み替える（守りはつよい）', () => {
        expect(['kazuki', 'defense', 'strong', 'hard', 'expert', 'offense'].map(normalizeLevel)).toEqual(Array(6).fill('offense'));
        expect(['easy', 'random'].map(normalizeLevel)).toEqual(['random', 'random']);
        expect(['normal', 'sample', null, undefined, 'xyz', 'toString'].map(normalizeLevel)).toEqual(Array(6).fill('sample'));
        expect(['defense', 'easy', 'random', 'kazuki'].every(isKnownLevel)).toBe(true);
        expect(['xyz', 'toString', undefined].some(isKnownLevel)).toBe(false);
        expect(cpuTactic('defense')).toEqual(BUILTIN.offense);
        expect(cpuTactic('easy')).toEqual(BUILTIN.random);
    });

    it('やさしい < ふつう < つよい：強いほうが勝ち越し、やさしいはふつう・つよいに1戦も勝てない', () => {
        const normalVsEasy = record('sample', 'random');
        const strongVsNormal = record('offense', 'sample');
        const strongVsEasy = record('offense', 'random');
        expect(normalVsEasy.win).toBeGreaterThanOrEqual(9);
        expect(strongVsNormal.win).toBeGreaterThanOrEqual(9);
        expect(strongVsEasy.win).toBeGreaterThanOrEqual(9);
        expect([normalVsEasy.lose, strongVsNormal.lose, strongVsEasy.lose]).toEqual([0, 0, 0]);
    });
});
