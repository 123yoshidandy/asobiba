import { describe, it, expect } from 'vitest';
import Match from '../public/js/match.js';
import { renderTable } from '../public/js/board.js';
import { DATA } from './fixtures.js';

describe('観戦の盤の読み上げ', () => {
    it('席のない人には、どちらの列も持ち主の名前で呼ぶ', () => {
        const match = new Match([{ name: 'あお' }, { name: 'べに' }], { seed: 1, deckIds: ['test-a', 'test-b'], first: 0 }, DATA);
        const html = renderTable({ view: match.view(null), cards: DATA.cards, sel: {}, can: false, hint: null, who: (seat) => `席${seat}` });
        expect(html).toContain('aria-label="あおのエナジーライン"');
        expect(html).toContain('aria-label="べにのフロントライン"');
        expect(html).not.toContain('aria-label="相手の');
    });
});
