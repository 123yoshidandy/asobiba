import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';

// 一時停止のモジュールは <script> で読む作りなので、ほかのモジュールの代わりを渡して読み込む
const code = readFileSync(new URL('../public/js/pause.js', import.meta.url), 'utf8');

function load({ challenge = false, attack = false } = {}) {
    const element = { classList: { add: () => {}, remove: () => {} }, addEventListener: () => {} };
    const document = { getElementById: () => element, addEventListener: () => {} };
    const handlers = {};
    const window = { addEventListener: (type, handler) => { handlers[type] = handler; } };
    const challengeState = { deadline: 60000 };
    const attackState = { active: attack, finished: false, startedAt: 1000, lastSplitAt: 2000 };
    const api = new Function('window', 'document', 'challengeState', 'attackState', 'isChallengeRunning', 'selectBlock', 'clearHoverPreview',
        `${code}\nreturn { timedNow, pauseTimed, resumeTimed };`)(window, document, challengeState, attackState, () => challenge, () => {}, () => {});
    return { ...api, handlers, challengeState, attackState };
}

afterEach(() => vi.useRealTimers());

describe('時間を競う遊び方の一時停止', () => {
    it('止めている間は時間が進まず、再開すると締め切りと開始時刻が後ろへずれる', () => {
        vi.useFakeTimers();
        vi.setSystemTime(10000);
        const t = load({ attack: true });
        t.pauseTimed();
        vi.setSystemTime(15000);
        expect(t.timedNow()).toBe(10000);
        t.resumeTimed();
        expect(t.timedNow()).toBe(15000);
        expect(t.challengeState.deadline).toBe(65000);
        expect(t.attackState.startedAt).toBe(6000);
        expect(t.attackState.lastSplitAt).toBe(7000);
    });

    it('窓が見えたまま操作がほかに移っても（blur）止まる', () => {
        vi.useFakeTimers();
        vi.setSystemTime(10000);
        const t = load({ attack: true });
        t.handlers.blur();
        vi.setSystemTime(15000);
        expect(t.timedNow()).toBe(10000);
    });

    it('時計が動いていないときは止めない', () => {
        vi.useFakeTimers();
        vi.setSystemTime(10000);
        const t = load();
        t.pauseTimed();
        vi.setSystemTime(15000);
        expect(t.timedNow()).toBe(15000);
    });
});
