import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
    showOnlineEntry, showRoomList, showWatchList, showWatch, isRoomListShown, getInvitedRoomCode, clearInvite, showLobby, setOnlineMessage, hideOnline
} from '../public/js/lobby.js';

// lobby.js が使う分だけの、小さな DOM（innerHTML の解析・セレクタ・クリック）
const decode = (text) => text.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));

class Element {
    constructor(tag) {
        Object.assign(this, { tag, children: [], parent: null, attributes: {}, dataset: {}, listeners: {}, className: '', id: '', value: '', hidden: false, text: '' });
    }

    setAttribute(name, value) {
        this.attributes[name] = value;
        if (name === 'class') this.className = value;
        else if (name === 'value') this.value = value;
        else if (name === 'hidden') this.hidden = true;
        else if (name.startsWith('data-')) this.dataset[name.slice(5)] = value;
    }

    append(...nodes) {
        nodes.forEach(node => { node.parent = this; this.children.push(node); });
    }

    replaceChildren(...nodes) {
        this.children = [];
        this.append(...nodes);
    }

    remove() {
        if (this.parent) this.parent.children = this.parent.children.filter(child => child !== this);
    }

    set innerHTML(html) {
        this.children = [];
        const stack = [this];
        for (const [token, close, tag, attributes] of html.matchAll(/<(\/)?([a-z0-9]+)([^>]*)>|[^<]+/g)) {
            const parent = stack.at(-1);
            if (!tag) {
                if (token.trim()) parent.append(Object.assign(new Element('#text'), { text: decode(token.trim()) }));
            } else if (close) {
                stack.pop();
            } else {
                const node = new Element(tag);
                for (const [, name, value] of attributes.matchAll(/([a-z-]+)(?:="([^"]*)")?/g)) node.setAttribute(name, decode(value ?? ''));
                parent.append(node);
                if (tag !== 'input') stack.push(node);
            }
        }
    }

    get textContent() {
        return this.text + this.children.map(child => child.textContent).join('');
    }

    set textContent(value) {
        this.children = [];
        this.text = String(value);
    }

    matches(selector) {
        if (selector.startsWith('.')) return this.className.split(/\s+/).includes(selector.slice(1));
        const [, name, value] = selector.match(/^\[data-([a-z]+)(?:="([^"]*)")?\]$/);
        return name in this.dataset && (value === undefined || this.dataset[name] === value);
    }

    querySelectorAll(selector) {
        return this.children.flatMap(child => [...(child.matches?.(selector) && child.tag !== '#text' ? [child] : []), ...child.querySelectorAll(selector)]);
    }

    querySelector(selector) {
        return this.querySelectorAll(selector)[0] ?? null;
    }

    addEventListener(type, handler) {
        (this.listeners[type] ??= []).push(handler);
    }

    click() {
        (this.listeners.click ?? []).forEach(handler => handler({ detail: 1 }));
    }
}

let body;
let storage;
let url;
const screen = () => body.children[0];
const action = (name) => screen().querySelector(`[data-action="${name}"]`);
const textOf = (selector) => screen().querySelector(selector).textContent;

beforeEach(() => {
    body = new Element('body');
    storage = new Map();
    url = new URL('https://example.test/games/panel-de-pon/');
    vi.stubGlobal('document', { body, createElement: (tag) => new Element(tag) });
    vi.stubGlobal('localStorage', { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) });
    vi.stubGlobal('location', { get href() { return url.href; }, get search() { return url.search; }, get origin() { return url.origin; }, get pathname() { return url.pathname; } });
    vi.stubGlobal('history', { state: null, replaceState: (state, title, next) => { url = new URL(next, url); } });
    vi.stubGlobal('navigator', {});
});

afterEach(() => {
    hideOnline();
    vi.unstubAllGlobals();
});

const entry = () => {
    const calls = { onCreate: vi.fn(), onJoin: vi.fn(), onRefresh: vi.fn(), onBack: vi.fn() };
    showOnlineEntry(calls);
    return calls;
};
const rooms = [{ roomCode: '1234', hostName: '<ありす>', players: 1, maxPlayers: 2 }];

describe('入口', () => {
    it('名前を前後の空白なしで渡して保存し、作成・更新・戻るを呼ぶ', () => {
        const calls = entry();
        screen().querySelector('.online-name').value = ' ありす ';
        action('create').click();
        action('refresh').click();
        action('back').click();
        expect(calls.onCreate).toHaveBeenCalledWith('ありす');
        expect(storage.get('panel-de-pon.name')).toBe('ありす');
        expect(calls.onRefresh).toHaveBeenCalled();
        expect(calls.onBack).toHaveBeenCalled();
    });

    it('招待URLで開いたら、その部屋に参加するボタンだけを出す。URL からは外せる', () => {
        url.search = '?room=1234';
        const calls = entry();
        expect(getInvitedRoomCode()).toBe('1234');
        expect(action('create')).toBeNull();
        expect(isRoomListShown()).toBe(false);
        screen().querySelector('.online-name').value = 'ぼぶ';
        action('join').click();
        expect(calls.onJoin).toHaveBeenCalledWith('1234', 'ぼぶ');
        clearInvite();
        expect(getInvitedRoomCode()).toBe('');
    });

    it('部屋の一覧：探している間・空・部屋を押して参加。名前は文字のまま出す', () => {
        const calls = entry();
        expect(isRoomListShown()).toBe(true);
        showRoomList(null);
        expect(textOf('.online-rooms')).toBe('探しています…');
        showRoomList([]);
        expect(textOf('.online-rooms')).toBe('待っている部屋はありません');
        showRoomList(rooms);
        expect(textOf('.online-rooms')).toContain('<ありす> の部屋');
        screen().querySelector('.online-room').click();
        expect(calls.onJoin).toHaveBeenCalledWith('1234', '', false);
    });

    it('観戦できる部屋は、あるときだけ出し、押すと観戦で入る', () => {
        const calls = entry();
        showWatchList([]);
        expect(screen().querySelector('.online-watch').hidden).toBe(true);
        showWatchList(rooms);
        expect(screen().querySelector('.online-watch').hidden).toBe(false);
        screen().querySelector('.online-watch-rooms').querySelector('.online-room').click();
        expect(calls.onJoin).toHaveBeenCalledWith('1234', '', true);
    });

    it('知らせを出し、閉じると画面が消える', () => {
        entry();
        setOnlineMessage('接続しています…');
        expect(textOf('.online-message')).toBe('接続しています…');
        hideOnline();
        expect(body.children).toHaveLength(0);
        setOnlineMessage('何もしない');
    });
});

const player = (seat, extra = {}) => ({ seat, id: `p${seat}`, name: seat === 0 ? 'ありす' : 'ぼぶ', connected: true, ...extra });
const room = (lobbyExtra = {}, extra = {}) => {
    const calls = { onStart: vi.fn(), onLeave: vi.fn(), onAbort: vi.fn(), onBackToLobby: vi.fn() };
    showLobby({
        lobby: { status: 'lobby', seat: 0, roomCode: '1234', players: [player(0), player(1)], ...lobbyExtra },
        isHost: true, winsOf: (id) => (id === 'p0' ? 2 : 0), ...calls, ...extra
    });
    return calls;
};

describe('部屋の画面', () => {
    it('相手がいなければ待つ。空きの席を出し、出るボタンが効く', () => {
        const calls = room({ players: [player(0)] });
        expect(textOf('.online-guide')).toContain('相手を待っています');
        expect(textOf('.lobby-players')).toContain('空き');
        expect(textOf('.lobby-players')).toContain('2勝');
        expect(action('start')).toBeNull();
        action('leave').click();
        expect(calls.onLeave).toHaveBeenCalled();
    });

    it('そろったら、ホストは開始でき、ゲストは待つ', () => {
        const calls = room();
        action('start').click();
        expect(calls.onStart).toHaveBeenCalled();
        room({ seat: 1 }, { isHost: false });
        expect(action('start')).toBeNull();
        expect(textOf('.online-guide')).toBe('ホストの開始を待っています');
    });

    it('相手の接続が切れていると開始できない', () => {
        room({ players: [player(0), player(1, { connected: false })] });
        expect(textOf('.online-guide')).toBe('相手の接続が切れています');
        expect(textOf('.lobby-players')).toContain('切断中');
        expect(action('start')).toBeNull();
    });

    it('対戦中：続きが遊べないと知らせ、相手が切れたら中止できる（2回押し）', () => {
        room({ status: 'playing' });
        expect(textOf('.online-guide')).toContain('続きは遊べません');
        expect(action('abort')).toBeNull();
        const calls = room({ status: 'playing' }, { abortable: true });
        expect(action('abort').textContent).toBe('対戦をやめる（勝ち負けなし）');
        action('abort').click();
        expect(calls.onAbort).toHaveBeenCalledTimes(1);
        room({ status: 'playing' }, { abortable: true, abortArmed: true });
        expect(action('abort').textContent).toBe('もう一度押すと中止');
    });

    it('対戦が終わったら、部屋に戻れる', () => {
        const calls = room({ status: 'ended' });
        action('lobby').click();
        expect(calls.onBackToLobby).toHaveBeenCalled();
    });

    it('招待URLは、共有メニューがなければコピーする', async () => {
        const writeText = vi.fn(async () => {});
        vi.stubGlobal('navigator', { clipboard: { writeText } });
        room();
        action('invite').click();
        await Promise.resolve();
        await Promise.resolve();
        expect(writeText).toHaveBeenCalledWith('https://example.test/games/panel-de-pon/?room=1234');
        expect(textOf('.online-message')).toBe('招待URLをコピーしました');
    });
});

describe('観戦の画面', () => {
    it('2人の名前と勝ち数と盤を出し、結果を知らせる', () => {
        const onLeave = vi.fn();
        const lobby = { status: 'playing', players: [player(0), player(1)] };
        expect(showWatch({ lobby, winsOf: () => 1, loser: null, onLeave })).toHaveLength(2);
        expect(textOf('.online-guide')).toBe('観戦しています');
        showWatch({ lobby: { ...lobby, status: 'ended' }, winsOf: () => 1, loser: 1, onLeave });
        expect(textOf('.online-guide')).toBe('ありすの勝ち');
        action('leave').click();
        expect(onLeave).toHaveBeenCalled();
    });
});

describe('招待URLを送れないとき', () => {
    it('共有もコピーも断られたら、知らせる', async () => {
        const deny = () => Promise.reject(Object.assign(new Error('denied'), { name: 'NotAllowedError' }));
        vi.stubGlobal('navigator', { share: deny, clipboard: { writeText: deny } });
        room();
        action('invite').click();
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(textOf('.online-message')).toBe('コピーできませんでした。参加できる部屋の一覧から入ってもらってください');
    });
});
