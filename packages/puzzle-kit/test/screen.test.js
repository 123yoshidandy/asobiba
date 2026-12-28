// 画面（client/js/main.js）の確かめ。写し先の games/nonogram の main.js を、偽の画面と、1回の入力で解けるパズルで動かす
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const spies = vi.hoisted(() => ({ lobby: null, pending: [], broken: 0 }));

vi.mock('../../../games/nonogram/public/js/game.js', () => {
    const type = {
        id: 'fake',
        name: 'テスト',
        rules: ['1 にする'],
        controls: '押す',
        difficulties: { easy: 'a', normal: 'b', hard: 'c' },
        cpuSecondsPerStep: 1,
        // シード 9 は、種目を包んだ種類の問題（中身は2回押しで入れるライトアップ）
        generate: (seed) => (seed === 9 ? { seed, event: 'lightup' } : { seed }),
        initialState: () => ({ v: 0 }),
        applyInput: (puzzle, state, input) => ({ v: input.value }),
        check: (puzzle, state) => ({ solved: state.v === (puzzle?.event ? 2 : 1), errors: [] }),
        hint: (puzzle) => ({ input: { value: puzzle?.event ? 2 : 1 }, cells: [0], message: 'こう' }),
        records: { storageKey: 'best', key: () => 'k', metrics: [{ id: 'steps', label: '手数' }], measure: () => [3] },
        render: () => ({ update() {}, destroy() {} })
    };
    return { STORAGE_PREFIX: 't.', default: { id: 'nonogram', title: 'テスト', type, bgm: 'x' } };
});
vi.mock('../../../games/nonogram/public/js/netplay/netplay-lobby.js', () => ({
    NetplayLobby: class {
        constructor(options) { spies.lobby = options; this.available = true; }
        boot() {}
    }
}));
vi.mock('../../../games/nonogram/public/js/netplay/user-stats.js', () => ({ currentUser: () => null }));
vi.mock('../../../games/nonogram/public/js/music.js', () => ({ music: { play() {} } }));
vi.mock('../../../games/nonogram/public/js/motion/motion.js', () => ({
    speedScale: () => 1,
    onSpeedChange() {},
    afterIdle: (fn) => {
        spies.pending.push(fn);
        return () => { spies.pending = spies.pending.filter(f => f !== fn); };
    }
}));
vi.mock('../../../games/nonogram/public/js/help.js', () => ({ helpHtml: () => '', renderHelpPictures() {} }));
vi.mock('../../../games/nonogram/public/js/pwa.mjs', () => ({ preventZoom() {}, registerServiceWorker() {} }));
vi.mock('../../../games/nonogram/public/js/result-hook.js', () => ({ onGameResult() {} }));
vi.mock('../../../games/nonogram/public/js/online-config.js', () => ({ GAME: 'nonogram', getServerUrl: () => '' }));
vi.mock('../../../games/nonogram/public/js/safe-storage.js', async (importOriginal) => ({
    ...await importOriginal(),
    notifyBrokenSave: () => { spies.broken++; }
}));

function fakeElement() {
    const listeners = {};
    return {
        hidden: false, open: false, disabled: false, textContent: '', innerHTML: '', className: '', offsetWidth: 0,
        dataset: {}, style: { setProperty() {} },
        classList: { add() {}, remove() {}, toggle() {} },
        setAttribute() {}, replaceChildren() {}, append() {}, after() {}, remove() {},
        querySelector: () => fakeElement(),
        querySelectorAll: () => [],
        addEventListener: (type, fn) => { listeners[type] = fn; },
        click: (event) => listeners.click?.(event),
        showModal() { this.open = true; },
        close() { this.open = false; }
    };
}

let elements;
let saved;
const $ = (id) => {
    if (!elements.has(id)) elements.set(id, fakeElement());
    return elements.get(id);
};
const read = (key) => JSON.parse(saved.get(key) ?? 'null');

beforeEach(() => {
    vi.useFakeTimers();
    vi.resetModules();
    elements = new Map();
    saved = new Map();
    spies.pending = [];
    spies.broken = 0;
    vi.stubGlobal('localStorage', {
        getItem: (key) => saved.get(key) ?? null,
        setItem: (key, value) => { saved.set(key, String(value)); },
        removeItem: (key) => { saved.delete(key); }
    });
    vi.stubGlobal('document', {
        hidden: false,
        documentElement: fakeElement(),
        getElementById: $,
        createElement: fakeElement,
        querySelector: () => fakeElement(),
        querySelectorAll: () => [],
        addEventListener() {}
    });
    vi.stubGlobal('window', { addEventListener() {} });
    vi.stubGlobal('location', { search: '', protocol: 'http:', origin: 'http://localhost', pathname: '/' });
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

const load = async () => {
    await import('../../../games/nonogram/public/js/main.js');
    return window.__app;
};
const entry = { type: 'fake', difficulty: 'easy', seed: 1 };

describe('解いた直後にホームへ戻る', () => {
    it('記録は解けた時点で付き、「続きから」は片付き、結果の窓は出ない', async () => {
        const app = await load();
        app.startLocal({ mode: 'free', plan: [entry] });
        app.onInput({ value: 1 });
        expect(read('t.stats').free.easy.solved).toBe(1);
        expect(saved.has('t.save')).toBe(false);
        expect($('result-dialog').open).toBe(false);
        $('home').click();
        expect(spies.pending).toEqual([]);
        expect(saved.has('t.save')).toBe(false);
        expect($('overlay').hidden).toBe(true);
    });

    it('待っていれば結果が出て、記録は1回だけ', async () => {
        const app = await load();
        app.startLocal({ mode: 'free', plan: [entry] });
        app.onInput({ value: 1 });
        spies.pending.shift()();
        expect($('result-dialog').open).toBe(true);
        expect(read('t.stats').free.easy.solved).toBe(1);
    });
});

describe('盤の下の操作', () => {
    it('待った・やり直し・目印で、盤面が戻る', async () => {
        const app = await load();
        app.startLocal({ mode: 'free', plan: [entry] });
        const value = () => app.current().state.v;
        app.actions.mark.click();
        app.onInput({ value: 2 });
        app.onInput({ value: 3 });
        $('undo').click();
        expect(value()).toBe(2);
        app.actions.redo.click();
        expect(value()).toBe(3);
        app.actions.mark.click();
        expect(value()).toBe(0);
    });

    it('解き終えた盤の「最初から」は、次の問題になる', async () => {
        const app = await load();
        app.startLocal({ mode: 'free', plan: [entry] });
        app.onInput({ value: 1 });
        spies.pending.shift()();
        expect($('reset').textContent).toBe('もう1問');
        $('reset').click();
        expect(app.current().state.v).toBe(0);
        expect(app.play.session.setup.plan[0].difficulty).toBe('easy');
    });
});

describe('同じ問題の解き直し', () => {
    it('最短には数えない', async () => {
        const app = await load();
        app.startLocal({ mode: 'free', plan: [entry], retry: true });
        app.onInput({ value: 1 });
        expect(read('t.stats').free.easy).toEqual({ solved: 1, best: null });
    });
});

describe('壊れた「続きから」', () => {
    it('知らせて、タイトルに戻る', async () => {
        saved.set('t.save', JSON.stringify({ setup: { mode: 'free', plan: [entry] }, commands: [{ type: 'bogus', t: 0 }], t: 0 }));
        const app = await load();
        $('resume').click();
        expect(spies.broken).toBe(1);
        expect(app.scene).toBe('title');
        expect(app.play).toBeNull();
    });
});

describe('切れている間のオンライン', () => {
    // 自分（席0）はこれから解く。相手は解き終えていて、途中の盤面を見ている
    async function start() {
        const app = await load();
        const net = { open: false, isReady() { return this.open; }, serverNow: () => Date.now() };
        const sent = [];
        const player = (solvedAt) => ({ name: 'p', isCPU: false, left: false, solvedAt: [solvedAt], wrong: 0, hints: 0, penaltyMs: 0 });
        const view = { phase: 'playing', startAt: Date.now() - 1000, seat: 0, puzzles: [{ type: 'fake', difficulty: 'easy', puzzle: {} }], players: [player(null), player(500)] };
        const controller = { net, lobby: { matchId: 1 }, getView: () => view, send: (command) => { sent.push(command.type); return true; } };
        spies.lobby.onStart(controller);
        return { app, net, sent, view, controller };
    }

    it('読み直しても、待ったで戻れる', async () => {
        const { app, controller } = await start();
        vi.advanceTimersByTime(250);
        app.onInput({ value: 2 });
        app.onInput({ value: 3 });
        vi.clearAllTimers(); // 読み直し
        vi.resetModules();
        elements = new Map();
        const again = await load();
        spies.lobby.onStart(controller);
        expect(again.current().state.v).toBe(3);
        $('undo').click();
        expect(again.current().state.v).toBe(2);
    });

    it('「待った」のない前の版の保存からも続けられる', async () => {
        const { app, controller } = await start();
        vi.advanceTimersByTime(250);
        app.onInput({ value: 2 });
        const { history, hinted, ...old } = read('t.race');
        saved.set('t.race', JSON.stringify(old));
        vi.clearAllTimers(); // 読み直し
        vi.resetModules();
        elements = new Map();
        const again = await load();
        spies.lobby.onStart(controller);
        expect(again.current().state.v).toBe(2);
        expect(again.play.history[0]).toEqual([]);
    });

    it('終わったあとは、閉じた結果の窓を開き直せる。次の対戦では「最初から」に戻る', async () => {
        const { view, controller } = await start();
        view.phase = 'end';
        view.ranking = [{ seat: 0, rank: 2, total: null, solved: 0 }, { seat: 1, rank: 1, total: 500, solved: 1 }];
        spies.lobby.onUpdate();
        expect($('result-dialog').open).toBe(true);
        $('result-dialog').close();
        expect($('reset').textContent).toBe('結果');
        $('reset').click();
        expect($('result-dialog').open).toBe(true);
        const next = { ...view, phase: 'playing', ranking: null, startAt: view.startAt + 60000 };
        spies.lobby.onStart({ ...controller, lobby: { matchId: 2 }, getView: () => next });
        expect($('reset').textContent).toBe('最初から');
    });

    it('前の対局の「ほかの人の盤面を見る」は、次の対局の開始前の数えに残らない', async () => {
        const { view, controller } = await start();
        $('rivals-open-waiting').hidden = false; // 完走の待ち画面で出たまま部屋を出た
        const next = { ...view, startAt: Date.now() + 3000 };
        spies.lobby.onStart({ ...controller, lobby: { matchId: 2 }, getView: () => next });
        vi.advanceTimersByTime(250);
        expect($('overlay').hidden).toBe(false);
        expect($('rivals-open-waiting').hidden).toBe(true);
    });

    it('途中の盤面を送ろうとせず、つながったら送る', async () => {
        const { net, sent } = await start();
        vi.advanceTimersByTime(3000);
        expect(sent).toEqual([]);
        net.open = true;
        vi.advanceTimersByTime(250);
        expect(sent).toEqual(['progress']);
    });

    it('答えは並べて待ち、つながったら1回だけ送る', async () => {
        const { app, net, sent } = await start();
        app.onInput({ value: 1 });
        vi.advanceTimersByTime(3000);
        expect(sent).toEqual([]);
        net.open = true;
        vi.advanceTimersByTime(500);
        expect(sent).toEqual(['submit']);
    });
});

describe('解きかけがあるときの「新しい問題」', () => {
    const resume = JSON.stringify({ setup: { mode: 'free', plan: [entry] }, commands: [], t: 0 });

    it('2回押すと始める。指で続けて押した2回目は待たせる', async () => {
        saved.set('t.save', resume);
        const app = await load();
        $('start').click({ detail: 1 });
        $('start').click({ detail: 1 });
        expect(app.play).toBeNull();
        expect(saved.get('t.save')).toBe(resume);
        $('start').click({ detail: 0 }); // キーボード
        expect(app.scene).toBe('game');
    });

    it('解きかけがなければ、1回で始める', async () => {
        const app = await load();
        $('start').click({ detail: 1 });
        expect(app.scene).toBe('game');
    });
});

describe('ヒントを使って解いた面', () => {
    it('手数の最少は覚えない', async () => {
        const app = await load();
        app.startLocal({ mode: 'free', plan: [entry] });
        $('hint').click();
        app.onInput({ value: 1 });
        expect(read('t.best')).toBeNull();
    });

    it('使わなければ覚える', async () => {
        const app = await load();
        app.startLocal({ mode: 'free', plan: [entry] });
        app.onInput({ value: 1 });
        expect(read('t.best')).toEqual({ k: 3 });
    });
});

describe('種目を包んだ種類のヒント', () => {
    it('種目が2回押しで入れる種類なら、1回目の押しではヒントが残る', async () => {
        const app = await load();
        app.startLocal({ mode: 'free', plan: [{ ...entry, seed: 9 }] });
        $('hint').click();
        app.onInput({ value: 1 });
        $('hint').click();
        expect(app.play.session.hints[0]).toBe(1);
    });
});

describe('ヒントのカードの位置', () => {
    // 盤の上下 30px にカードが出るとして、光るマスの位置ごとに、上（true）か下（false）か
    async function place(markTop, markBottom) {
        const app = await load();
        app.startLocal({ mode: 'free', plan: [entry] });
        let top = false;
        const card = app.tip.card;
        card.classList = { add: () => { top = true; }, remove: () => { top = false; }, toggle: (name, on) => { top = on; } };
        card.getBoundingClientRect = () => ({ left: 0, right: 100, top: top ? 0 : 70, bottom: top ? 30 : 100 });
        const mark = { getBoundingClientRect: () => ({ left: 0, right: 10, top: markTop, bottom: markBottom }) };
        const button = { getBoundingClientRect: () => ({ left: 0, right: 100, top: 80, bottom: 100 }) };
        $('board').querySelectorAll = (selector) => (selector === '.recommended' ? [mark] : [button]);
        $('hint').click();
        return top;
    }

    it('下の道具に重なるときは、上に出す', async () => {
        expect(await place(40, 50)).toBe(true);
    });

    it('上に出すと光るマスが隠れるときは、下に出す', async () => {
        expect(await place(10, 20)).toBe(false);
    });

    it('どちらも重なるときは、重なりの少ない方', async () => {
        expect(await place(25, 95)).toBe(true);
        expect(await place(5, 75)).toBe(false);
    });
});

describe('問題の指定（pickSeed）と、解き直しの記録（retryRecords）', () => {
    const type = async () => (await import('../../../games/nonogram/public/js/game.js')).default.type;

    it('pickSeed の問題で始める。解きかけがあれば、1回目の押しでは保存を変えない', async () => {
        const app = await load();
        (await type()).pickSeed = () => 7;
        app.startLocal({ mode: 'free', plan: [entry] });
        app.onInput({ value: 0 });
        vi.advanceTimersByTime(1000);
        const before = saved.get('t.save');
        $('start').click({ detail: 0 });
        expect(saved.get('t.save')).toBe(before);
        $('start').click({ detail: 0 });
        expect(app.play.session.setup.plan[0].seed).toBe(7);
    });

    it('retryRecords の種類は、解き直しも追加の記録に数える', async () => {
        const app = await load();
        app.startLocal({ mode: 'free', plan: [entry], retry: true });
        app.onInput({ value: 1 });
        expect(read('t.best')).toBeNull();
        spies.pending.splice(0).forEach(fn => fn()); // 解けた盤を見せ終えて、結果の窓が出る
        (await type()).retryRecords = true;
        app.startLocal({ mode: 'free', plan: [entry], retry: true });
        app.onInput({ value: 1 });
        expect(read('t.best')).toEqual({ k: 3 });
    });
});

describe('協力が解けたときの記録', () => {
    async function finish(seat) {
        await load();
        const player = () => ({ name: 'p', isCPU: false, left: false, hints: 0 });
        const view = {
            mode: 'coop', seat, phase: 'end', startAt: Date.now() - 1000, endsAt: null, puzzles: [{ type: 'fake', difficulty: 'easy', puzzle: {} }],
            index: 1, board: { v: 1 }, owners: null, last: null, solvedAt: [500], players: [player(), player()], ack: 0, canUndo: false
        };
        const net = { serverNow: () => Date.now(), isReady: () => true };
        spies.lobby.onStart({ net, lobby: { matchId: 1 }, getView: () => view, send: () => true });
        spies.pending.splice(0).forEach(fn => fn()); // 解けた盤面を見せたあと、結果の窓を出す
        expect($('result-dialog').open).toBe(true);
    }

    it('観戦の人の端末では、記録が増えない', async () => {
        await finish(null);
        expect(read('t.stats')).toBeNull();
    });

    it('参加した人の端末では、オンラインの回数が増える', async () => {
        await finish(0);
        expect(read('t.stats').online.played).toBe(1);
    });
});
