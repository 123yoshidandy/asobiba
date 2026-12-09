import { describe, it, expect, vi, afterEach } from 'vitest';
import LocalGameController from '../public/js/game-controller.js';
import { makeLayout } from '../public/js/cpu-player.js';
import { createRandom } from '../public/js/random.js';

afterEach(() => vi.useRealTimers());

const setup = (seed) => ({
    players: [{ name: 'あなた' }, { name: 'CPU', isCPU: true, cpuLevel: 'normal' }],
    options: { seed }
});
const layout = () => ({ type: 'setup', layout: makeLayout(createRandom(7), 0, 'solid') });

describe('ローカル対戦のコントローラー', () => {
    it('CPU は配置を出し、人の配置がそろったら対戦を進め、人の番で止まる', () => {
        vi.useFakeTimers();
        const controller = new LocalGameController(setup(4));
        controller.scheduleCpu();
        vi.advanceTimersByTime(5000);
        expect(controller.game.layouts[1]).not.toBe(null);
        expect(controller.game.phase).toBe('setup');
        expect(controller.send(layout())).toBe(true);
        vi.advanceTimersByTime(60000);
        expect(controller.game.phase === 'end' || controller.game.actors().join() === '0').toBe(true);
        controller.stop();
    });

    it('人の操作は記録され、断られた操作は onError で知らせる', () => {
        const errors = [];
        const controller = new LocalGameController(setup(4), { onError: (m) => errors.push(m) });
        expect(controller.send({ type: 'move', from: 40, to: 33 })).toBe(false);
        expect(errors).toHaveLength(1);
        expect(controller.send(layout())).toBe(true);
        expect(controller.game.commands).toHaveLength(1);
        controller.stop();
    });

    it('保存した記録から、同じ状態で再開できる', () => {
        vi.useFakeTimers();
        const controller = new LocalGameController(setup(9));
        controller.scheduleCpu();
        controller.send(layout());
        vi.advanceTimersByTime(30000);
        controller.stop();
        const saved = JSON.parse(JSON.stringify(controller.game.persist()));
        const resumed = new LocalGameController(saved);
        expect(JSON.stringify(resumed.getView())).toBe(JSON.stringify(controller.getView()));
        resumed.stop();
    });
});
