import { describe, it, expect } from 'vitest';
import Match from '../public/js/match.js';
import { CARDS, DECKS } from '../public/js/cards/index.js';
import { suggest } from '../public/js/cpu-player.js';
import { RULES_VERSION } from '../public/js/game.js';

const uids = (cards) => cards.map((card) => card.uid);

describe('記録に出る出来事', () => {
    it('退場・リムーブ・手札の上限・勝ちが、記録に残る', () => {
        const ids = DECKS.map((deck) => deck.id);
        const seen = { left: 0, removed: 0, discard: 0, win: 0 };
        for (let game = 0; game < 4; game++) {
            const match = new Match([{ name: 'A' }, { name: 'B' }], { seed: game * 7919 + 1, deckIds: [ids[game % ids.length], ids[(game + 1) % ids.length]], first: game % 2, rules: RULES_VERSION }, { cards: CARDS, decks: DECKS });
            for (let step = 0; step < 1500 && !match.isOver(); step++) {
                const before = match.state;
                const count = match.logs.length;
                expect(match.applyCommand(match.actor(), suggest(match, match.actor(), 'easy'))).toBe(true);
                const text = match.logs.slice(count).join('\n');
                for (const seat of [0, 1]) {
                    const after = match.state.players[seat];
                    const field = [...after.front, ...after.energy].flatMap((card) => [card.uid, ...uids(card.under)]);
                    for (const card of [...before.players[seat].front, ...before.players[seat].energy]) {
                        if (field.includes(card.uid) || uids(after.hand).includes(card.uid)) continue;
                        const name = CARDS[card.id].name;
                        const removed = uids(after.removed).includes(card.uid);
                        seen[removed ? 'removed' : 'left']++;
                        expect(text).toContain(name);
                        expect(text).toMatch(removed ? /リムーブ/ : /退場/);
                    }
                }
                if (before.pending?.kind === 'life') expect(text).toContain('相手のライフ');
                if (before.pending?.kind === 'discard') {
                    seen.discard++;
                    expect(text).toContain('手札の上限');
                }
                if (match.state.winner !== null) {
                    seen.win++;
                    expect(text).toContain(`${match.players[match.state.winner].name}の勝ち`);
                }
            }
        }
        expect(Object.values(seen).every((n) => n > 0)).toBe(true);
    });
});
