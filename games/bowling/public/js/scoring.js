/**
 * ボウリングのスコアの計算（10 フレーム制）
 * 入力は、1 人の投球ごとの倒したピンの数の並び（rolls）。DOM にも乱数にも触れない
 *
 *   ストライク：1 投目で 10 本。次の 2 投の合計を足す
 *   スペア：2 投で 10 本。次の 1 投を足す
 *   10 フレーム目：ストライクかスペアなら、3 投まで投げる（ピンは立て直す）
 */

export const FRAMES = 10;
export const PINS = 10;

/**
 * 次の 1 投の局面（rolls が今までの投球）
 * { frame（0〜9）, roll（フレームの何投目か、0 から）, fresh（ピンを 10 本立てるか）, remaining（立っている本数）, done（全フレーム終了） }
 */
export function progress(rolls) {
    let i = 0;
    for (let frame = 0; frame < FRAMES - 1; frame++) {
        if (i >= rolls.length) return { frame, roll: 0, fresh: true, remaining: PINS, done: false };
        if (rolls[i] === PINS) {
            i += 1;
            continue;
        }
        if (i + 1 >= rolls.length) return { frame, roll: 1, fresh: false, remaining: PINS - rolls[i], done: false };
        i += 2;
    }
    // 10 フレーム目
    const r = rolls.slice(i);
    const last = FRAMES - 1;
    if (r.length === 0) return { frame: last, roll: 0, fresh: true, remaining: PINS, done: false };
    if (r.length === 1) {
        return r[0] === PINS
            ? { frame: last, roll: 1, fresh: true, remaining: PINS, done: false }
            : { frame: last, roll: 1, fresh: false, remaining: PINS - r[0], done: false };
    }
    if (r.length === 2) {
        if (r[0] === PINS) {
            return r[1] === PINS
                ? { frame: last, roll: 2, fresh: true, remaining: PINS, done: false }
                : { frame: last, roll: 2, fresh: false, remaining: PINS - r[1], done: false };
        }
        if (r[0] + r[1] === PINS) return { frame: last, roll: 2, fresh: true, remaining: PINS, done: false };
    }
    return { frame: last, roll: 0, fresh: false, remaining: 0, done: true };
}

/**
 * フレームごとの結果
 * 返り値：{ frames: [{ rolls, marks, score, total }], total, complete }
 *   rolls：そのフレームの投球、marks：表の記号（'X'・'/'・'-'・数字）、
 *   score：そのフレームの得点（ボーナスが決まるまで null）、total：そこまでの合計（決まるまで null）
 */
export function scoreGame(rolls) {
    const frames = [];
    let i = 0;
    let running = 0;
    let known = true;
    for (let frame = 0; frame < FRAMES; frame++) {
        let own;
        if (frame < FRAMES - 1) {
            if (i >= rolls.length) { own = []; } else if (rolls[i] === PINS) { own = [rolls[i]]; } else { own = rolls.slice(i, i + 2); }
        } else {
            own = rolls.slice(i, i + 3);
        }
        let score = null;
        if (own.length) {
            const sum = own.reduce((a, b) => a + b, 0);
            if (frame < FRAMES - 1) {
                if (own[0] === PINS) {
                    const bonus = rolls.slice(i + 1, i + 3);
                    if (bonus.length === 2) score = PINS + bonus[0] + bonus[1];
                } else if (own.length === 2) {
                    if (sum === PINS) {
                        if (i + 2 < rolls.length) score = PINS + rolls[i + 2];
                    } else {
                        score = sum;
                    }
                }
            } else {
                const need = own[0] === PINS || own[0] + (own[1] ?? 0) === PINS ? 3 : 2;
                if (own.length >= need) score = sum;
            }
        }
        if (score === null) known = false;
        if (known) running += score;
        frames.push({ rolls: own, marks: marksOf(own, frame === FRAMES - 1), score, total: known ? running : null });
        i += own.length;
    }
    const complete = progress(rolls).done;
    // 合計：決まっている最後のフレームの合計
    const total = [...frames].reverse().find(f => f.total !== null)?.total ?? 0;
    return { frames, total, complete };
}

// ---- 1投勝負：1 回に 1 投。倒した本数が得点で、置かれたピンを全部倒したら加点 ----

export const CLEAR_BONUS = 5;

export function patternProgress(rolls) {
    const done = rolls.length >= FRAMES;
    return { frame: done ? FRAMES - 1 : rolls.length, roll: 0, fresh: !done, done };
}

// rolls：倒した本数の列、sizes：回ごとに置いたピンの数。返り値は scoreGame と同じ形
export function scorePatternGame(rolls, sizes) {
    let total = 0;
    const frames = Array.from({ length: FRAMES }, (_, i) => {
        if (i >= rolls.length) return { rolls: [], marks: [], score: null, total: null };
        const pins = rolls[i];
        const clear = pins === sizes[i];
        const score = pins + (clear ? CLEAR_BONUS : 0);
        total += score;
        const mark = clear ? (pins === PINS ? 'X' : '/') : pins === 0 ? '-' : String(pins);
        return { rolls: [pins], marks: [mark], score, total };
    });
    return { frames, total, complete: rolls.length >= FRAMES };
}

// 表に書く記号（X ストライク・/ スペア・- 0 本）。left：その投の前に立っていた本数、fresh：10 本立てたあとの 1 投目か
export function marksOf(own, tenth = false) {
    const marks = [];
    let left = PINS;
    let fresh = true;
    for (const pins of own) {
        if (pins === left) marks.push(fresh ? 'X' : '/');
        else marks.push(pins === 0 ? '-' : String(pins));
        left -= pins;
        fresh = false;
        if (tenth && left === 0) { left = PINS; fresh = true; } // 10 フレーム目は、倒しきったらピンを立て直す
    }
    return marks;
}
