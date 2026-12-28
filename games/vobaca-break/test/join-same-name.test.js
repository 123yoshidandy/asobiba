import { describe, it, expect } from 'vitest';
import Game, { RULES_VERSION } from '../public/js/game.js';
import { applyMove, skillUsable } from '../public/js/match.js';
import { codeOf } from '../public/js/cards.js';
import { facing, makeGame, players, K, N } from './helpers.js';

const HAIBA = N(4);
const OTHER_HAIBA = codeOf('HV-P01-026');

describe('灰羽のブロックへの参加', () => {
    it('ほかの番号の灰羽がブロックにいると、使うかを聞かない', () => {
        const m = facing(3, { hand: [OTHER_HAIBA], court: { attack: [K(1), K(1), HAIBA] } });
        applyMove(m, { type: 'mode', mode: 'block' });
        applyMove(m, { type: 'enter', cards: [OTHER_HAIBA] });
        expect(m.wait).not.toBe('skill');
        expect(skillUsable(m, HAIBA)).toBe(false);
    });

    it('版を持たない記録は版1、新しい対局は今の版になる', () => {
        expect(makeGame(1).options.rules).toBe(RULES_VERSION);
        const { rules, ...old } = makeGame(1).options;
        expect(Game.replay(players(), old, []).match.rules).toBe(1);
    });
});
