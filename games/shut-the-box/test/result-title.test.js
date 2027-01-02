// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect, vi } from 'vitest';
import UI from '../public/js/ui.js';

// 結果の見出しは素の文字で出すので、名前の & などを変換しない
describe('結果の見出し', () => {
    it('勝った人の名前を、そのまま出す', () => {
        const nodes = {};
        vi.stubGlobal('document', { querySelector: (s) => (nodes[s] ??= { showModal() {} }) });
        const view = {
            phase: 'end', you: 0, winners: [1],
            players: [{ id: 0, name: 'あ' }, { id: 1, name: 'A&B' }],
            results: [{ seat: 0, total: 9, scores: [9] }, { seat: 1, total: 0, scores: [0] }]
        };
        UI.prototype.showResult.call({ view, recordLocalResult() {} });
        expect(nodes['#result-title'].textContent).toBe('A&Bの勝ち');
        vi.unstubAllGlobals();
    });
});
