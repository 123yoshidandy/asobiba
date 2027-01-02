import { describe, it, expect, vi } from 'vitest';
import '../../../packages/test-kit/solo-restart.js';
import LeagueScreen from '../public/js/league-ui.js';

vi.mock('../public/js/describe.js', async (original) => ({ ...await original(), judgeText: () => '残りHPの平均：あなた 50・A&<B> 40' }));

describe('リーグ戦の判定の文', () => {
    it('名前の記号を欠かさずに出す', () => {
        vi.stubGlobal('localStorage', { getItem: () => null, setItem() {}, removeItem() {} });
        let sheet;
        const ui = { view: { you: 0, round: 5, result: { winner: 0, reason: 'time' } }, reviewItem: () => [], openSheet: (s) => { sheet = s; } };
        LeagueScreen.prototype.openResult.call({ ui }, '勝ち', [], '');
        expect(sheet.html).toContain('A&amp;&lt;B&gt; 40');
        vi.unstubAllGlobals();
    });
});
