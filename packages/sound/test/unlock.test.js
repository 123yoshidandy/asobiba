import { describe, expect, it } from 'vitest';
import { loadEngine } from '../tools/lint-songs.mjs';
import { EFFECTS_FILE } from '../tools/effects.mjs';
import { fakeResumableContext } from './fake-audio.js';

const sandbox = {};
const Sound = loadEngine([EFFECTS_FILE], sandbox);

// タップなどのリスナーを覚え、あとから発火できる偽の document と、context を1つ作る偽の window
function withBrowser(run, contextOptions) {
    const listeners = [];
    const contexts = [];
    Object.assign(sandbox, {
        window: {
            AudioContext: function () {
                const context = fakeResumableContext(contextOptions);
                contexts.push(context);
                return context;
            }
        },
        document: {
            hidden: false,
            addEventListener: (type, listener) => listeners.push({ type, listener }),
            removeEventListener: (type, listener) => {
                const index = listeners.findIndex(item => item.type === type && item.listener === listener);
                if (index >= 0) listeners.splice(index, 1);
            }
        },
        navigator: {},
        localStorage: { getItem: () => null, setItem() {} }
    });
    const tap = () => listeners.filter(item => item.type === 'pointerdown').forEach(item => item.listener());
    try {
        return run({ contexts, tap, listeners });
    } finally {
        ['window', 'document', 'navigator', 'localStorage'].forEach(key => delete sandbox[key]);
    }
}

describe('音の再開（iPhone の割り込み）', () => {
    it('running になったあともリスナーを外さず、止まったあとのタップで resume する', () => {
        withBrowser(({ contexts, tap, listeners }) => {
            const player = Sound.createPlayer({});
            player.setup();
            const count = listeners.length;
            tap();
            expect(contexts).toHaveLength(1);
            expect(contexts[0].state).toBe('running');
            expect(listeners).toHaveLength(count);
            const calls = contexts[0].resumeCalls;
            tap();
            expect(contexts[0].resumeCalls).toBe(calls); // running の間は何もしない
            contexts[0].state = 'interrupted';
            tap();
            expect(contexts[0].resumeCalls).toBe(calls + 1);
            expect(contexts[0].state).toBe('running');
        });
    });

    it('resume() が失敗しても例外を出さず、次のタップでまた試す', () => {
        withBrowser(({ contexts, tap }) => {
            const player = Sound.createPlayer({});
            player.setup();
            tap();
            expect(() => tap()).not.toThrow();
            expect(contexts[0].resumeCalls).toBe(2);
        }, { rejectResume: true });
    });
});
