// 入口のページの設定（画面を持たない部分）。ブラウザと node のテストの両方で読む
// 保存はすべて localStorage。ログインしていなくても使える。使えない環境（プライベートモードなど）でも、投げずに既定のまま動く
//   asobiba.settings     { version: 1, shelves: { recent, frequent, unplayed } }（JSON）。横並びの欄を出すか
//   asobiba.default-sound  'on' | 'off'。サウンドの初期値。各ゲームの音のエンジン（packages/sound の engine.js）が、
//                          そのゲームの保存（storageKey）がまだないときだけ読む。同じ origin の localStorage なので、ゲーム側の変更は要らない
//                          （キーの名前は engine.js の DEFAULT_KEY と同じにする）

export const SETTINGS_KEY = 'asobiba.settings';
export const SOUND_DEFAULT_KEY = 'asobiba.default-sound';
export const SETTINGS_VERSION = 1;

// 一覧の上の横並びの欄（build-site.mjs の section の id と同じ）
export const SHELVES = [
    { id: 'recent', label: '最近遊んだゲーム' },
    { id: 'frequent', label: 'よく遊んでいるゲーム' },
    { id: 'unplayed', label: '遊んだことのないゲーム' }
];

export const SOUND_DEFAULTS = ['on', 'off'];

export const DEFAULT_SETTINGS = Object.freeze({
    shelves: Object.freeze({ recent: true, frequent: true, unplayed: true }),
    soundDefault: 'on'
});

// 読んだ値を、使える形にそろえる（知らない値・壊れた値は既定に戻す）
export const normalizeSettings = (value) => {
    const shelves = value?.shelves;
    return {
        shelves: Object.fromEntries(SHELVES.map(({ id }) => [id, typeof shelves?.[id] === 'boolean' ? shelves[id] : DEFAULT_SETTINGS.shelves[id]])),
        soundDefault: SOUND_DEFAULTS.includes(value?.soundDefault) ? value.soundDefault : DEFAULT_SETTINGS.soundDefault
    };
};

// storage は localStorage の形（なくてもよい）
export function createSettings({ storage } = {}) {
    const listeners = new Set();
    const get = () => {
        let shelves = null;
        let soundDefault = null;
        try {
            const saved = JSON.parse(storage?.getItem(SETTINGS_KEY) ?? 'null');
            shelves = saved?.shelves ?? null;
        } catch {
            // 壊れていれば既定
        }
        try {
            soundDefault = storage?.getItem(SOUND_DEFAULT_KEY) ?? null;
        } catch {
            // 読めなければ既定
        }
        return normalizeSettings({ shelves, soundDefault });
    };
    return {
        get,
        // 一部だけ変える（{ shelves: { recent: false } }・{ soundDefault: 'off' }）。変えたあとの全体を返す
        set(patch = {}) {
            const next = normalizeSettings({
                shelves: { ...get().shelves, ...patch.shelves },
                soundDefault: patch.soundDefault ?? get().soundDefault
            });
            try {
                storage?.setItem(SETTINGS_KEY, JSON.stringify({ version: SETTINGS_VERSION, shelves: next.shelves }));
                storage?.setItem(SOUND_DEFAULT_KEY, next.soundDefault);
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
