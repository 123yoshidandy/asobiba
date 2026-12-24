/**
 * コースと、角・後ろに付くときの決まり（進行は game.js）。DOM に依存しない
 * 位置は、スタートからの通算のマス数（progress）。1周は LAP マス
 * 角の { at, limit } は、1周の中の at マス目に入る手前の線。at より前から at 以降へ進むと通ったことになる
 */

export const LAP = 48;
export const TRACKS = {
    port: { name: '港町', corners: [{ at: 11, limit: 5 }, { at: 25, limit: 7 }, { at: 39, limit: 4 }] },
    plateau: { name: '高原', corners: [{ at: 14, limit: 7 }, { at: 30, limit: 6 }, { at: 42, limit: 5 }] },
    valley: { name: '渓谷', corners: [{ at: 9, limit: 4 }, { at: 19, limit: 6 }, { at: 31, limit: 3 }, { at: 40, limit: 6 }] }
};

// from から speed マス進むときに通る角（通る順）
export function cornersCrossed(track, from, speed) {
    const list = [];
    for (let lap = Math.floor(from / LAP); lap * LAP <= from + speed; lap++) {
        for (const c of TRACKS[track].corners) {
            const line = lap * LAP + c.at;
            if (line > from && line <= from + speed) list.push({ line, limit: c.limit });
        }
    }
    return list;
}

// 次の角までのマス数と限り
export function nextCorner(track, from) {
    const [first] = cornersCrossed(track, from, LAP);
    return { distance: first.line - from, limit: first.limit };
}

// 速さ speed で進んだ結果。engine はエンジンの熱の残り
export function drive(track, from, speed, engine) {
    let cost = 0;
    for (const { line, limit } of cornersCrossed(track, from, speed)) {
        const over = speed - limit;
        if (over <= 0) continue;
        if (cost + over > engine) return { to: line - 1, cost: engine, spin: true };
        cost += over;
    }
    return { to: from + speed, cost, spin: false };
}

// 後ろに付けるか（others は、ほかの車の位置）。角で熱が要るときは付かない
export function slipFrom(track, at, speed, others) {
    if (speed <= 0 || !others.some(p => p === at || p === at + 1)) return 0;
    return cornersCrossed(track, at, 2).some(c => speed > c.limit) ? 0 : 2;
}
