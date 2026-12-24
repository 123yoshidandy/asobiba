// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect } from 'vitest';
import UI from '../public/js/ui.js';
import { emptyBets, betProblem } from '../public/js/game.js';

const make = (chips, bets, spot) => {
    const toasts = [];
    const ui = Object.assign(Object.create(UI.prototype), {
        draft: { ...emptyBets(), ...bets }, spot, queue: [], timer: null, stepping: false,
        view: { you: 0, phase: 'bet', round: 2, legal: { bet: true }, players: [{ chips }] },
        display: { phase: 'bet', round: 2 },
        renderHand() {}, renderActions() {}, toast: text => toasts.push(text)
    });
    return { ui, toasts };
};

describe('賭けの入力', () => {
    it('反対側にチップを足すと置き換わり、タイの賭けは残る', () => {
        const { ui, toasts } = make(100, { banker: 90, tie: 10 }, 'player');
        ui.addBet(50);
        expect(ui.draft).toMatchObject({ banker: 0, player: 50, tie: 10 });
        expect(toasts).toHaveLength(1);
        expect(betProblem(ui.draft, 100)).toBeNull();
    });

    it('持ち点が10未満なら、全部を選んだ賭け先に賭ける', () => {
        const { ui } = make(7, { banker: 7 }, 'player');
        ui.addAll();
        expect(ui.draft).toMatchObject({ player: 7, banker: 0 });
        expect(betProblem(ui.draft, 7)).toBeNull();
    });

    it('ほかの席の賭けを再生している間は操作でき、配札などが控えていれば止める', () => {
        const { ui } = make(100, {}, 'player');
        ui.timer = 1;
        ui.queue = [{ type: 'bet', seat: 1 }];
        expect(ui.canAct()).toBe(true);
        ui.queue.push({ type: 'deal' });
        expect(ui.canAct()).toBe(false);
        ui.queue = [];
        ui.display = { phase: 'result', round: 1 };
        expect(ui.canAct()).toBe(false);
    });
});
