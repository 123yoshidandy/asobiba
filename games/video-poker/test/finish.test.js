// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect, beforeEach } from 'vitest';
import UI from '../public/js/ui.js';
import { createGame, applyCommand, legalCommands } from '../public/js/game.js';
import { normalizeStats } from '../public/js/stats.js';

let store;
beforeEach(() => {
    store = new Map();
    globalThis.localStorage = {
        getItem: key => store.get(key) ?? null,
        setItem: (key, value) => store.set(key, String(value)),
        removeItem: key => store.delete(key)
    };
});

const OPTS = { rounds: 10, paytable: undefined, double: true };

// ダブルアップの1手でゲームが終わる、直前の局面（見つかるまで、シードを変えて遊ぶ）
function beforeLastDouble() {
    for (let seed = 1; seed < 500; seed++) {
        const opts = { ...OPTS, seed };
        const game = createGame(opts);
        for (let i = 0; i < 400 && game.phase !== 'over'; i++) {
            if (game.phase === 'win') {
                for (const pick of [0, 1]) {
                    const copy = structuredClone(game);
                    if (applyCommand(copy, { type: 'double', pick }).ok && copy.phase === 'over') return { opts, game, pick };
                }
            }
            applyCommand(game, game.phase === 'ready' ? { type: 'deal', bet: 1 } : legalCommands(game)[0]); // 1枚ずつ賭け、全部引き換え、配当は受け取る
        }
    }
    throw new Error('局面が見つかりません');
}

const open = () => {
    const ui = Object.assign(Object.create(UI.prototype), { stats: normalizeStats(null), race: null, locked: false, els: { game: { hidden: false } }, faces: [] });
    for (const name of ['render', 'renderPayView', 'clearHint', 'showResultFromGame']) ui[name] = () => {};
    return ui;
};
const played = ui => JSON.stringify(ui.stats) !== JSON.stringify(normalizeStats(null));

describe('最後のダブルアップ', () => {
    it('めくっている間に離れても、記録に入り、保存は残らない', async () => {
        const { opts, game, pick } = beforeLastDouble();
        const ui = Object.assign(open(), { game, session: { mode: 'free', opts, hints: 0, done: false } });
        const waiting = ui.double(pick);
        ui.els.game.hidden = true; // ホームに戻った
        expect(played(ui)).toBe(true);
        expect(store.has('video-poker.save')).toBe(false);
        await waiting;
    });

    it('終わった局面のまま残った保存を開いたら、結果を付ける', () => {
        const { opts, game, pick } = beforeLastDouble();
        applyCommand(game, { type: 'double', pick });
        store.set('video-poker.save', JSON.stringify({ ...opts, commands: game.commands, hints: 0 }));
        const ui = open();
        ui.begin({ mode: 'free', opts, hints: 0 }, game.commands);
        expect(played(ui)).toBe(true);
        expect(store.has('video-poker.save')).toBe(false);
    });
});
