// 入口のページの設定（画面を持たない部分）。ブラウザと node のテストの両方で読む
// 保存はすべて localStorage。ログインしていなくても使える。使えない環境（プライベートモードなど）でも、投げずに既定のまま動く
//   asobiba.settings     { version: 1, shelves: { resume, recent, frequent, similar }, rememberFilters, roomSound, roomNotify, cardInfo }（JSON）。横並びの欄を出すか、絞り込み・並び替えの最終状態を覚えるか、部屋ができたら音・通知で知らせるか、札に人数と時間を出すか
//   asobiba.default-sound  'on' | 'off'。サウンドの初期値。各ゲームの音のエンジン（packages/sound の engine.js）が、
//                          そのゲームの保存（storageKey）がまだないときだけ読む。同じ origin の localStorage なので、ゲーム側の変更は要らない
//                          （キーの名前は engine.js の DEFAULT_KEY と同じにする）
//   asobiba.volume-bgm・asobiba.volume-effects  'small' | 'medium' | 'large'。BGM と効果音の大きさ（medium が今までの大きさ）。
//                          各ゲームの音のエンジンが開いたときに読む（キーの名前は engine.js の VOLUME_KEYS と同じにする）

export const SETTINGS_KEY = 'asobiba.settings';
export const SOUND_DEFAULT_KEY = 'asobiba.default-sound';
export const BGM_VOLUME_KEY = 'asobiba.volume-bgm';
export const EFFECTS_VOLUME_KEY = 'asobiba.volume-effects';
export const SETTINGS_VERSION = 1;

// 一覧の上の横並びの欄（build-site.mjs の section の id と同じ）
export const SHELVES = [
    { id: 'resume', label: '途中のゲーム' },
    { id: 'recent', label: '最近遊んだゲーム' },
    { id: 'frequent', label: 'よく遊んでいるゲーム' },
    { id: 'similar', label: '最近のゲームに似たゲーム' }
];

export const SOUND_DEFAULTS = ['on', 'off'];
export const SOUND_VOLUMES = [
    { id: 'small', label: '小' },
    { id: 'medium', label: '中' },
    { id: 'large', label: '大' }
];
const volumeOr = (value) => (SOUND_VOLUMES.some(({ id }) => id === value) ? value : 'medium');

export const DEFAULT_SETTINGS = Object.freeze({
    shelves: Object.freeze({ resume: true, recent: true, frequent: true, similar: true }),
    soundDefault: 'on',
    bgmVolume: 'medium',
    effectsVolume: 'medium',
    rememberFilters: true,
    roomSound: false,
    roomNotify: false,
    cardInfo: true
});

// 読んだ値を、使える形にそろえる（知らない値・壊れた値は既定に戻す）
export const normalizeSettings = (value) => {
    const shelves = value?.shelves;
    return {
        shelves: Object.fromEntries(SHELVES.map(({ id }) => [id, typeof shelves?.[id] === 'boolean' ? shelves[id] : DEFAULT_SETTINGS.shelves[id]])),
        soundDefault: SOUND_DEFAULTS.includes(value?.soundDefault) ? value.soundDefault : DEFAULT_SETTINGS.soundDefault,
        bgmVolume: volumeOr(value?.bgmVolume),
        effectsVolume: volumeOr(value?.effectsVolume),
        rememberFilters: typeof value?.rememberFilters === 'boolean' ? value.rememberFilters : DEFAULT_SETTINGS.rememberFilters,
        roomSound: value?.roomSound === true,
        roomNotify: value?.roomNotify === true,
        cardInfo: typeof value?.cardInfo === 'boolean' ? value.cardInfo : DEFAULT_SETTINGS.cardInfo
    };
};

// storage は localStorage の形（なくてもよい）
export function createSettings({ storage } = {}) {
    const listeners = new Set();
    const get = () => {
        let shelves = null;
        let soundDefault = null;
        let rememberFilters = null;
        let bgmVolume = null;
        let effectsVolume = null;
        let roomSound = null;
        let roomNotify = null;
        let cardInfo = null;
        try {
            const saved = JSON.parse(storage?.getItem(SETTINGS_KEY) ?? 'null');
            shelves = saved?.shelves ?? null;
            rememberFilters = saved?.rememberFilters ?? null;
            roomSound = saved?.roomSound ?? null;
            roomNotify = saved?.roomNotify ?? null;
            cardInfo = saved?.cardInfo ?? null;
        } catch {
            // 壊れていれば既定
        }
        try {
            soundDefault = storage?.getItem(SOUND_DEFAULT_KEY) ?? null;
            bgmVolume = storage?.getItem(BGM_VOLUME_KEY) ?? null;
            effectsVolume = storage?.getItem(EFFECTS_VOLUME_KEY) ?? null;
        } catch {
            // 読めなければ既定
        }
        return normalizeSettings({ shelves, soundDefault, bgmVolume, effectsVolume, rememberFilters, roomSound, roomNotify, cardInfo });
    };
    return {
        get,
        // 一部だけ変える（{ shelves: { recent: false } }・{ soundDefault: 'off' }・{ bgmVolume: 'small' }・{ rememberFilters: false }）。変えたあとの全体を返す
        set(patch = {}) {
            const next = normalizeSettings({
                shelves: { ...get().shelves, ...patch.shelves },
                soundDefault: patch.soundDefault ?? get().soundDefault,
                bgmVolume: patch.bgmVolume ?? get().bgmVolume,
                effectsVolume: patch.effectsVolume ?? get().effectsVolume,
                rememberFilters: patch.rememberFilters ?? get().rememberFilters,
                roomSound: patch.roomSound ?? get().roomSound,
                roomNotify: patch.roomNotify ?? get().roomNotify,
                cardInfo: patch.cardInfo ?? get().cardInfo
            });
            try {
                storage?.setItem(SETTINGS_KEY, JSON.stringify({ version: SETTINGS_VERSION, shelves: next.shelves, rememberFilters: next.rememberFilters, roomSound: next.roomSound, roomNotify: next.roomNotify, cardInfo: next.cardInfo }));
                storage?.setItem(SOUND_DEFAULT_KEY, next.soundDefault);
                storage?.setItem(BGM_VOLUME_KEY, next.bgmVolume);
                storage?.setItem(EFFECTS_VOLUME_KEY, next.effectsVolume);
            } catch {
                // 保存できなくても、このページを開いている間は、呼ぶ側が表示を切り替えられる
            }
            listeners.forEach((listener) => listener(next));
            return next;
        },
        subscribe(listener) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        }
    };
}

// 保存できない環境でも、このページの間は設定が効くよう、メモリに持つ保存先に替える（localStorage が使えないときの代わり）
export const memoryStorage = () => {
    const data = new Map();
    return {
        getItem: (key) => (data.has(key) ? data.get(key) : null),
        setItem: (key, value) => { data.set(key, String(value)); }
    };
};

// ブラウザで、page.js と settings.js が同じ設定を見るための共有の1つ。localStorage が使えなければ、メモリに持つ
let shared = null;
export const sharedSettings = () => {
    if (!shared) {
        let storage = null;
        try {
            storage = globalThis.localStorage ?? null;
        } catch {
            storage = null;
        }
        shared = createSettings({ storage: storage ?? memoryStorage() });
    }
    return shared;
};

// ===== 名前を変える（記録を引き継ぐ。POST /rename） =====
// 画面を持たない部分（settings.js が呼ぶ）。fetch・待ち行列などは引数で渡す（node のテストで差し替える）

export const RENAME_MAX_CALLS = 30; // done: true が返るまで呼び直す回数の上限（履歴の付け替えは1回に数千件）

// 失敗の理由（日本語の短い文）。status は HTTP の状態、0 はつながらなかったとき
export const renameErrorMessage = (status, serverMessage = '') => {
    if (status === 409) return 'その名前には、もう記録があります。別の名前にしてください';
    if (status === 429) return '今日は名前を変えられる回数の上限です。あしたまたお試しください';
    if (status === 400) return serverMessage || 'その名前は使えません';
    return '名前を変えられませんでした。つながってから、もう一度お試しください';
};

// 記録を新しい名前へ移す。{ ok: true, name, moved } か { ok: false, message }
//   from：いまのログイン名、to：新しい名前（どちらも揃えたもの）、url：記録のサーバー、fetchImpl、
//   flush()：未送信の結果を送る、pending()：まだ送れていない結果の一覧
// 未送信の結果が旧名のまま届くと、旧名の記録が作り直されるので、先に送り切る（残るなら断る）
export async function renameAccount({ from, to, url, fetchImpl, flush, pending }) {
    if (!url || typeof fetchImpl !== 'function') return { ok: false, message: '記録のサーバーがまだ用意されていません' };
    if (!to) return { ok: false, message: '新しい名前を入れてください' };
    if (to === from) return { ok: false, message: 'いまの名前と同じです' };
    await flush();
    if (pending().length > 0) return { ok: false, message: '送れていない結果があります。つながってから、もう一度お試しください' };
    let result = null;
    for (let call = 0; call < RENAME_MAX_CALLS; call++) {
        let response;
        try {
            response = await fetchImpl(`${url}/rename`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ from, to }) });
        } catch {
            response = null;
        }
        if (!response) return { ok: false, message: call === 0 ? renameErrorMessage(0) : '記録を移している途中でつながらなくなりました。もう一度押すと、続きから進みます' };
        if (!response.ok) {
            let serverMessage = '';
            try {
                serverMessage = (await response.json())?.error ?? '';
            } catch {
                // 本文が読めなくてもよい
            }
            const message = renameErrorMessage(response.status, serverMessage);
            return { ok: false, message: call === 0 ? message : `記録を移している途中です。${message}（もう一度押すと、続きから進みます）` };
        }
        try {
            result = await response.json();
        } catch {
            return { ok: false, message: renameErrorMessage(0) };
        }
        if (result?.done !== false) return { ok: true, name: typeof result?.name === 'string' && result.name ? result.name : to, moved: result?.moved !== false };
    }
    return { ok: false, message: '記録が多いため、まだ移し終わっていません。もう一度押すと、続きから進みます' };
}
