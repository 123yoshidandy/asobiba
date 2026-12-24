// 入口のページの「いま立っている部屋」：全ゲームの、ロビーで人を待っている部屋を並べ、押すとそのゲームの部屋に入る
// 欄は build-site.mjs が HTML に書き出す。ページが見えているあいだは、決まった間で読み直す
// 新しい部屋ができたら、画面の中の知らせを出す。設定で、音と端末の通知も足せる（判定は rooms-alert.js）
// 裏に回っている間に読み直すのは、通知をオンにした人だけ（間隔を延ばし、時間がたったらやめる）
import { currentUser, fetchOpenRooms } from './user-stats.js';
import { roomHref, roomsHtml, shownRooms } from './rooms-view.js';
import { canAlert, createRoomWatch, isOwnRoom, notifyNote, notifySupport, noticeText, pollDelay, roomKey } from './rooms-alert.js';
import { sharedSettings } from './settings-model.js';
import { gameCards, gameNames } from './cards.js';

const section = document.getElementById('rooms');
const title = document.getElementById('rooms-title');
const list = document.getElementById('rooms-list');
const rowNote = document.getElementById('rooms-note');
const dialogNote = document.getElementById('settings-room-note');
const notice = document.getElementById('room-notice');
const switches = [...document.querySelectorAll('[data-room-alert]')];
const names = gameNames(gameCards());
const settings = sharedSettings();
const watch = createRoomWatch();

// ===== 音（その場で作る短い2音） =====
let audio = null;
const unlockAudio = () => {
    const Context = window.AudioContext ?? window.webkitAudioContext;
    if (!Context) return null;
    try {
        audio ??= new Context();
        if (audio.state !== 'running') audio.resume().catch(() => {});
    } catch {
        audio = null;
    }
    return audio;
};
const chime = () => {
    if (audio?.state !== 'running') return; // まだ出せないときにためると、あとで鳴ってしまう
    const scale = { small: 0.5, medium: 1, large: 1.5 }[settings.get().effectsVolume] ?? 1;
    [880, 1175].forEach((frequency, i) => {
        const at = audio.currentTime + i * 0.14;
        const oscillator = audio.createOscillator();
        const gain = audio.createGain();
        oscillator.frequency.value = frequency;
        gain.gain.setValueAtTime(0.0001, at);
        gain.gain.exponentialRampToValueAtTime(0.08 * scale, at + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.25);
        oscillator.connect(gain).connect(audio.destination);
        oscillator.start(at);
        oscillator.stop(at + 0.26);
    });
};
// ブラウザは、押したあとでないと音を出せない。前にオンにしていたら、最初に画面を押したときに使えるようにする
for (const type of ['pointerup', 'touchend', 'keydown']) {
    document.addEventListener(type, () => { if (settings.get().roomSound && audio?.state !== 'running') unlockAudio(); }, { capture: true, passive: true });
}

// ===== 端末の通知 =====
const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const support = () => notifySupport({
    hasNotification: 'Notification' in window,
    hasServiceWorker: 'serviceWorker' in navigator,
    permission: globalThis.Notification?.permission,
    ios,
    standalone: navigator.standalone === true || matchMedia('(display-mode: standalone)').matches
});
const notifyOn = () => settings.get().roomNotify && support() === 'ok' && Notification.permission === 'granted';

// Android などは、service worker からしか通知を出せない。通知を使う人だけ登録する（範囲は portal/ で、ページには関わらない）
let registering = null;
const worker = () => {
    registering ??= navigator.serviceWorker.register(new URL('./room-notify-sw.js', import.meta.url)).then((registration) => {
        if (registration.active) return registration;
        const installing = registration.installing ?? registration.waiting;
        return new Promise((resolve) => installing.addEventListener('statechange', () => { if (installing.state === 'activated') resolve(registration); }));
    }).catch((error) => { registering = null; throw error; });
    return registering;
};
const notify = async (rooms) => {
    const { title: heading, body } = noticeText(rooms, names);
    const registration = await worker();
    await registration.showNotification(heading, {
        body,
        tag: 'asobiba-room',
        renotify: true,
        icon: new URL('../icon-192.png', import.meta.url).href,
        data: {
            url: new URL(roomHref(rooms[0], location.search), location.href).href,
            portal: `${location.origin}${location.pathname}`
        }
    });
};
// 通知を押したとき、開いている入口のページは service worker から行き先を受け取る
if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', (event) => {
        const url = event.data?.type === 'open-room' ? String(event.data.url) : '';
        if (url.startsWith(`${location.origin}/`)) location.assign(url);
    });
    navigator.serviceWorker.startMessages?.();
}

// ===== 切り替え（部屋の欄のボタンと、設定の窓のチェック） =====
const renderSwitches = () => {
    const value = settings.get();
    const state = support();
    const on = { roomSound: value.roomSound, roomNotify: notifyOn() };
    for (const element of switches) {
        const key = element.dataset.roomAlert;
        if (element.type === 'checkbox') {
            element.checked = on[key];
            if (key === 'roomNotify') element.disabled = state !== 'ok';
        } else {
            element.setAttribute('aria-pressed', String(on[key]));
            if (key === 'roomNotify') element.hidden = state !== 'ok' && state !== 'denied';
        }
    }
    // 断られていることは、通知を使おうとした人にだけ欄で知らせる
    rowNote.textContent = state === 'denied' && !value.roomNotify ? '' : notifyNote(state, { on: on.roomNotify, ios });
    rowNote.hidden = rowNote.textContent === '';
    dialogNote.textContent = notifyNote(state, { on: on.roomNotify, ios, detail: true });
};
const setSound = (on) => {
    settings.set({ roomSound: on });
    if (!on || !unlockAudio()) return;
    audio.resume().then(chime).catch(() => {}); // 押したときに鳴らして、確かめられるようにする
};
const setNotify = async (on) => {
    if (on && support() === 'ok' && Notification.permission !== 'granted') {
        // 許可を求めるのは、切り替えを押したときだけ
        try { await Notification.requestPermission(); } catch { /* 求められない環境 */ }
    }
    const granted = on && support() === 'ok' && Notification.permission === 'granted';
    settings.set({ roomNotify: granted });
    renderSwitches();
    if (on && support() === 'denied') {
        rowNote.textContent = notifyNote('denied');
        rowNote.hidden = false;
    }
    if (granted) worker().catch(() => {});
};
for (const element of switches) {
    const set = element.dataset.roomAlert === 'roomSound' ? setSound : setNotify;
    if (element.type === 'checkbox') element.addEventListener('change', () => set(element.checked));
    else element.addEventListener('click', () => set(element.getAttribute('aria-pressed') !== 'true'));
}
settings.subscribe(renderSwitches);
document.getElementById('settings-open').addEventListener('click', renderSwitches);

// ===== 画面の中の知らせ =====
let noticed = null;
const closeNotice = () => { noticed = null; notice.replaceChildren(); };
const showNotice = (rooms) => {
    const { title: heading, body } = noticeText(rooms, names);
    const card = document.createElement('div');
    const text = document.createElement('p');
    const strong = document.createElement('strong');
    const host = document.createElement('span');
    strong.textContent = heading;
    host.textContent = body;
    text.append(strong, host);
    const join = document.createElement('a');
    join.href = roomHref(rooms[0], location.search);
    join.textContent = '入る';
    const close = document.createElement('button');
    close.type = 'button';
    close.textContent = '×';
    close.setAttribute('aria-label', '知らせを閉じる');
    close.addEventListener('click', closeNotice);
    card.append(text, join, close);
    noticed = roomKey(rooms[0]);
    notice.replaceChildren(card);
};

// ===== 読み直し =====
let lastAlert = null;
const alertRooms = (rooms) => {
    const fresh = watch(rooms).filter((room) => !isOwnRoom(room, {
        name: currentUser(),
        hasSession: (code) => {
            try { return localStorage.getItem(`netplay.session.${code}`) !== null; } catch { return false; }
        }
    }));
    // 知らせた部屋がなくなったら（始まった・閉じた）、知らせも消す
    if (noticed && rooms && !rooms.some((room) => roomKey(room) === noticed)) closeNotice();
    if (fresh.length === 0) return;
    showNotice(fresh);
    if (!canAlert(lastAlert, Date.now())) return;
    lastAlert = Date.now();
    if (document.visibilityState === 'visible') {
        if (settings.get().roomSound) chime();
    } else if (notifyOn()) {
        notify(fresh).catch(() => {});
    }
};

let loading = false;
let available = false; // 一度でも読めたら、知らせの切り替えは出したままにする
const refresh = async () => {
    if (loading) return;
    loading = true;
    try {
        const fetched = await fetchOpenRooms();
        const rooms = fetched && shownRooms(fetched, names);
        const html = roomsHtml(rooms, names, location.search);
        if (list.innerHTML !== html) list.innerHTML = html;
        title.hidden = list.hidden = html === '';
        available ||= rooms !== null;
        section.hidden = !available;
        alertRooms(rooms);
    } finally {
        loading = false;
    }
};

let timer = null;
let hiddenAt = null;
const schedule = () => {
    clearInterval(timer);
    timer = null;
    const visible = document.visibilityState === 'visible';
    hiddenAt = visible ? null : hiddenAt ?? Date.now();
    const next = () => pollDelay({ visible, notify: notifyOn(), hiddenFor: visible ? 0 : Date.now() - hiddenAt });
    const delay = next();
    if (visible) refresh();
    if (delay === null) return;
    timer = setInterval(() => {
        if (next() === null) clearInterval(timer);
        else refresh();
    }, delay);
};

document.addEventListener('visibilitychange', () => {
    renderSwitches(); // 端末の設定で許可を変えて戻ってきたときのため
    schedule();
});
window.addEventListener('online', schedule);
window.addEventListener('storage', (event) => { if (event.key === 'asobiba.settings') renderSwitches(); });
renderSwitches();
if (notifyOn()) worker().catch(() => {});
schedule();
