import { describe, it, expect } from 'vitest';
import { boardHtml, boardNote, swapOrder } from '../public/js/team-board.js';
import { compareHtml } from '../public/js/trial-view.js';
import { teamSig } from '../public/js/trial.js';
import { startCell, SPECIES } from '../public/js/data.js';
import { defaultTeam } from '../public/js/team.js';

describe('編成の並べ替え', () => {
    it('盤の列は、開始のマスと同じ。選んでいる1匹が分かる', () => {
        const team = defaultTeam();
        const html = boardHtml(team, 2);
        team.forEach((_, i) => expect(html.includes(`data-pos="${i}" style="grid-column:${startCell(0, i).x + 1}"`)).toBe(true));
        expect(html.match(/aria-pressed="true"/g).length).toBe(1);
        expect(boardNote(team, 2).includes(SPECIES[team[2].id].name)).toBe(true);
    });

    it('入れ替えは2匹の場所だけを替え、もう一度で戻る。試した結果では別の編成として扱う', () => {
        const team = defaultTeam();
        const next = swapOrder(team, 0, 5);
        expect([next[0], next[5]]).toEqual([team[5], team[0]]);
        expect(next.slice(1, 5)).toEqual(team.slice(1, 5));
        expect(swapOrder(next, 0, 5)).toEqual(team);
        expect(teamSig(next, 'strong') === teamSig(team, 'strong')).toBe(false);
        const previous = { ids: team.map(t => t.id), sig: teamSig(team, 'tactics'), wins: 1, games: 2 };
        expect(compareHtml({ wins: 1, games: 2 }, previous, { team: next, control: 'tactics' }).includes('並びがちがう')).toBe(true);
    });
});
