/**
 * れんさ玉のルール（DOM に触れない）。時間は 60 分の 1 秒の「フレーム」で進む
 *
 * 盤は 6 列 × 12 行と、上の見えない 2 行。y は下が 0。マスの値は 0（空）・1〜4（色）・9（じゃま玉）
 * match は数と配列だけでできていて、そのまま JSON にして途中の保存にできる
 * 同じシードと同じ操作の記録なら、同じ結果になる（replay）。2人は同じ順の玉を受け取る
 */

import { createRandom, hashSeed, nextRandom } from './random.js';

export const FPS = 60;
export const COLS = 6;
export const VISIBLE = 12;
export const ROWS = 14;
export const COLORS = 4;
export const GARBAGE = 9;
export const SPAWN_X = 2;
export const SPAWN_Y = VISIBLE - 1;
export const GROUP = 4;              // この数つながると消える
export const ATTACK_UNIT = 70;       // この点で、じゃま玉 1 個（長引くと下がる）
const LATE_UNITS = [52, 39, 29, 22, 16, 12, 8];
export const LATE_START = 90;        // この秒を過ぎると、30 秒ごとに下がる
export const MAX_DROP = 30;          // 一度に降るじゃま玉の上限
export const ALL_CLEAR_SCORE = 1000;
export const ALL_CLEAR_ATTACK = 12;
export const COUNTDOWN = 3 * FPS;
export const POP_FRAMES = 30;
export const DROP_FRAMES = 14;
export const LOCK_FRAMES = 30;
export const MAX_LOCK_RESETS = 14;
export const SOFT_SPEED = 0.5;       // 速く落とすときの、1 フレームの行数
export const MAX_LEVEL = 15;
const FRAMES_PER_ROW = [48, 43, 38, 33, 28, 24, 20, 17, 14, 12, 10, 8, 6, 5, 4];
const CHAIN_BONUS = [0, 0, 6, 16, 32, 56, 88, 128, 176, 232, 296, 368, 448, 536, 632];
const COLOR_BONUS = [0, 0, 3, 6, 12];
// 子の玉の向き（0：上、1：右、2：下、3：左）
export const OFFSETS = [[0, 1], [1, 0], [0, -1], [-1, 0]];

export const index = (x, y) => y * COLS + x;
export const emptyBoard = () => new Array(COLS * ROWS).fill(0);

// n 番目の組（pivot が a、回る側が b）
export function pairAt(seed, n) {
    const random = createRandom(hashSeed(`${seed}:${n}`));
    return { a: 1 + Math.floor(random() * COLORS), b: 1 + Math.floor(random() * COLORS) };
}

const free = (board, x, y) => x >= 0 && x < COLS && y >= 0 && (y >= ROWS || board[index(x, y)] === 0);

export function fits(board, x, y, rot) {
    const [dx, dy] = OFFSETS[rot];
    return free(board, x, y) && free(board, x + dx, y + dy);
}

// 浮いている玉を落とす。戻り値：落ちた玉の { 落ちたあとのマス: 落ちた行数 }
export function settle(board) {
    const fell = {};
    for (let x = 0; x < COLS; x++) {
        let to = 0;
        for (let y = 0; y < ROWS; y++) {
            const v = board[index(x, y)];
            if (!v) continue;
            if (to !== y) {
                board[index(x, to)] = v;
                board[index(x, y)] = 0;
                fell[index(x, to)] = y - to;
            }
            to++;
        }
    }
    return fell;
}

// 4 個以上つながった同じ色の組（見えない行は数えない）
export function findGroups(board) {
    const seen = new Uint8Array(COLS * VISIBLE);
    const groups = [];
    for (let start = 0; start < COLS * VISIBLE; start++) {
        const color = board[start];
        if (!color || color === GARBAGE || seen[start]) continue;
        const cells = [start];
        seen[start] = 1;
        for (let i = 0; i < cells.length; i++) {
            const c = cells[i];
            const x = c % COLS;
            const next = [x > 0 ? c - 1 : -1, x < COLS - 1 ? c + 1 : -1, c - COLS, c + COLS];
            for (const n of next) {
                if (n >= 0 && n < COLS * VISIBLE && !seen[n] && board[n] === color) {
                    seen[n] = 1;
                    cells.push(n);
                }
            }
        }
        if (cells.length >= GROUP) groups.push({ color, cells });
    }
    return groups;
}

// 消える組のとなりの、じゃま玉
function garbageBeside(board, cells) {
    const out = new Set();
    for (const c of cells) {
        const x = c % COLS;
        for (const n of [x > 0 ? c - 1 : -1, x < COLS - 1 ? c + 1 : -1, c - COLS, c + COLS]) {
            if (n >= 0 && n < COLS * VISIBLE && board[n] === GARBAGE) out.add(n);
        }
    }
    return [...out];
}

export function chainScore(chain, groups) {
    const popped = groups.reduce((sum, g) => sum + g.cells.length, 0);
    const size = groups.reduce((sum, g) => sum + (g.cells.length - GROUP), 0);
    const colors = new Set(groups.map(g => g.color)).size;
    const bonus = CHAIN_BONUS[Math.min(chain, CHAIN_BONUS.length - 1)] + size + COLOR_BONUS[colors];
    return 10 * popped * Math.max(1, bonus);
}

// 盤の上で、落とす → 消す を止まるまで行う（board は書き換える）。CPU と遊び方の図が使う
export function resolve(board) {
    let chain = 0;
    let score = 0;
    let popped = 0;
    settle(board);
    for (;;) {
        const groups = findGroups(board);
        if (!groups.length) return { chain, score, popped };
        chain++;
        score += chainScore(chain, groups);
        const cells = groups.flatMap(g => g.cells);
        popped += cells.length;
        for (const c of [...cells, ...garbageBeside(board, cells)]) board[c] = 0;
        settle(board);
    }
}

function createPlayerState(seed, seat) {
    return {
        board: emptyBoard(),
        cur: null,
        n: 0,                  // 次に出る組の番号
        state: 'wait',         // wait・fall・drop・pop・over
        timer: 0,
        fallAcc: 0,
        lockTimer: 0,
        resets: 0,
        soft: false,
        chain: 0,
        score: 0,
        maxChain: 0,
        popped: 0,
        pieces: 0,
        pending: 0,            // 降ってくる予定のじゃま玉
        outgoing: 0,           // 連鎖の途中で、相手へ送る分
        sent: 0,
        carry: 0,
        dropped: false,        // この手番で、じゃま玉を降らせた
        popping: [],
        fell: {},
        rng: hashSeed(`${seed}:garbage:${seat}`)
    };
}

export const normalizeMode = (mode) => (mode === 'cpu' ? 'cpu' : 'solo');

export function createGame(seed, mode = 'solo', cpu = 'normal') {
    const m = normalizeMode(mode);
    return {
        v: 1,
        seed,
        mode: m,
        cpu: m === 'cpu' ? cpu : null,
        frame: 0,
        phase: 'countdown',
        winner: null,          // CPU 戦：0（自分）・1（CPU）・-1（引き分け）
        players: m === 'cpu' ? [createPlayerState(seed, 0), createPlayerState(seed, 1)] : [createPlayerState(seed, 0)],
        log: []
    };
}

// 次に始める対局の形。対局中の「もう一度」「最初から」は今の対局と同じ形、タイトルからは選んでいる形
export const nextGameOf = (match, settings) => (match ? [match.mode, match.cpu ?? settings.level] : [settings.mode, settings.level]);

export const levelOf = (match, p = 0) => {
    if (match.mode === 'solo') return Math.min(MAX_LEVEL, 1 + Math.floor(match.players[p].pieces / 18));
    return Math.min(10, 1 + Math.floor(match.frame / (FPS * 30)));
};
export const gravityOf = (match, p = 0) => 1 / FRAMES_PER_ROW[levelOf(match, p) - 1];

// じゃま玉 1 個に要る点。対戦が長引くほど下がって、決着がつきやすくなる
export function attackUnit(match) {
    const late = Math.floor((match.frame / FPS - LATE_START) / 30);
    return late < 0 ? ATTACK_UNIT : LATE_UNITS[Math.min(late, LATE_UNITS.length - 1)];
}

// 落ちた先（軸と子の 2 つ。ちぎれて別々に落ちる）
export function landing(player) {
    const { board, cur } = player;
    if (!cur) return [];
    const [dx, dy] = OFFSETS[cur.rot];
    const cells = [{ x: cur.x, y: cur.y, color: cur.a }, { x: cur.x + dx, y: cur.y + dy, color: cur.b }].sort((p, q) => p.y - q.y);
    const tops = {};
    return cells.map(cell => {
        let y = tops[cell.x];
        if (y === undefined) {
            y = Math.min(cell.y, ROWS);
            while (y > 0 && free(board, cell.x, y - 1)) y--;
        }
        tops[cell.x] = y + 1;
        return { x: cell.x, y, color: cell.color };
    });
}

function spawn(player, seed, emit, p) {
    if (player.board[index(SPAWN_X, SPAWN_Y)]) {
        player.state = 'over';
        player.cur = null;
        emit({ type: 'over', p });
        return;
    }
    const { a, b } = pairAt(seed, player.n);
    player.n++;
    player.cur = { x: SPAWN_X, y: SPAWN_Y, rot: 0, a, b };
    player.state = 'fall';
    player.fallAcc = 0;
    player.lockTimer = 0;
    player.resets = 0;
    player.chain = 0;
    player.dropped = false;
    emit({ type: 'spawn', p });
}

function lock(player, emit, p) {
    const [dx, dy] = OFFSETS[player.cur.rot];
    const { x, y, a, b } = player.cur;
    for (const [cx, cy, color] of [[x, y, a], [x + dx, y + dy, b]]) {
        if (cy < ROWS) player.board[index(cx, cy)] = color;
    }
    player.cur = null;
    player.pieces++;
    player.fell = settle(player.board);
    player.state = 'drop';
    player.timer = DROP_FRAMES;
    emit({ type: 'lock', p });
}

// 落とし終えた盤を調べて、消すか、手番を終える
function afterDrop(match, p, emit) {
    const player = match.players[p];
    player.fell = {};
    const groups = findGroups(player.board);
    if (groups.length) {
        player.chain++;
        const cells = groups.flatMap(g => g.cells);
        player.popping = [...cells, ...garbageBeside(player.board, cells)];
        player.state = 'pop';
        player.timer = POP_FRAMES;
        const gained = chainScore(player.chain, groups);
        player.score += gained;
        player.popped += cells.length;
        player.maxChain = Math.max(player.maxChain, player.chain);
        const unit = attackUnit(match);
        attack(match, p, Math.floor((gained + player.carry) / unit));
        player.carry = (player.carry + gained) % unit;
        emit({ type: 'pop', p, chain: player.chain, gained, count: cells.length });
        return;
    }
    endTurn(match, p, emit);
}

// 作ったじゃま玉は、まず自分に来る分を打ち消し、残りを相手へ送る
function attack(match, p, amount) {
    if (match.mode !== 'cpu' || amount <= 0) return;
    const player = match.players[p];
    const offset = Math.min(player.pending, amount);
    player.pending -= offset;
    player.outgoing += amount - offset;
}

function endTurn(match, p, emit) {
    const player = match.players[p];
    if (player.outgoing > 0) {
        const other = match.players[1 - p];
        other.pending += player.outgoing;
        player.sent += player.outgoing;
        emit({ type: 'send', p, amount: player.outgoing });
        player.outgoing = 0;
    }
    if (player.pending > 0 && player.chain === 0 && !player.dropped) {
        dropGarbage(player, emit, p);
        return;
    }
    spawn(player, match.seed, emit, p);
}

function dropGarbage(player, emit, p) {
    const amount = Math.min(player.pending, MAX_DROP);
    player.pending -= amount;
    const counts = new Array(COLS).fill(Math.floor(amount / COLS));
    const order = [0, 1, 2, 3, 4, 5];
    for (let i = 0; i < amount % COLS; i++) {
        const r = nextRandom(player.rng);
        player.rng = r.state;
        counts[order.splice(Math.floor(r.value * order.length), 1)[0]]++;
    }
    const fell = {};
    for (let x = 0; x < COLS; x++) {
        let y = 0;
        while (y < ROWS && player.board[index(x, y)]) y++;
        for (let i = 0; i < counts[x] && y < ROWS; i++, y++) {
            player.board[index(x, y)] = GARBAGE;
            fell[index(x, y)] = Math.max(2, ROWS - y);
        }
    }
    player.fell = fell;
    player.dropped = true;
    player.state = 'drop';
    player.timer = DROP_FRAMES;
    emit({ type: 'garbage', p, amount });
}

function popDone(match, p, emit) {
    const player = match.players[p];
    for (const c of player.popping) player.board[c] = 0;
    player.popping = [];
    player.fell = settle(player.board);
    if (player.board.every(v => !v)) {
        player.score += ALL_CLEAR_SCORE;
        attack(match, p, ALL_CLEAR_ATTACK);
        emit({ type: 'allclear', p });
    }
    player.state = 'drop';
    player.timer = DROP_FRAMES;
}

function stepFall(match, p, emit) {
    const player = match.players[p];
    const cur = player.cur;
    if (fits(player.board, cur.x, cur.y - 1, cur.rot)) {
        player.fallAcc += player.soft ? Math.max(SOFT_SPEED, gravityOf(match, p)) : gravityOf(match, p);
        while (player.fallAcc >= 1 && fits(player.board, cur.x, cur.y - 1, cur.rot)) {
            cur.y--;
            player.fallAcc -= 1;
            player.lockTimer = 0;
            if (player.soft) player.score++;
        }
        return;
    }
    player.fallAcc = 0;
    player.lockTimer += player.soft ? 4 : 1;
    if (player.lockTimer >= LOCK_FRAMES) lock(player, emit, p);
}

export function step(match, emit = () => {}) {
    if (match.phase === 'over') return;
    match.frame++;
    if (match.phase === 'countdown') {
        if (match.frame >= COUNTDOWN) {
            match.phase = 'play';
            match.players.forEach((player, p) => spawn(player, match.seed, emit, p));
            emit({ type: 'start' });
        }
        return;
    }
    match.players.forEach((player, p) => {
        if (player.state === 'fall') stepFall(match, p, emit);
        else if (player.state === 'drop') {
            if (--player.timer <= 0) afterDrop(match, p, emit);
        } else if (player.state === 'pop') {
            if (--player.timer <= 0) popDone(match, p, emit);
        }
    });
    const dead = match.players.map(player => player.state === 'over');
    if (dead.some(Boolean)) {
        match.phase = 'over';
        if (match.mode === 'cpu') match.winner = dead[0] && dead[1] ? -1 : dead[0] ? 1 : 0;
    }
}

function rotate(player, dir) {
    const { board, cur } = player;
    const rot = (cur.rot + dir + 4) % 4;
    const [dx, dy] = OFFSETS[rot];
    if (fits(board, cur.x, cur.y, rot)) { cur.rot = rot; return true; }
    // ぶつかる側と反対へ、軸をずらす
    if (fits(board, cur.x - dx, cur.y - dy, rot)) {
        cur.x -= dx;
        cur.y -= dy;
        cur.rot = rot;
        return true;
    }
    // 左右がふさがっていて横にできないときは、上下を入れ替える
    if (cur.rot % 2 === 0) {
        const flip = (cur.rot + 2) % 4;
        const lift = fits(board, cur.x, cur.y, flip) ? 0 : 1;
        if (fits(board, cur.x, cur.y + lift, flip)) {
            cur.y += lift;
            cur.rot = flip;
            return true;
        }
    }
    return false;
}

function perform(player, command, emit, p) {
    const cur = player.cur;
    switch (command.type) {
        case 'move':
            if ((command.dir !== 1 && command.dir !== -1) || !fits(player.board, cur.x + command.dir, cur.y, cur.rot)) return false;
            cur.x += command.dir;
            break;
        case 'rotate':
            if ((command.dir !== 1 && command.dir !== -1) || !rotate(player, command.dir)) return false;
            break;
        case 'soft':
            if (player.soft === Boolean(command.down)) return false;
            player.soft = Boolean(command.down);
            return true;
        case 'hard': {
            let rows = 0;
            while (fits(player.board, cur.x, cur.y - 1, cur.rot)) { cur.y--; rows++; }
            player.score += rows;
            emit({ type: 'hard', p });
            lock(player, emit, p);
            return true;
        }
        default:
            return false;
    }
    // 床の上で動かしたら、固まるまでの時間を戻す（回数に限りがある）
    if (player.lockTimer > 0 && player.resets < MAX_LOCK_RESETS) {
        player.lockTimer = 0;
        player.resets++;
    }
    emit({ type: command.type, p });
    return true;
}

/** 操作を 1 つ入れる。できた操作だけを記録する */
export function applyCommand(match, command, emit = () => {}) {
    const p = command.p ?? 0;
    const player = match.players[p];
    if (!player) return false;
    // 「速く落とす」を離す操作は、玉がないときも受け付ける
    const release = command.type === 'soft' && !command.down;
    if (!release && (match.phase !== 'play' || player.state !== 'fall')) return false;
    if (!perform(player, command, emit, p)) return false;
    const arg = command.type === 'soft' ? (command.down ? 1 : 0) : (command.dir ?? 0);
    match.log.push([match.frame, p, command.type, arg]);
    return true;
}

export const commandOf = ([, p, type, arg]) => (type === 'soft' ? { p, type, down: arg === 1 } : { p, type, dir: arg });

/** 記録から同じ局面を作り直す */
export function replay(seed, mode, cpu, log, { frames }) {
    const match = createGame(seed, mode, cpu);
    let i = 0;
    for (;;) {
        while (i < log.length && log[i][0] === match.frame) applyCommand(match, commandOf(log[i++]));
        if (match.frame >= frames || match.phase === 'over') return match;
        step(match);
    }
}

// 途中の保存を読む。壊れていれば null
export function restore(raw) {
    const ok = raw && raw.v === 1 && Number.isFinite(raw.seed) && Number.isFinite(raw.frame) && Array.isArray(raw.log)
        && (raw.mode === 'solo' || raw.mode === 'cpu') && (raw.phase === 'countdown' || raw.phase === 'play')
        && Array.isArray(raw.players) && raw.players.length === (raw.mode === 'cpu' ? 2 : 1)
        && raw.players.every(p => Array.isArray(p.board) && p.board.length === COLS * ROWS && p.fell && Array.isArray(p.popping));
    if (!ok) return null;
    const match = structuredClone(raw);
    // 押しっぱなしのまま保存されていたら離す（記録にも残す）
    match.players.forEach((_, p) => applyCommand(match, { type: 'soft', down: false, p }));
    return match;
}
