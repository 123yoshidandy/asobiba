// packages/puzzle-kit 0.10.0 からコピーしたファイル。ここでは直さず、packages/puzzle-kit で直してから同期する
/**
 * シード付きの乱数
 * 同じシードからは同じ順で同じ値が出るので、操作の記録からゲームを再現できる
 */

// 0以上2^32未満のランダムなシード
export const createSeed = () => Math.floor(Math.random() * 2 ** 32);

// mulberry32 の1歩。進めたあとの状態（32ビットの整数）から、値を作る
const STEP = 0x6D2B79F5;
function mix(state) {
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

// 状態を数で持つ形（盤面の状態に持たせて、複製・保存するときに使う）。[0, 1) の乱数と、次の状態を返す
export function nextRandom(state) {
    const next = (state + STEP) >>> 0;
    return { value: mix(next), state: next };
}

// [0, 1) の乱数を返す関数を作る（mulberry32）
export function createRandom(seed) {
    let state = seed >>> 0;
    return () => {
        state = (state + STEP) >>> 0;
        return mix(state);
    };
}

// 0以上 n 未満の整数
export const randomInt = (random, n) => Math.floor(random() * n);

// 文字列から32ビットの整数を作る（FNV-1a。UTF-16 の符号単位ごと）。日付からのシードや、局面の見分けに使う
export function hashSeed(text) {
    let hash = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
        hash ^= text.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193);
    }
    return hash >>> 0;
}

// 配列をその場でシャッフルする（Fisher-Yates）
export function shuffle(array, random) {
    for (let i = array.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [array[i], array[j]] = [array[j], array[i]];
    }
    return array;
}
