import { describe, it, expect } from 'vitest';
import { createLazyTurningView } from '../public/js/turning-lazy.js';

describe('分かれ目の欄の後読み', () => {
    it('見返すまで読まず、読めたら描き直して、以後の呼び出しを渡す', async () => {
        const calls = [];
        let loads = 0;
        const panel = { reset: () => calls.push('reset'), update: () => calls.push('update'), markAt: (ply) => ply };
        const view = createLazyTurningView({ render: () => calls.push('render') }, {}, async () => {
            loads++;
            return { createTurningView: () => panel };
        });
        view.update({ over: false }, null);
        view.update({ over: true }, { reviewing: false });
        view.reset();
        expect([loads, view.markAt(3)]).toEqual([0, null]);
        view.update({ over: true }, { reviewing: true });
        view.update({ over: true }, { reviewing: true });
        await new Promise((resolve) => setTimeout(resolve));
        view.update({ over: true }, { reviewing: true });
        expect([loads, calls, view.markAt(3)]).toEqual([1, ['render', 'update'], 3]);
    });
});
