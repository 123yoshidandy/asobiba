// packages/storage 1.0.0 からコピーしたファイル。ここでは直さず、packages/storage で直してから同期する
/**
 * localStorage の読み書き（使えない環境でも落ちない小さな関数）。
 * プライベートモード・容量いっぱい・保存の禁止などで localStorage が例外を投げても、壊れた JSON が入っていても、
 * 例外を外に出さず、保存されていないものとして動く（保存できなくても遊べる）。
 *
 * 保存の名前（キー）は、呼ぶ側が決める。保存済みの値が読めなくなるので、既存のゲームでは変えない。
 */

// localStorage を取り出す（アクセスするだけで例外になる環境もあるので、呼ぶたびに try の中で見る）
const storage = () => globalThis.localStorage;

// JSON を読む。キーがない・JSON が壊れている・localStorage が使えないときは fallback（既定は null）
export function loadJson(key, fallback = null) {
    try {
        const raw = storage().getItem(key);
        return raw === null ? fallback : JSON.parse(raw);
    } catch {
        return fallback;
    }
}

// JSON にして書く。書けたら true、書けなかったら false（例外は出さない）
export function saveJson(key, value) {
    try {
        storage().setItem(key, JSON.stringify(value));
        return true;
    } catch {
        return false;
    }
}

// 文字列のまま読む。キーがない・使えないときは fallback
export function loadText(key, fallback = null) {
    try {
        const raw = storage().getItem(key);
        return raw === null ? fallback : raw;
    } catch {
        return fallback;
    }
}

// 文字列のまま書く（String に直さない）。書けたら true
export function saveText(key, value) {
    try {
        storage().setItem(key, value);
        return true;
    } catch {
        return false;
    }
}

// 消す。消せたら true（キーがなくても true）、使えなければ false
export function removeItem(key) {
    try {
        storage().removeItem(key);
        return true;
    } catch {
        return false;
    }
}
