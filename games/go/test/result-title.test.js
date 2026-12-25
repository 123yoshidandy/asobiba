import { describe, it, expect } from 'vitest';
import '../../../packages/test-kit/solo-restart.js';
import UI from '../public/js/ui.js';

// 結果の窓の題を、id ごとに同じ要素を返す偽の画面で読む
function title(you, winner) {
    const elements = {};
    const original = document.querySelector;
    document.querySelector = (selector) => (elements[selector] ??= { showModal() {} });
    try {
        UI.prototype.showResult.call({
            view: { over: true, pair: {}, you, players: [{ name: 'A・C' }, { name: 'B・D' }], result: { winner, reason: 'resign' } },
            controller: { isOnline: true },
            nameOf(seat) { return this.view.players[seat].name; }
        });
    } finally {
        document.querySelector = original;
    }
    return elements['#result-title'].textContent;
}

describe('ペア碁の結果の題', () => {
    it('対局者には自分の組から見た勝ち負け、観戦の人には勝った組の名前を出す', () => {
        expect(title(0, 0)).toBe('あなたの組の勝ち');
        expect(title(1, 0)).toBe('相手の組の勝ち');
        expect(title(null, 0)).toBe('A・Cの勝ち');
    });
});
