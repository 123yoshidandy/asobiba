/**
 * ひとり用ゲームの「最初から」と記録の共通のテスト
 *
 * 画面（public/js/ui.js の UI）の始める・終える・やり直す・続きからを、DOM の代わりの空の部品の上で、そのまま動かして確かめる
 * 決まり：結果が付いたあとの「最初から」は記録に入れない。結果が付く前の「最初から」は同じ1回の続き（手を動かしていれば、やめたときに負け）
 *
 * 画面の部品は読み込みの時点で document を使うので、テストではこのファイルを ui.js より先に import する
 */

import { describe, it, expect, beforeEach } from 'vitest';

// 何を読んでも何を呼んでも、同じものを返す空の部品
const blank = () => new Proxy(function () {}, {
    get: (target, key) => {
        if (key === Symbol.toPrimitive) return () => 0;
        if (key === 'then') return undefined;
        if (!(key in target) || key === 'length' || key === 'name') target[key] = blank();
        return target[key];
    },
    set: (target, key, value) => { Object.defineProperty(target, key, { value, writable: true, configurable: true }); return true; },
    apply: () => blank()
});

globalThis.document ??= blank();
globalThis.window ??= blank();
globalThis.requestAnimationFrame ??= () => 0;
globalThis.MutationObserver ??= class { observe() {} disconnect() {} }; // 音のボタンの部品が使う

// 画面の見た目だけを扱うメソッド（何もしないものに置き換える）
const VIEW_METHODS = [
    'render', 'clearHint', 'updateActions', 'updateInfo', 'closeDialogs', 'showGame', 'showTitle', 'refreshTitle', 'hideCards', 'hideTiles', 'hideBoard',
    'showResult', 'showStuck', 'showDeal', 'setBusy', 'toast', 'measure', 'layout', 'fit', 'buildBoard', 'buildTiles', 'buildPieces', 'startTimer', 'stopTimer', 'elapsedNow'
];

/**
 * UI：画面のクラス。normalizeStats：成績をそろえる関数。settings：始めるときの設定
 * row(stats)：{ played, won（なければ cleared） } を持つ行。finish(ui)：結果を付ける（既定は ui.finish()）
 */
export function testSoloRestart({ UI, normalizeStats, settings = {}, row, finish = ui => ui.finish(), start = ui => ui.startFree(), resume = ui => ui.resumeFree() }) {
    let store;
    beforeEach(() => {
        store = new Map();
        globalThis.localStorage = {
            getItem: key => store.get(key) ?? null,
            setItem: (key, value) => store.set(key, String(value)),
            removeItem: key => store.delete(key)
        };
    });

    // ページを開いたところ（成績は保存から読む）
    const open = () => {
        // 持っていない部品（画面の寸法・札の位置など）は、空の部品にする
        const ui = new Proxy(Object.create(UI.prototype), { get: (target, key) => (key in target ? Reflect.get(target, key) : (target[key] = blank())) });
        for (const name of VIEW_METHODS) if (name in UI.prototype) ui[name] = () => {};
        const statsKey = [...store.keys()].find(key => key.endsWith('.stats'));
        Object.assign(ui, {
            els: blank(), cardEls: Array.from({ length: 208 }, blank), tileEls: Array.from({ length: 256 }, blank), pieceEls: [], cancelResult: null, settings: { solvable: false, ...settings },
            stats: normalizeStats(statsKey ? JSON.parse(store.get(statsKey)) : null),
            game: null, session: null, locked: false, busy: false, dealToken: 0, timerSince: null, hinted: []
        });
        return ui;
    };
    const count = ui => {
        const { played, won, cleared } = row(ui.stats);
        return { played, won: won ?? cleared };
    };
    // 1手動かしたことにする（中身は見ないで、保存と「最初から」の判定だけに使う）
    const move = ui => {
        ui.game = { ...ui.game, commands: [{}] };
    };

    describe('「最初から」と記録', () => {
        it('結果が付いたあとのやり直しは、もう一度終えても、やめても、数えない', async () => {
            const ui = open();
            await start(ui);
            move(ui);
            finish(ui);
            const first = count(ui);
            expect(first.played).toBe(1);
            ui.restart();
            move(ui);
            finish(ui);
            expect(count(ui)).toEqual(first);
            ui.restart();
            move(ui);
            ui.persist();
            await start(ui);
            expect(count(ui)).toEqual(first);
        });

        it('やり直しの印は、読み込み直しても効く', async () => {
            const ui = open();
            await start(ui);
            finish(ui);
            const first = count(ui);
            ui.restart();
            const reopened = open();
            await resume(reopened);
            finish(reopened);
            expect(count(reopened)).toEqual(first);
        });

        it('結果が付く前の「最初から」は、やめるまで数えず、手を動かしていれば負けに数える', async () => {
            const ui = open();
            await start(ui);
            move(ui);
            ui.restart();
            expect(count(ui).played).toBe(0);
            const reopened = open();
            await resume(reopened);
            reopened.restart();
            await start(reopened);
            expect(count(reopened)).toEqual({ played: 1, won: 0 });
        });

        // 今日の問題があるゲームだけ
        it.skipIf(!UI.prototype.startDaily)('上がった今日の問題の「最初から」は、ふつうのゲームの保存と成績を変えない', async () => {
            const ui = open();
            // 解ける配置を探すのは省く
            ui.pickSeed = async seed => seed;
            ui.pickSolvable = async seed => seed;
            await start(ui);
            move(ui);
            ui.persist();
            const read = suffix => JSON.stringify([...store].filter(([key]) => key.endsWith(suffix)));
            const saved = read('.save');
            await ui.startDaily();
            move(ui);
            finish(ui);
            const stats = read('.stats');
            const daily = read('.daily');
            ui.restart();
            move(ui);
            ui.persist();
            expect(read('.save')).toBe(saved);
            finish(ui);
            expect(read('.save')).toBe(saved);
            expect(read('.stats')).toBe(stats);
            expect(read('.daily')).toBe(daily);
        });

        it('新しく始めると、前の結果の窓の予約を取り消す', async () => {
            const ui = open();
            await start(ui);
            let cancelled = 0;
            ui.cancelResult = () => { cancelled++; };
            await start(ui);
            expect(cancelled).toBeGreaterThan(0);
        });

        // 1手戻すがあるゲームだけ
        it.skipIf(!UI.prototype.undoMove)('全部戻してからやめても、手を動かした回に数える（負け）', async () => {
            const ui = open();
            await start(ui);
            move(ui);
            ui.undoMove();
            expect(ui.game.commands).toEqual([]);
            await start(ui);
            expect(count(ui)).toEqual({ played: 1, won: 0 });
        });

        it('手を動かさずにやめた回は、数えない', async () => {
            const ui = open();
            await start(ui);
            ui.restart();
            await start(ui);
            expect(count(ui).played).toBe(0);
        });
    });
}
