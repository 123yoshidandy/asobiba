// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import UI from '../public/js/ui.js';

describe('チェックできるときのフォールドは2回押し', () => {
    beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] }));
    afterEach(() => vi.useRealTimers());

    const open = (bet) => {
        const sent = [];
        const player = { bet: 0, chips: 90, folded: false, out: false };
        const view = { phase: 'bet', round: 1, turn: 0, you: 0, history: [], players: [player], currentBet: bet, minRaise: 5, ante: 5, pot: 10 };
        const ui = Object.assign(Object.create(UI.prototype), {
            view, display: view, queue: [], timer: null, foldArm: null, renderActions: () => {},
            controller: { send: command => sent.push(command) }
        });
        return { ui, sent };
    };

    it('1回目と続けざまの2回目は降りず、間を置いた2回目で降りる', () => {
        const { ui, sent } = open(0);
        ui.act('fold', { detail: 1 });
        ui.act('fold', { detail: 2 });
        expect(sent).toEqual([]);
        vi.advanceTimersByTime(500);
        ui.act('fold', { detail: 1 });
        expect(sent).toEqual([{ type: 'fold' }]);
    });

    it('4秒で戻る。払わないと残れないときは、1回で降りる', () => {
        const { ui, sent } = open(0);
        ui.act('fold', { detail: 1 });
        vi.advanceTimersByTime(4000);
        ui.act('fold', { detail: 1 });
        expect(sent).toEqual([]);
        const facing = open(10);
        facing.ui.act('fold', { detail: 1 });
        expect(facing.sent).toEqual([{ type: 'fold' }]);
    });
});

describe('結果の説明', () => {
    const view = (round, outs, cpus = [false, true, true]) => ({
        you: 0, round, maxRounds: 20, players: outs.map((out, i) => ({ out, isCPU: cpus[i] }))
    });

    it('決めた回の前に自分のチップがなくなったら、そう書く', () => {
        const ui = Object.create(UI.prototype);
        expect(ui.resultNote(view(7, [true, false, false]))).toContain('あなたのチップがなくなったので');
        expect(ui.resultNote(view(20, [true, false, false]))).toContain('20ラウンドを戦って');
        expect(ui.resultNote(view(7, [false, true, true]))).toContain('7ラウンドを戦って');
    });
});
