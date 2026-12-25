// 読み上げ：まとめて読むこと、同じ文を繰り返さないこと、窓が開いている間は待つこと
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let part;
let box;
let dialog;
let spoken;     // 欄に入った文（空にした分は数えない）

beforeEach(async () => {
    vi.resetModules();
    vi.useFakeTimers();
    spoken = [];
    dialog = null;
    box = { set textContent(text) { if (text) spoken.push(text); } };
    vi.stubGlobal('document', { getElementById: () => box, querySelector: () => dialog });
    part = await import('../src/announce.js');
});
afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

const wait = () => vi.advanceTimersByTime(150);

describe('読み上げの部品', () => {
    it('150ミリ秒の間の知らせは、末尾の句点と重なりを除いて、まとめて読む', () => {
        part.say('あなたの番。');
        part.say('あなたの番');
        part.say('  ');
        part.say(null);
        part.say('3点');
        vi.advanceTimersByTime(149);
        expect(spoken).toEqual([]);
        vi.advanceTimersByTime(1);
        expect(spoken).toEqual(['あなたの番。3点']);
    });

    it('ためこんだときは、新しい6つだけ読む', () => {
        [1, 2, 3, 4, 5, 6, 7, 8].forEach((n) => part.say(`${n}`));
        wait();
        expect(spoken).toEqual(['3。4。5。6。7。8']);
    });

    it('状態の文は、stamp が変わったときと、空の文を挟んだときだけ読む', () => {
        const follow = (text, stamp) => { part.follow('turn', text, stamp); wait(); };
        follow('あなたの番', 1);
        follow('あなたの番', 1);
        follow('あなたの番', 2);
        follow('');
        follow('あなたの番', 2);
        follow('相手の番');
        follow('相手の番');
        expect(spoken).toEqual(['あなたの番', 'あなたの番', 'あなたの番', '相手の番']);
    });

    it('記録は、最初の1回は読まず、増えた行だけ読む（古い行が落ちても）', () => {
        part.followLog(['a', 'b']);
        wait();
        part.followLog(['a', 'b', 'c']);
        wait();
        part.followLog(['b', 'c', 'd']);
        wait();
        expect(spoken).toEqual(['c', 'd']);
    });

    it('出来事は、最初の1回は読まず、seq の新しいものだけ文にして読む', () => {
        const text = (e) => e.text;
        part.followEvents([{ seq: 1, text: 'a' }], text);
        wait();
        part.followEvents([{ seq: 1, text: 'a' }, { seq: 2, text: '' }, { seq: 3, text: 'c' }], text);
        wait();
        expect(spoken).toEqual(['c']);
    });

    it('窓が開いている間は読まず、閉じてから読む', () => {
        const closers = [];
        dialog = { addEventListener: (type, fn) => closers.push(fn) };
        part.say('a');
        wait();
        part.say('b');
        wait();
        expect(spoken).toEqual([]);
        expect(closers).toHaveLength(1);
        dialog = null;
        closers[0]();
        wait();
        expect(spoken).toEqual(['a。b']);
    });

    it('新しい対戦では、ためた知らせと覚えた状態を捨てる', () => {
        part.follow('turn', 'あなたの番');
        wait();
        part.say('消える');
        part.resetAnnounce();
        part.follow('turn', 'あなたの番');
        wait();
        expect(spoken).toEqual(['あなたの番', 'あなたの番']);
    });
});
