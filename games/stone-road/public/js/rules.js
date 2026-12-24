/**
 * 石の道の決まり（DOM に依存しない）
 *
 * マスは 左上 0 から右下へ。stacks[i] は下から上へ並んだ石の文字列
 * 小文字は黒（色1・先手）、大文字は白（色2）。f：寝た石、s：立てた石、c：かしら石
 * reserve[色-1] = [ふつうの石の残り, かしら石の残り]
 */

export const COLOR_NAME = { 1: '黒', 2: '白' };
export const SIZE_CHOICES = [5, 6];
export const SUPPLY = { 5: [21, 1], 6: [30, 1] };
export const KINDS = ['F', 'S', 'C'];
export const KIND_NAMES = { F: '寝石', S: '立石', C: 'かしら石' };
export const MAX_TURNS = 400;
export const COMMAND_FIELDS = { place: ['kind', 'at'], move: ['from', 'dir', 'drops'] };
export const REASON_TEXT = { road: '道がつながりました', flats: '石が尽きたか盤が埋まったので、上に見えている寝石の数で決めました', timeout: '時間切れです', repeat: '同じ局面が3回出ました', limit: '400番で決着がつきませんでした' };
export const REASON_LOG = { road: '道がつながった', flats: '寝石の数', timeout: '時間切れ', repeat: '同じ局面が3回出た', limit: `${MAX_TURNS}番続いた` };
export const LEVELS = {
    easy: { depth: 1, noise: 0 },
    normal: { depth: 1, noise: 45 },
    strong: { depth: 2, maxDepth: 3, nodeLimit: 9000, noise: 2 }
};
export const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
export const DIR_NAMES = ['上', '右', '下', '左'];

export const sizeOf = (value) => (SIZE_CHOICES.includes(Number(value)) ? Number(value) : 5);
export const cellName = (i, size) => `${'abcdef'[i % size]}${size - Math.floor(i / size)}`;
export const ownerOf = (piece) => (!piece ? 0 : piece === piece.toLowerCase() ? 1 : 2);
export const kindOf = (piece) => piece.toUpperCase();
export const pieceFor = (color, kind) => (color === 1 ? kind.toLowerCase() : kind);
export const topOf = (stack) => stack.charAt(stack.length - 1);

export function neighbor(i, dir, size) {
    const x = (i % size) + DIRS[dir][0];
    const y = Math.floor(i / size) + DIRS[dir][1];
    return x < 0 || y < 0 || x >= size || y >= size ? -1 : y * size + x;
}

export function createState(size = 5) {
    const n = sizeOf(size);
    return { size: n, stacks: Array(n * n).fill(''), reserve: [SUPPLY[n].slice(), SUPPLY[n].slice()], turn: 1, moves: 0, winner: 0, reason: null };
}

// 最初の1手ずつは、相手の寝石を置く
export const isOpening = (state) => state.moves < 2;

// next の石が、下の石の上に乗れるか。alone：手に残るのがその1つだけ
export function canEnter(stack, carried, alone) {
    const top = topOf(stack);
    if (!top || kindOf(top) === 'F') return true;
    return kindOf(top) === 'S' && alone && kindOf(topOf(carried)) === 'C';
}

// 手に持った石（下から順の文字列）を、dir の向きに落としていく組み合わせを全部
function dropWays(state, from, dir, carried, drops, out) {
    const to = neighbor(from, dir, state.size);
    if (to < 0) return;
    const stack = state.stacks[to];
    if (!canEnter(stack, carried, carried.length === 1)) return;
    if (!stack || kindOf(topOf(stack)) === 'F') {
        out.push([...drops, carried.length]);
        for (let n = 1; n < carried.length; n++) dropWays(state, to, dir, carried.slice(n), [...drops, n], out);
    } else {
        out.push([...drops, 1]); // 立石を倒す
    }
}

export function legalCommands(state) {
    const list = [];
    if (state.winner) return list;
    const { turn, size, stacks } = state;
    const opening = isOpening(state);
    const reserve = state.reserve[opening ? 2 - turn : turn - 1];
    for (let at = 0; at < stacks.length; at++) {
        if (stacks[at]) continue;
        if (reserve[0]) {
            list.push({ type: 'place', kind: 'F', at });
            if (!opening) list.push({ type: 'place', kind: 'S', at });
        }
        if (!opening && reserve[1]) list.push({ type: 'place', kind: 'C', at });
    }
    if (opening) return list;
    for (let from = 0; from < stacks.length; from++) {
        const stack = stacks[from];
        if (ownerOf(topOf(stack)) !== turn) continue;
        for (let count = 1; count <= Math.min(stack.length, size); count++) {
            const carried = stack.slice(stack.length - count);
            for (let dir = 0; dir < 4; dir++) {
                const out = [];
                dropWays(state, from, dir, carried, [], out);
                for (const drops of out) list.push({ type: 'move', from, dir, drops });
            }
        }
    }
    return list;
}

const sameValue = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function commandError(state, command) {
    const fields = COMMAND_FIELDS[command.type];
    const same = legalCommands(state).some(c => c.type === command.type && fields.every(k => sameValue(c[k], command[k])));
    return same ? null : 'その手は打てません';
}

// 動かしたあとの盤。drops が途中まででも、落とした分まで進めて見せる（hand は手に残る石）
export function carry(stacks, size, from, dir, count, drops) {
    const next = stacks.slice();
    let hand = next[from].slice(next[from].length - count);
    next[from] = next[from].slice(0, next[from].length - count);
    let at = from;
    for (const n of drops) {
        at = neighbor(at, dir, size);
        const top = topOf(next[at]);
        if (top && kindOf(top) === 'S') next[at] = next[at].slice(0, -1) + pieceFor(ownerOf(top), 'F');
        next[at] += hand.slice(0, n);
        hand = hand.slice(n);
    }
    return { stacks: next, hand, at };
}

// 道になる石（寝石とかしら石）
export const roadAt = (state, i, color) => {
    const top = topOf(state.stacks[i]);
    return Boolean(top) && ownerOf(top) === color && kindOf(top) !== 'S';
};

// color の道。端から向かいの端へつながっていれば、そのマスの一覧。なければ null
export function findRoad(state, color) {
    const { size } = state;
    for (const axis of [0, 1]) {
        const prev = new Map();
        const queue = [];
        for (let k = 0; k < size; k++) {
            const i = axis === 0 ? k * size : k;
            if (roadAt(state, i, color)) {
                prev.set(i, -1);
                queue.push(i);
            }
        }
        for (let head = 0; head < queue.length; head++) {
            const i = queue[head];
            if ((axis === 0 ? i % size : Math.floor(i / size)) === size - 1) {
                const path = [];
                for (let p = i; p >= 0; p = prev.get(p)) path.push(p);
                return path;
            }
            for (let dir = 0; dir < 4; dir++) {
                const j = neighbor(i, dir, size);
                if (j >= 0 && !prev.has(j) && roadAt(state, j, color)) {
                    prev.set(j, i);
                    queue.push(j);
                }
            }
        }
    }
    return null;
}

export const flatCounts = (state) => state.stacks.reduce((counts, stack) => {
    const top = topOf(stack);
    if (top && kindOf(top) === 'F') counts[ownerOf(top) - 1]++;
    return counts;
}, [0, 0]);

export function applyTo(state, command) {
    const { turn, size } = state;
    const next = { ...state, reserve: [state.reserve[0].slice(), state.reserve[1].slice()], moves: state.moves + 1 };
    if (command.type === 'place') {
        const color = isOpening(state) ? 3 - turn : turn;
        next.stacks = state.stacks.slice();
        next.stacks[command.at] = pieceFor(color, command.kind);
        next.reserve[color - 1][command.kind === 'C' ? 1 : 0]--;
    } else {
        const count = command.drops.reduce((a, b) => a + b, 0);
        next.stacks = carry(state.stacks, size, command.from, command.dir, count, command.drops).stacks;
    }
    // 道：両者の道ができたら、手を打った側の勝ち
    for (const color of [turn, 3 - turn]) {
        if (findRoad(next, color)) {
            next.winner = color;
            next.reason = 'road';
            return next;
        }
    }
    if (next.stacks.every(Boolean) || next.reserve.some(r => r[0] + r[1] === 0)) {
        const [a, b] = flatCounts(next);
        next.winner = a > b ? 1 : b > a ? 2 : 3;
        next.reason = 'flats';
        return next;
    }
    next.turn = 3 - turn;
    return next;
}

export const stepOf = () => 'play';
export const positionKey = (state) => `${state.stacks.join(',')}|${state.turn}`;
export const viewOf = (state) => structuredClone(state);

export function describe(state, command) {
    const { size } = state;
    if (command.type === 'place') return `${isOpening(state) ? '相手の' : ''}${KIND_NAMES[command.kind]}を ${cellName(command.at, size)} に置いた`;
    const count = command.drops.reduce((a, b) => a + b, 0);
    return `${cellName(command.from, size)} から${count}個を${DIR_NAMES[command.dir]}へ（${command.drops.join('・')}）`;
}

// 道をつなぐのに、あといくつ石が要るか（自分の道の石は0、空きは1、相手の寝石は2。相手の立石・かしら石は通れない）
function roadDistance(state, color) {
    const { size, stacks } = state;
    const cost = stacks.map((stack) => {
        const top = topOf(stack);
        if (!top) return 2;
        if (ownerOf(top) === color) return kindOf(top) === 'S' ? 3 : 0;
        return kindOf(top) === 'F' ? 4 : 9;
    });
    let best = 99;
    for (const axis of [0, 1]) {
        const dist = Array(size * size).fill(99);
        const done = Array(size * size).fill(false);
        for (let k = 0; k < size; k++) {
            const i = axis === 0 ? k * size : k;
            dist[i] = cost[i];
        }
        for (;;) {
            let at = -1;
            for (let i = 0; i < dist.length; i++) if (!done[i] && dist[i] < 99 && (at < 0 || dist[i] < dist[at])) at = i;
            if (at < 0) break;
            done[at] = true;
            if ((axis === 0 ? at % size : Math.floor(at / size)) === size - 1) {
                best = Math.min(best, dist[at]);
                break;
            }
            for (let dir = 0; dir < 4; dir++) {
                const j = neighbor(at, dir, size);
                if (j >= 0 && dist[at] + cost[j] < dist[j]) dist[j] = dist[at] + cost[j];
            }
        }
    }
    return best;
}

// color から見た局面の点：道の近さ、上に見える寝石の数、重ねた石の支配
export function evaluate(state, color) {
    const flats = flatCounts(state);
    let score = (roadDistance(state, 3 - color) - roadDistance(state, color)) * 14 + (flats[color - 1] - flats[2 - color]) * 22;
    for (const stack of state.stacks) {
        if (stack.length < 2) continue;
        const owner = ownerOf(topOf(stack));
        let held = 0;
        for (const piece of stack) if (ownerOf(piece) === owner) held++;
        score += (owner === color ? 1 : -1) * held * 4;
    }
    // かしら石は手元に持ちすぎない
    score += (state.reserve[2 - color][1] - state.reserve[color - 1][1]) * 8;
    return state.turn === color ? score + 10 : score - 10;
}
