// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import UI from '../public/js/ui.js';
import { createGame, applyCommand, legalCommands, MODES } from '../public/js/game.js';
import { emptyStats } from '../public/js/stats.js';

let store;
beforeEach(() => {
    store = new Map();
    globalThis.localStorage = {
        getItem: key => store.get(key) ?? null,
        setItem: (key, value) => store.set(key, String(value)),
        removeItem: key => store.delete(key)
    };
});

// 手数制限で、残り left 手まで打った局面
const played = (left) => {
    const game = createGame({ seed: 1, mode: 'moves' });
    while (game.moves < MODES.moves.moves - left) expect(applyCommand(game, legalCommands(game)[0]).ok).toBe(true);
    return game;
};
const open = (fields) => {
    const ui = Object.assign(Object.create(UI.prototype), { stats: emptyStats(), token: 0, busy: false, race: null, timerSince: null }, fields);
    for (const name of ['clearHint', 'setSelected', 'measure', 'paint', 'updateInfo', 'updateActions']) ui[name] = () => {};
    return ui;
};
const session = { kind: 'free', mode: 'moves', seed: 1, started: 0, elapsed: 0, hints: 0 };

describe('最後の1手', () => {
    it('動きの途中で画面を離れても、記録に入る', async () => {
        const ui = open({ game: played(1), session: { ...session, done: false } });
        ui.playEvents = async () => { ui.token++; }; // 動きの途中でホームに戻った
        await ui.play(legalCommands(ui.game)[0]);
        expect(ui.stats.moves.played).toBe(1);
        expect(store.has('wagashi-match.save')).toBe(false);
    });

    it('終わった局面のまま残った保存を開いたら、結果を付ける', () => {
        const game = played(0);
        const ui = open({});
        let finished = 0;
        ui.finish = () => { finished++; ui.record(); };
        ui.begin({ ...session }, game.commands, false);
        expect(finished).toBe(1);
        expect(ui.stats.moves.played).toBe(1);
        expect(store.has('wagashi-match.save')).toBe(false);
    });
});

describe('途中で終わる', () => {
    it('動きの途中で「ここで終わる」を押すと、動きのあとで終わる', async () => {
        const ui = open({ game: createGame({ seed: 1, mode: 'relax' }), session: { ...session, mode: 'relax', done: false }, finish: vi.fn() });
        ui.playEvents = async () => { if (!ui.ending) ui.endNow(); };
        await ui.play(legalCommands(ui.game)[0]);
        expect(ui.game.over).toBe(true);
        await vi.waitFor(() => expect(ui.finish).toHaveBeenCalledTimes(1));
    });

    it('ホームに戻ったあとで時間切れになったら、記録だけ付けて、結果の窓は出さない', () => {
        const game = createGame({ seed: 1, mode: 'time' });
        applyCommand(game, legalCommands(game)[0]);
        applyCommand(game, { type: 'end' });
        const ui = open({ game, session: { ...session, mode: 'time', done: false }, els: { game: { hidden: true } }, refreshTitle: vi.fn(), cancelResult: null });
        ui.finish();
        expect(ui.stats.time.played).toBe(1);
        expect(ui.refreshTitle).toHaveBeenCalledTimes(1);
        expect(ui.cancelResult).toBe(null);
    });
});
