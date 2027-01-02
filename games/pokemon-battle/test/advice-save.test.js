import { describe, it, expect, vi } from 'vitest';
import '../../../packages/test-kit/solo-restart.js';
import UI from '../public/js/ui.js';
import { adviceHtml } from '../public/js/advice-view.js';
import { defaultTeam } from '../public/js/team.js';

vi.mock('../public/js/advice.js', async (original) => ({ ...await original(), applyChange: (team) => team }));

describe('ヒントのルールを入れたとき', () => {
    it('端末に書けなければ、保存しましたと出さない', () => {
        const team = defaultTeam();
        const advice = { level: 'normal', team, result: { level: 'normal', change: { slot: 0, type: 'remove', at: 0 }, before: { wins: 1, games: 2 }, after: { wins: 2, games: 2 } } };
        const ui = Object.assign(Object.create(UI.prototype), { advice, teamStore: { change: () => ({ team, ok: false }) }, toast() {}, clearResults() {}, renderTrial() {} });
        ui.applyAdvice(true);
        expect(adviceHtml(ui.advice)).not.toContain('保存しました');
    });
});
