/**
 * ZÈRTZの決まり（DOM に依存しない）
 * 六角に並んだ37の輪の盤。玉（白0・灰1・黒2）はどちらの手番でも使える共有のもの。取った玉で勝ちを競う
 * 状態は { rings（輪があるか）, marbles（玉の色。なければ -1）, supply, cap, turn（1・2）, chain（続けて飛ぶ玉の場所）, goal }
 */

export const RADIUS = 3;
export const COLOR_NAMES = ['白', '灰', '黒'];
export const DIRS = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
export const GOALS = {
    standard: { supply: [6, 8, 10], need: [4, 5, 6], each: 3 },
    short: { supply: [5, 7, 9], need: [3, 4, 5], each: 2 }
};
export const GOAL_CHOICES = Object.keys(GOALS);
export const MAX_TURNS = 300;
export const REASON_TEXT = { colors: '同じ色の玉を集めました', each: '3色の玉をそろえました', stuck: '置ける所も取れる玉もなくなりました', limit: '手数の上限になりました' };
export const COMMAND_FIELDS = { place: ['color', 'at', 'remove'], jump: ['from', 'to'] };

export const CELLS = [];
for (let r = -RADIUS; r <= RADIUS; r++) {
    for (let q = -RADIUS; q <= RADIUS; q++) {
        if (Math.abs(q + r) <= RADIUS) CELLS.push([q, r]);
    }
}
export const SIZE = CELLS.length;
const indexOf = new Map(CELLS.map(([q, r], i) => [`${q},${r}`, i]));
export const NEIGHBORS = CELLS.map(([q, r]) => DIRS.map(([dq, dr]) => indexOf.get(`${q + dq},${r + dr}`) ?? -1));

export const cellName = (i) => `${'abcdefg'[CELLS[i][0] + RADIUS]}${CELLS[i][1] + RADIUS + 1}`;

export function createState(goal = 'standard') {
    const g = GOALS[goal] ? goal : 'standard';
    return {
        goal: g,
        rings: Array(SIZE).fill(1),
        marbles: Array(SIZE).fill(-1),
        supply: [...GOALS[g].supply],
        cap: [[0, 0, 0], [0, 0, 0]],
        turn: 1,
        chain: -1,
        turns: 0,
        over: false,
        winner: 0,
        reason: null
    };
}

export const cloneState = (s) => ({
    ...s,
    rings: s.rings.slice(),
    marbles: s.marbles.slice(),
    supply: s.supply.slice(),
    cap: [s.cap[0].slice(), s.cap[1].slice()]
});

// 置ける玉の元。場の玉がなくなったら、自分が取った玉を使う
export function stockOf(state, player = state.turn) {
    return state.supply.some(n => n > 0) ? state.supply : state.cap[player - 1];
}

// 横にすべらせて抜ける輪：空いていて、となり合う2方向に輪がない
export function isFree(state, i) {
    if (!state.rings[i] || state.marbles[i] >= 0) return false;
    const n = NEIGHBORS[i];
    for (let d = 0; d < 6; d++) {
        const a = n[d], b = n[(d + 1) % 6];
        if ((a < 0 || !state.rings[a]) && (b < 0 || !state.rings[b])) return true;
    }
    return false;
}

export const freeRings = (state) => {
    const list = [];
    for (let i = 0; i < SIZE; i++) if (isFree(state, i)) list.push(i);
    return list;
};

export function jumpsFrom(state, from) {
    const list = [];
    if (state.marbles[from] < 0) return list;
    for (let d = 0; d < 6; d++) {
        const mid = NEIGHBORS[from][d];
        if (mid < 0 || state.marbles[mid] < 0) continue;
        const to = NEIGHBORS[mid][d];
        if (to >= 0 && state.rings[to] && state.marbles[to] < 0) list.push({ type: 'jump', from, to });
    }
    return list;
}

export function allJumps(state) {
    if (state.chain >= 0) return jumpsFrom(state, state.chain);
    const list = [];
    for (let i = 0; i < SIZE; i++) if (state.marbles[i] >= 0) list.push(...jumpsFrom(state, i));
    return list;
}

export function placements(state) {
    const stock = stockOf(state);
    const free = freeRings(state);
    const list = [];
    for (let color = 0; color < 3; color++) {
        if (!stock[color]) continue;
        for (let at = 0; at < SIZE; at++) {
            if (!state.rings[at] || state.marbles[at] >= 0) continue;
            let any = false;
            for (const remove of free) {
                if (remove === at) continue;
                any = true;
                list.push({ type: 'place', color, at, remove });
            }
            if (!any) list.push({ type: 'place', color, at, remove: -1 });
        }
    }
    return list;
}

// 打てる手。飛べる玉があれば、必ず飛ぶ
export function legalCommands(state) {
    if (state.over) return [];
    const jumps = allJumps(state);
    return jumps.length ? jumps : placements(state);
}

export function commandError(state, command) {
    const jumps = allJumps(state);
    if (command.type === 'jump') {
        return jumps.some(j => j.from === command.from && j.to === command.to) ? null : 'そこへは飛べません';
    }
    if (jumps.length) return '飛べる玉があるので、先に飛び越えて取ります';
    const { color, at, remove } = command;
    if (![0, 1, 2].includes(color) || !stockOf(state)[color]) return 'その色の玉はありません';
    if (!Number.isInteger(at) || !state.rings[at] || state.marbles[at] >= 0) return 'そこには置けません';
    const free = freeRings(state).filter(i => i !== at);
    if (!free.length) return remove === -1 ? null : '抜ける輪はありません';
    return free.includes(remove) ? null : 'その輪は抜けません';
}

// つながった輪のかたまりのうち、全部に玉があるもの（手番の人がもらう）
export function fullGroups(state) {
    const seen = new Uint8Array(SIZE);
    const found = [];
    for (let i = 0; i < SIZE; i++) {
        if (!state.rings[i] || seen[i]) continue;
        const group = [i];
        seen[i] = 1;
        let full = true;
        for (let k = 0; k < group.length; k++) {
            if (state.marbles[group[k]] < 0) full = false;
            for (const n of NEIGHBORS[group[k]]) {
                if (n >= 0 && state.rings[n] && !seen[n]) {
                    seen[n] = 1;
                    group.push(n);
                }
            }
        }
        if (full) found.push(...group);
    }
    return found;
}

export function winReason(cap, goal) {
    const { need, each } = GOALS[goal];
    if (cap.some((n, c) => n >= need[c])) return 'colors';
    return cap.every(n => n >= each) ? 'each' : null;
}

// 手を打った後の状態と、取った玉（[{ at, color }]）。手は合法であること
export function step(before, command) {
    const state = cloneState(before);
    const player = state.turn;
    const cap = state.cap[player - 1];
    const taken = [];
    const take = (at) => {
        const color = state.marbles[at];
        cap[color]++;
        state.marbles[at] = -1;
        taken.push({ at, color });
    };
    let done = true;
    if (command.type === 'jump') {
        const { from, to } = command;
        const mid = NEIGHBORS[from].find((m, d) => m >= 0 && NEIGHBORS[m][d] === to);
        state.marbles[to] = state.marbles[from];
        state.marbles[from] = -1;
        take(mid);
        state.chain = to;
        done = !jumpsFrom(state, to).length;
    } else {
        const stock = stockOf(state);
        stock[command.color]--;
        state.marbles[command.at] = command.color;
        if (command.remove >= 0) state.rings[command.remove] = 0;
        for (const i of fullGroups(state)) {
            take(i);
            state.rings[i] = 0;
        }
    }
    const reason = winReason(cap, state.goal);
    if (reason) {
        Object.assign(state, { over: true, winner: player, reason, chain: -1 });
    } else if (done) {
        state.chain = -1;
        state.turn = 3 - player;
        state.turns++;
        if (state.turns >= MAX_TURNS) Object.assign(state, { over: true, winner: 0, reason: 'limit' });
        else if (!allJumps(state).length && !canPlace(state)) Object.assign(state, { over: true, winner: 0, reason: 'stuck' });
    }
    return { state, taken };
}

export function canPlace(state) {
    return stockOf(state).some(n => n > 0) && state.rings.some((ring, i) => ring && state.marbles[i] < 0);
}

export function describe(before, command, taken) {
    const got = taken.length ? `（${taken.map(t => COLOR_NAMES[t.color]).join('・')}を取った）` : '';
    if (command.type === 'jump') return `${cellName(command.from)}から${cellName(command.to)}へ飛んだ${got}`;
    const removed = command.remove >= 0 ? `、${cellName(command.remove)}の輪を抜いた` : '';
    return `${cellName(command.at)}に${COLOR_NAMES[command.color]}を置き${removed}${got}`;
}
