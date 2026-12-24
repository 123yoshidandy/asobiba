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

describe('BGM と効果音の大きさ（入口のページの設定）', () => {
    // 最初の操作のあとの、BGM と効果音の音量のつまみ（createGain の順：全体・BGM・効果音）
    const gainsWith = (saved, run = () => {}) => withBrowser(({ tap }) => {
        sandbox.localStorage = { getItem: (key) => saved[key] ?? null, setItem() {} };
        const gains = [];
        const Original = sandbox.window.AudioContext;
        sandbox.window.AudioContext = function () {
            const context = Original();
            const create = context.createGain;
            context.createGain = () => {
                const node = create();
                node.gain.setTargetAtTime = (value) => { node.gain.value = value; };
                gains.push(node.gain);
                return node;
            };
            return context;
        };
        const player = Sound.createPlayer({});
        player.setup();
        tap();
        run(player);
        return gains.slice(1, 3).map((gain) => gain.value);
    });

    it('保存がない・壊れているときは中（今までの大きさ）', () => {
        expect(gainsWith({})).toEqual([1, 1]);
        expect(gainsWith({ 'asobiba.volume-bgm': 'toString', 'asobiba.volume-effects': '3' })).toEqual([1, 1]);
    });

    it('小と大を掛ける。setVolume の値にも掛かる', () => {
        const saved = { 'asobiba.volume-bgm': 'small', 'asobiba.volume-effects': 'large' };
        expect(gainsWith(saved)).toEqual([0.5, 1.5]);
        expect(gainsWith(saved, (player) => player.setVolume({ bgm: 0.8, effects: 0.6 }))).toEqual([0.4, 0.6 * 1.5]);
    });
});

describe('番の知らせ（別のタブを見ている間）', () => {
    const withTitle = (run) => withBrowser(({ listeners }) => {
        const { document } = sandbox;
        document.title = 'リバーシ';
        const player = Sound.createPlayer({});
        player.setup();
        const show = (hidden) => {
            document.hidden = hidden;
            listeners.filter(item => item.type === 'visibilitychange').forEach(item => item.listener());
        };
        run({ document, player, show });
    });

    it('隠れている間に番が来たら題名に印を1つだけ付け、戻ったら外す', () => withTitle(({ document, player, show }) => {
        show(true);
        player.play('turn');
        player.play('turn');
        expect(document.title).toBe('● あなたの番｜リバーシ');
        show(false);
        expect(document.title).toBe('リバーシ');
    }));

    it('見ている間や、ほかの音では付けない', () => withTitle(({ document, player, show }) => {
        player.play('turn');
        show(true);
        player.play('notify');
        expect(document.title).toBe('リバーシ');
    }));
});
