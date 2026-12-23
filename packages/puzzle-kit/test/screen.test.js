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
        generate: (seed) => ({ seed }),
        initialState: () => ({ v: 0 }),
        applyInput: (puzzle, state, input) => ({ v: input.value }),
        check: (puzzle, state) => ({ solved: state.v === 1, errors: [] }),
        hint: () => null,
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
        click: () => listeners.click?.(),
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
        spies.lobby.onStart({ net, lobby: { matchId: 1 }, getView: () => view, send: (command) => { sent.push(command.type); return true; } });
        return { app, net, sent };
    }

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
