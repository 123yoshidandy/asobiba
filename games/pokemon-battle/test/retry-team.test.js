// 結果の画面から「この相手で試す」で直した編成と、「もう一度」
import { describe, it, expect, vi } from 'vitest';

vi.stubGlobal('document', { addEventListener() {}, querySelectorAll: () => [], getElementById: () => null });
vi.stubGlobal('window', { addEventListener() {} });
vi.stubGlobal('MutationObserver', class { observe() {} });
vi.mock('../public/js/music.js', () => ({ music: { play() {} } }));
const { default: UI } = await import('../public/js/ui.js');
const { defaultTeam } = await import('../public/js/team.js');
const { swapOrder } = await import('../public/js/team-board.js');

const played = (edit) => {
    const first = defaultTeam();
    let used = null;
    const ui = Object.create(UI.prototype);
    Object.assign(ui, {
        team: first,
        controller: { gym: 'g1', humanSeat: 0, game: { commands: [{ seat: 0, command: { type: 'team', team: first } }] } },
        showTrial() {},
        startGym() { used = this.team.map(t => t.id); }
    });
    ui.openTrial('result', 'g1');
    if (edit) ui.team = swapOrder(ui.team, 0, 1);
    ui.playAgain();
    return { used, first: first.map(t => t.id) };
};

describe('試したあとの「もう一度」', () => {
    it('並びを直したら、直した編成で始める', () => {
        const { used, first } = played(true);
        expect(used).toEqual([first[1], first[0], ...first.slice(2)]);
    });

    it('直していなければ、終わった対局の編成で始める', () => {
        const { used, first } = played(false);
        expect(used).toEqual(first);
    });
});
