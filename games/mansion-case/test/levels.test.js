import { describe, it, expect } from 'vitest';
import { levelChoices, info } from '../public/js/board.js';
import { normalizeLevel } from '../public/js/cpu-player.js';

describe('CPU の強さの選び方', () => {
    it('値は強さの id のまま、表示は日本語', () => {
        const choices = levelChoices();
        expect(choices.map(c => c.label)).toEqual(['やさしい', 'ふつう', 'つよい']);
        for (const { value } of choices) expect(normalizeLevel(value)).toBe(value);
    });

    it('帯は2行で出す', () => {
        expect(info({ phase: 'turn', turnNo: 45, turn: 0, you: 0, hotseat: false, players: [{ name: 'a' }] })).toBe('45手目\nあなたの番');
    });
});
