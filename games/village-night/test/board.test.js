import { describe, it, expect } from 'vitest';
import { renderTable } from '../public/js/board.js';

// 席の欄の2行目を取り出す
const notes = (view, sel = {}) => [...renderTable({ view, can: false, sel, covered: false })
    .matchAll(/<span class="p-note">([^<]*)<\/span>/g)].map(m => m[1]);

const view = (phase, players) => ({
    you: 0, role: 'villager', phase, actors: [1], day: 2, targets: [], seen: [], guards: [], hotseat: false,
    events: players.map((_, seat) => ({ t: 'say', seat, kind: 'claim', role: 'seer', day: 1 })),
    players: players.map((p, id) => ({ id, name: `P${id}`, alive: !p.left, left: null, role: null, ...p }))
});
const table = [{ role: 'villager' }, { role: 'wolf' }, { left: { by: 'vote' }, role: 'wolf' }, {}, {}];

describe('席の欄の文', () => {
    it('自分の役は書かず、どれも9字までに収める', () => {
        const got = notes(view('talk', table));
        expect(got[0]).toBe('自称占い師');
        expect(got[1]).toBe('話す番・人狼');
        expect(got[2]).toBe('投票で去った・人狼');
        got.forEach(text => expect([...text].length).toBeLessThanOrEqual(9));
    });
});
