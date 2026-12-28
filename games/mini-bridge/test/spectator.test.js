// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect, vi, afterEach } from 'vitest';
import UI from '../public/js/ui.js';
import { music } from '../public/js/music.js';

const open = (you, phase) => Object.assign(Object.create(UI.prototype), {
    controller: { getView: () => ({ you, phase, events: [{ seq: 2, type: 'handEnd' }] }) },
    lastSeq: 1, queue: [{ seq: 1 }], timer: null, paused: true,
    recordLocalResult: vi.fn(), pump: vi.fn(), fromView: view => view, render: vi.fn(), afterIdle: vi.fn()
});

afterEach(() => vi.unstubAllGlobals());

describe('観戦者の再生', () => {
    it('対局が終わったら、回の結果の窓を閉じて結果まで進む', () => {
        const dialog = { open: true, close: vi.fn() };
        vi.stubGlobal('document', { querySelector: () => dialog });
        const ui = open(null, 'end');
        ui.onUpdate();
        expect(dialog.close).toHaveBeenCalled();
        expect(ui.paused).toBe(false);
        expect(ui.queue).toEqual([]);
        expect(ui.afterIdle).toHaveBeenCalled();
    });

    it('席のある人は、回の結果の窓を閉じるまで止まる', () => {
        const ui = open(0, 'end');
        ui.onUpdate();
        expect(ui.paused).toBe(true);
        expect(ui.queue).toHaveLength(2);
        expect(ui.afterIdle).not.toHaveBeenCalled();
    });
});

describe('観戦者の回の結果', () => {
    const waiting = (you, events) => Object.assign(open(you, 'play'), { controller: { getView: () => ({ you, phase: 'play', events }) } });

    it('次の回の札が出始めたら、窓を閉じて進める', () => {
        const dialog = { open: true, close: vi.fn() };
        vi.stubGlobal('document', { querySelector: () => dialog });
        const ui = waiting(null, [{ seq: 2, type: 'deal' }, { seq: 3, type: 'play' }]);
        ui.onUpdate();
        expect(dialog.close).toHaveBeenCalled();
        expect(ui.paused).toBe(false);
        expect(ui.pump).toHaveBeenCalled();
    });

    it('次の回がまだ進んでいなければ、窓は開いたまま', () => {
        const ui = waiting(null, [{ seq: 2, type: 'deal' }]);
        ui.onUpdate();
        expect(ui.paused).toBe(true);
    });
});

describe('観戦者の点の一覧と音', () => {
    const at = (you) => Object.assign(Object.create(UI.prototype), { view: { you }, teamName: (team) => `組${team + 1}`, teamLabel: (team) => `組${team + 1}`, nameOf: () => 'a' });
    const hand = { declarer: 0, made: true, gained: [3, 0], tricks: 8, contract: { trump: 'S', level: 'game', need: 8 } };

    it('席がなければ、自分側の印も、達成・失敗の色も付けない', () => {
        expect(at(null).resultRows([1, 2], [0, 1], null, null)).not.toContain('mine');
        expect(at(0).resultRows([1, 2], [0, 1], null, null)).toContain('mine');
        expect(at(null).handSummaryHtml(hand)).toContain('class="kind"');
        expect(at(0).handSummaryHtml(hand)).toContain('class="kind good"');
    });

    it('席がなければ、決着は知らせの音にする', () => {
        const play = vi.spyOn(music, 'play').mockImplementation(() => {});
        at(null).playSound({ type: 'end', winners: [0, 2] });
        at(null).playSound({ type: 'handEnd', gained: [3, 0] });
        expect(play.mock.calls).toEqual([['notify'], ['notify']]);
        play.mockRestore();
    });
});
