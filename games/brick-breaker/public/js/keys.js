/**
 * キーボードでパドルを動かす向き（DOM に触れない）
 * 左右のキーを押している間、その向きに動く。両方押しているときは、あとから押した向き。離したら、残っている向きに戻る
 */

export function createKeyDirection() {
    let held = [];   // 押している向き（押した順）
    return {
        press(dir) { if (!held.includes(dir)) held.push(dir); },
        release(dir) { held = held.filter(d => d !== dir); },
        clear() { held = []; },
        get dir() { return held.length ? held[held.length - 1] : 0; }
    };
}

// キーの名前（event.code）から、向きを返す。左右のキーでなければ 0
export function directionOfKey(code) {
    if (code === 'ArrowLeft' || code === 'KeyA') return -1;
    if (code === 'ArrowRight' || code === 'KeyD') return 1;
    return 0;
}
