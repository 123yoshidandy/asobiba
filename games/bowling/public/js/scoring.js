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

// ---- キャンドルピン：1 フレーム 3 投。10 本倒したフレームは、そこで終わる ----
//   ストライク：1 投目で 10 本。次の 2 投を足す／スペア：2 投で 10 本。次の 1 投を足す／3 投目で 10 本は、10 点だけ
//   10 フレーム目は、いつも 3 投（10 本倒したら立て直す）

export const CANDLE_BALLS = 3;

// 次の 1 投の局面。progress と同じ形に、rackBall（今立っているピンへの何投目か）を足す
export function candleProgress(rolls) {
    let i = 0;
    for (let frame = 0; frame < FRAMES - 1; frame++) {
        let sum = 0;
        let n = 0;
        while (n < CANDLE_BALLS && sum < PINS && i < rolls.length) { sum += rolls[i++]; n++; }
        if (n < CANDLE_BALLS && sum < PINS) return { frame, roll: n, rackBall: n, fresh: n === 0, remaining: PINS - sum, done: false };
    }
    const r = rolls.slice(i);
    const last = FRAMES - 1;
    if (r.length >= CANDLE_BALLS) return { frame: last, roll: 0, rackBall: 0, fresh: false, remaining: 0, done: true };
    let sum = 0;
    let rackBall = 0;
    for (const pins of r) {
        sum += pins;
        rackBall++;
        if (sum === PINS) { sum = 0; rackBall = 0; }
    }
    return { frame: last, roll: r.length, rackBall, fresh: rackBall === 0, remaining: PINS - sum, done: false };
}

export function scoreCandleGame(rolls) {
    const frames = [];
    let i = 0;
    let running = 0;
    let known = true;
    for (let frame = 0; frame < FRAMES; frame++) {
        const tenth = frame === FRAMES - 1;
        const own = [];
        let sum = 0;
        while (own.length < CANDLE_BALLS && i + own.length < rolls.length && (tenth || sum < PINS)) {
            sum += rolls[i + own.length];
            own.push(rolls[i + own.length]);
        }
        let score = null;
        if (tenth) {
            if (own.length === CANDLE_BALLS) score = sum;
        } else if (sum === PINS) {
            const extra = CANDLE_BALLS - own.length; // ストライクは 2 投、スペアは 1 投
            const bonus = rolls.slice(i + own.length, i + own.length + extra);
            if (bonus.length === extra) score = bonus.reduce((a, b) => a + b, PINS);
        } else if (own.length === CANDLE_BALLS) {
            score = sum;
        }
        if (score === null) known = false;
        if (known) running += score;
        frames.push({ rolls: own, marks: candleMarks(own), score, total: known ? running : null });
        i += own.length;
    }
    const total = [...frames].reverse().find(f => f.total !== null)?.total ?? 0;
    return { frames, total, complete: candleProgress(rolls).done };
}

function candleMarks(own) {
    let left = PINS;
    let ball = 0;
    return own.map((pins) => {
        const mark = pins === left && ball === 0 ? 'X' : pins === left && ball === 1 ? '/' : pins === 0 ? '-' : String(pins);
        left -= pins;
        ball++;
        if (left === 0) { left = PINS; ball = 0; }
        return mark;
    });
}

// ---- ナインピン：1 フレーム 2 投。9 本倒したら終わり。赤いピンだけを残したら 12 点（ボーナスの加算はない） ----
//   rolls は 1 投ごとの点（赤だけを残した投は、そのフレームが 12 点になる分）

export const NINE_PINS = 9;
export const RED_SCORE = 12;

export function nineProgress(rolls) {
    let i = 0;
    for (let frame = 0; frame < FRAMES; frame++) {
        if (i >= rolls.length) return { frame, roll: 0, rackBall: 0, fresh: true, remaining: NINE_PINS, done: false };
        if (rolls[i] >= NINE_PINS) { i += 1; continue; }
        if (i + 1 >= rolls.length) return { frame, roll: 1, rackBall: 1, fresh: false, remaining: NINE_PINS - rolls[i], done: false };
        i += 2;
    }
    return { frame: FRAMES - 1, roll: 0, rackBall: 0, fresh: false, remaining: 0, done: true };
}

export function scoreNineGame(rolls) {
    let i = 0;
    let total = 0;
    const frames = Array.from({ length: FRAMES }, () => {
        if (i >= rolls.length) return { rolls: [], marks: [], score: null, total: null };
        const own = rolls.slice(i, i + (rolls[i] >= NINE_PINS ? 1 : 2));
        i += own.length;
        const sum = own.reduce((a, b) => a + b, 0);
        const marks = own.map((n, k) => {
            const upTo = own.slice(0, k + 1).reduce((a, b) => a + b, 0);
            if (upTo === RED_SCORE) return String(RED_SCORE);
            if (upTo === NINE_PINS && n > 0) return k === 0 ? 'X' : '/';
            return n === 0 ? '-' : String(n);
        });
        const known = own.length === 2 || sum >= NINE_PINS;
        if (known) total += sum;
        return { rolls: own, marks, score: known ? sum : null, total: known ? total : null };
    });
    return { frames, total, complete: nineProgress(rolls).done };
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
