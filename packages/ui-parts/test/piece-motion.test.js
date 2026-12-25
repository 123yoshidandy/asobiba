// 駒の動き：減った場所から増えた場所へ飛ばす。data-mr の向きも見る
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Motion from '../../motion/src/motion.js';
import { animate, measure } from '../src/piece-motion.js';

vi.mock('../../motion/src/motion.js', () => ({ enabled: () => true, rectOf: (el) => el.name, popIn: vi.fn(), pulse: vi.fn(), fly: vi.fn() }));
vi.stubGlobal('SVGElement', class {});

const rootOf = (...parts) => ({ querySelectorAll: () => parts.map((dataset) => ({ name: dataset.mk, dataset, outerHTML: '' })) });
const piece = (mk, mv, extra = {}) => ({ mk, mv: String(mv), mg: 'red', ...extra });

beforeEach(() => vi.clearAllMocks());

describe('駒の動き', () => {
    it('減った場所から飛ばす', () => {
        animate(measure(rootOf(piece('a', 1))), rootOf(piece('b', 1)));
        expect(Motion.fly).toHaveBeenCalledTimes(1);
        expect(Motion.fly.mock.calls[0][0]).toBe('a');
    });

    it('行き先だけの部品からは飛ばさず、はねて出す', () => {
        animate(measure(rootOf(piece('a', 1, { mr: 'sink' }))), rootOf(piece('b', 1)));
        expect(Motion.fly).not.toHaveBeenCalled();
        expect(Motion.popIn).toHaveBeenCalledTimes(1);
    });
});
