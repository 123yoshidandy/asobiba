import { describe, it, expect } from 'vitest';
import { pickCandidate, CPU_STYLES } from '../public/js/cpu-player.js';

const tuning = CPU_STYLES.strong.tuning;
const attack = { type: 'attack', attackIndex: 0 };
const trainer = { type: 'playTrainer', uid: 'a' };
const end = { type: 'endTurn' };
const results = (values, attacked = false) => values.map(value => ({ value, attacked }));
const pick = (candidates, list) => pickCandidate(candidates, list, candidates.map((_, i) => i), tuning);

describe('つよい CPU が、いつもの手から替える基準', () => {
    it('どの混ぜ方でもよい手には替える', () => {
        expect(pick([attack, trainer], [results([0, 0, 0, 0], true), results([200, 220, 190, 210], true)])).toBe(1);
    });

    it('1回だけ大きくよい手には替えない', () => {
        expect(pick([attack, trainer], [results([0, 0, 0, 0], true), results([1000, 0, 0, 0], true)])).toBe(0);
    });

    it('攻撃できる番を、少しよいだけでは攻撃せずに終えない', () => {
        expect(pick([attack, end], [results([0, 0, 0, 0], true), results([500, 500, 500, 500])])).toBe(0);
        expect(pick([trainer, attack, end], [results([0, 0, 0, 0], true), results([0, 0, 0, 0], true), results([500, 500, 500, 500])])).toBe(0);
    });

    it('攻撃できないのに、エネルギーを払ってにげるだけの手には、少しよいだけでは替えない', () => {
        const retreat = { type: 'retreat', target: 'b' };
        expect(pick([end, retreat], [results([0, 0, 0, 0]), results([500, 500, 500, 500])])).toBe(0);
        expect(pick([end, retreat], [results([0, 0, 0, 0]), results([500, 500, 500, 500], true)])).toBe(1);
    });

    it('大きく得なときは、わざと番を終えられる', () => {
        expect(pick([attack, end], [results([0, 0, 0, 0], true), results([3000, 3000, 3000, 3000])])).toBe(1);
    });
});
