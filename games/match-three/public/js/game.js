/**
 * ジュエルパズルのルール（DOM に触れない純粋な関数）
 *
 * 8×8 の盤に、6 色の宝石。隣り合う 2 つを入れ替えて、縦か横に同じ色が 3 つ以上並ぶと消える。
 * 消えたあとは上の宝石が落ち、空いた所へ新しい宝石が上から入る。それでまた並ぶと連鎖（連鎖の数だけ点が増える）。
 *   4 つ並べる → ラインボム（縦に並べたら横 1 行、横に並べたら縦 1 列を消す）
 *   5 つ並べる → レインボー（入れ替えた相手と同じ色を、盤から全部消す）
 *   L 字・T 字 → 爆弾（まわりの 3×3 を消す）
 *   特別な宝石は、消えるときに働く。巻き込まれた特別な宝石も働く（連鎖）
 * 入れ替えて何も消えない手は、元に戻る（手数も減らない）。動かせる手がなくなったら、盤をシャッフルする。
 *
 * 状態は「シード＋操作の列（log）」から作り直せる（replay）。乱数はシードから作る 1 本だけ（初期の盤・新しい宝石・シャッフル）
 * 操作：{ type: 'move', x1, y1, x2, y2, t }（t は始まってからの経過ミリ秒。タイムアタックの時間切れの判定に使う）と { type: 'end', t }（時間切れ）
 */

import { createRandom } from './random.js';

export const SIZE = 8;
export const MODES = ['score', 'time', 'mission'];
export const SCORE_MOVES = 30;
export const TIME_LIMIT_MS = 60000;
export const POINTS_PER_GEM = 10;
export const MAX_COLORS = 6;
export const RED = 0;                         // ミッションの「赤」の色番号

// 特別な宝石
export const SPECIAL = { NONE: 0, ROW: 1, COL: 2, BOMB: 3, RAINBOW: 4 };

// 色の番号と名前（形も色ごとに違う：render.js）
export const GEM_NAMES = ['ルビー', 'サファイア', 'エメラルド', 'トパーズ', 'アメジスト', 'ダイヤ'];
export const COLOR_NAMES = ['赤', '青', '緑', '黄', '紫', '白'];

// ミッション 30 面。goal：score（○点）・red（赤を○個消す）・ice（氷を全部割る）。ice は盤の形（# が氷）
const ICE = {
    patch: ['........', '........', '..####..', '..####..', '........', '........', '........', '........'],
    row2: ['........', '........', '........', '#######.', '.#######', '........', '........', '........'],
    center: ['........', '........', '..####..', '..####..', '..####..', '..####..', '........', '........'],
    ring: ['........', '.######.', '.#....#.', '.#....#.', '.#....#.', '.#....#.', '.######.', '........'],
    wide: ['........', '#.#.#.#.', '.#.#.#.#', '#.#.#.#.', '.#.#.#.#', '#.#.#.#.', '.#.#.#.#', '........'],
    full: ['........', '########', '########', '########', '########', '########', '........', '........'],
    bottom: ['........', '........', '........', '........', '........', '########', '########', '########'],
    cross: ['...##...', '...##...', '...##...', '########', '########', '...##...', '...##...', '...##...'],
    sides: ['##....##', '##....##', '##....##', '##....##', '........', '........', '........', '........'],
    diamond: ['........', '...##...', '..####..', '.######.', '.######.', '..####..', '...##...', '........'],
    corners: ['##....##', '##....##', '........', '........', '........', '........', '##....##', '##....##'],
    stripes: ['........', '########', '........', '########', '........', '########', '........', '........'],
    frame: ['########', '#......#', '#......#', '#......#', '#......#', '#......#', '#......#', '########']
};
export const STAGES = [
    { goal: { type: 'score', target: 1200 }, moves: 20, colors: 5, ice: null },
    { goal: { type: 'red', target: 16 }, moves: 20, colors: 5, ice: null },
    { goal: { type: 'ice' }, moves: 18, colors: 5, ice: ICE.patch },
    { goal: { type: 'score', target: 2000 }, moves: 22, colors: 6, ice: null },
    { goal: { type: 'red', target: 22 }, moves: 20, colors: 6, ice: null },
    { goal: { type: 'ice' }, moves: 20, colors: 5, ice: ICE.row2 },
    { goal: { type: 'score', target: 3000 }, moves: 26, colors: 6, ice: null },
    { goal: { type: 'ice' }, moves: 22, colors: 6, ice: ICE.ring },
    { goal: { type: 'red', target: 28 }, moves: 22, colors: 6, ice: null },
    { goal: { type: 'ice' }, moves: 28, colors: 6, ice: ICE.full },
    { goal: { type: 'score', target: 2200 }, moves: 18, colors: 5, ice: null },
    { goal: { type: 'ice' }, moves: 34, colors: 5, ice: ICE.bottom },
    { goal: { type: 'red', target: 42 }, moves: 22, colors: 5, ice: null },
    { goal: { type: 'ice' }, moves: 21, colors: 5, ice: ICE.cross },
    { goal: { type: 'score', target: 1200 }, moves: 20, colors: 6, ice: null },
    { goal: { type: 'ice' }, moves: 26, colors: 5, ice: ICE.sides },
    { goal: { type: 'red', target: 24 }, moves: 24, colors: 6, ice: null },
    { goal: { type: 'ice' }, moves: 20, colors: 6, ice: ICE.diamond },
    { goal: { type: 'score', target: 1700 }, moves: 24, colors: 6, ice: null },
    { goal: { type: 'ice' }, moves: 28, colors: 5, ice: ICE.corners },
    { goal: { type: 'red', target: 19 }, moves: 18, colors: 6, ice: null },
    { goal: { type: 'ice' }, moves: 34, colors: 6, ice: ICE.stripes },
    { goal: { type: 'score', target: 1300 }, moves: 18, colors: 6, ice: null },
    { goal: { type: 'ice' }, moves: 26, colors: 5, ice: ICE.frame },
    { goal: { type: 'red', target: 30 }, moves: 25, colors: 6, ice: null },
    { goal: { type: 'ice' }, moves: 30, colors: 6, ice: ICE.row2 },
    { goal: { type: 'score', target: 2200 }, moves: 25, colors: 6, ice: null },
    { goal: { type: 'ice' }, moves: 24, colors: 6, ice: ICE.cross },
    { goal: { type: 'red', target: 25 }, moves: 20, colors: 6, ice: null },
    { goal: { type: 'ice' }, moves: 48, colors: 6, ice: ICE.corners }
];
export const STAGE_COUNT = STAGES.length;

export const normalizeMode = (mode) => (MODES.includes(mode) ? mode : 'score');
export const normalizeStage = (stage) => {
    const n = Math.floor(Number(stage));
    return Number.isFinite(n) ? Math.min(STAGE_COUNT, Math.max(1, n)) : 1;
};
export const stageOf = (stage) => STAGES[normalizeStage(stage) - 1];

// 目標の文（画面・遊び方・結果で使う）
export function goalText(goal) {
    if (goal.type === 'score') return `${goal.target.toLocaleString('en-US')} 点`;
    if (goal.type === 'red') return `赤を ${goal.target} 個消す`;
    return '氷を全部割る';
}

// ---- 盤の基本 ----

export const gem = (c, s = SPECIAL.NONE) => ({ c, s });
export const emptyBoard = () => Array.from({ length: SIZE }, () => Array(SIZE).fill(null));
export const cloneBoard = (board) => board.map(row => row.map(cell => (cell ? { ...cell } : null)));
const inside = (x, y) => x >= 0 && x < SIZE && y >= 0 && y < SIZE;
const key = (x, y) => y * SIZE + x;

// 盤を文字列から作る（テスト・遊び方の図用）。'0'〜'5' が色、'.' は空き。特別な宝石は、色の文字のあとに r（横）・c（縦）・b（爆弾）。'*' はレインボー
export function boardFromRows(rows) {
    const board = emptyBoard();
    rows.forEach((text, y) => {
        let x = 0;
        for (let i = 0; i < text.length && x < SIZE; i++) {
            const ch = text[i];
            if (ch === '.') { x++; continue; }
            if (ch === '*') { board[y][x++] = gem(-1, SPECIAL.RAINBOW); continue; }
            if (ch < '0' || ch > '5') continue;
            const next = text[i + 1];
            const s = next === 'r' ? SPECIAL.ROW : next === 'c' ? SPECIAL.COL : next === 'b' ? SPECIAL.BOMB : SPECIAL.NONE;
            if (s) i++;
            board[y][x++] = gem(Number(ch), s);
        }
    });
    return board;
}

// ---- 並びの検出 ----

/**
 * 縦か横に 3 つ以上同じ色が並ぶ所（最大の並びごと）。レインボーと空きは並ばない
 * 返り値：[{ dir: 'h' | 'v', c, cells: [[x, y], ...] }]
 */
export function findRuns(board) {
    const runs = [];
    for (let y = 0; y < SIZE; y++) {
        let x = 0;
        while (x < SIZE) {
            const g = board[y][x];
            if (!g || g.c < 0) { x++; continue; }
            let end = x + 1;
            while (end < SIZE && board[y][end] && board[y][end].c === g.c) end++;
            if (end - x >= 3) runs.push({ dir: 'h', c: g.c, cells: Array.from({ length: end - x }, (_, i) => [x + i, y]) });
            x = end;
        }
    }
    for (let x = 0; x < SIZE; x++) {
        let y = 0;
        while (y < SIZE) {
            const g = board[y][x];
            if (!g || g.c < 0) { y++; continue; }
            let end = y + 1;
            while (end < SIZE && board[end][x] && board[end][x].c === g.c) end++;
            if (end - y >= 3) runs.push({ dir: 'v', c: g.c, cells: Array.from({ length: end - y }, (_, i) => [x, y + i]) });
            y = end;
        }
    }
    return runs;
}

// 並びを、つながった組にまとめて、特別な宝石を作る所と種類を決める
function groupRuns(runs, prefer) {
    const parent = runs.map((_, i) => i);
    const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    const owner = new Map();
    runs.forEach((run, i) => run.cells.forEach(([x, y]) => {
        const k = key(x, y);
        if (owner.has(k)) parent[find(i)] = find(owner.get(k));
        else owner.set(k, i);
    }));
    const groups = new Map();
    runs.forEach((run, i) => {
        const root = find(i);
        if (!groups.has(root)) groups.set(root, []);
        groups.get(root).push(run);
    });
    const spawns = [];
    for (const list of groups.values()) {
        const cells = new Map();
        list.forEach(run => run.cells.forEach(([x, y]) => cells.set(key(x, y), [x, y])));
        const longest = list.reduce((best, run) => (run.cells.length > best.cells.length ? run : best), list[0]);
        const hasH = list.some(run => run.dir === 'h');
        const hasV = list.some(run => run.dir === 'v');
        let s = SPECIAL.NONE;
        if (longest.cells.length >= 5) s = SPECIAL.RAINBOW;
        else if (hasH && hasV) s = SPECIAL.BOMB;
        else if (longest.cells.length === 4) s = longest.dir === 'h' ? SPECIAL.COL : SPECIAL.ROW;
        if (!s) continue;
        // 作る場所：入れ替えた 2 つのうち、この組の中にあるほう。なければ、爆弾は交わる所、ほかは並びの真ん中
        let at = (prefer ?? []).find(([x, y]) => cells.has(key(x, y)));
        if (!at && s === SPECIAL.BOMB) {
            const h = list.filter(run => run.dir === 'h');
            const v = list.filter(run => run.dir === 'v');
            outer: for (const a of h) for (const b of v) for (const [x, y] of a.cells) if (b.cells.some(([bx, by]) => bx === x && by === y)) { at = [x, y]; break outer; }
        }
        if (!at) at = longest.cells[Math.floor((longest.cells.length - 1) / 2)];
        spawns.push({ x: at[0], y: at[1], c: s === SPECIAL.RAINBOW ? -1 : longest.c, s });
    }
    return spawns;
}

// 盤の中でいちばん多い色（レインボーが爆風に巻き込まれたとき、この色を消す。同数なら小さい番号）
function commonestColor(board) {
    const count = Array(MAX_COLORS).fill(0);
    board.forEach(row => row.forEach(g => { if (g && g.c >= 0) count[g.c]++; }));
    let best = 0;
    count.forEach((n, c) => { if (n > count[best]) best = c; });
    return best;
}

/**
 * 1 回分の消去の計画（盤は変えない）
 *   forced：並びとは関係なく、必ず働かせる宝石の位置（入れ替えたあとの、特別な宝石の位置）
 *   plain：使ったレインボーの位置（消えるが、自分の爆風は出さない）
 *   wholeColor：この色の宝石を、盤から全部消す（レインボーを入れ替えた相手の色）
 *   prefer：入れ替えた 2 つの位置（特別な宝石を作る場所に使う）
 * 返り値：{ cleared: [[x, y]], spawns: [{ x, y, c, s }], blasts: [{ x, y, s }], matched: 並びの数 } 。消えるものがなければ cleared は空
 */
export function planClear(board, { forced = [], plain = [], prefer = [], wholeColor = null } = {}) {
    const runs = findRuns(board);
    const spawns = groupRuns(runs, prefer);
    const protect = new Set(spawns.map(sp => key(sp.x, sp.y)));
    const cleared = new Map();
    const queue = [];
    const addCell = (x, y) => {
        if (!inside(x, y) || !board[y][x]) return;
        const k = key(x, y);
        if (cleared.has(k)) return;
        cleared.set(k, [x, y]);
        if (board[y][x].s) queue.push([x, y]);
    };
    runs.forEach(run => run.cells.forEach(([x, y]) => addCell(x, y)));
    forced.forEach(([x, y]) => addCell(x, y));
    // plain：使い終わったレインボー（消えるだけ。爆風は出さない）
    plain.forEach(([x, y]) => {
        if (board[y][x]) cleared.set(key(x, y), [x, y]);
    });
    if (wholeColor !== null) {
        for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) if (board[y][x] && board[y][x].c === wholeColor) addCell(x, y);
    }
    // 並びに入ったまま、作る場所に残る特別な宝石も働く
    spawns.forEach(sp => { if (board[sp.y][sp.x]?.s && !queue.some(([x, y]) => x === sp.x && y === sp.y)) queue.push([sp.x, sp.y]); });
    const blasts = [];
    const fired = new Set();
    while (queue.length) {
        const [x, y] = queue.shift();
        const k = key(x, y);
        if (fired.has(k)) continue;
        fired.add(k);
        const s = board[y][x].s;
        blasts.push({ x, y, s });
        if (s === SPECIAL.ROW) for (let i = 0; i < SIZE; i++) addCell(i, y);
        else if (s === SPECIAL.COL) for (let j = 0; j < SIZE; j++) addCell(x, j);
        else if (s === SPECIAL.BOMB) { for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) addCell(x + dx, y + dy); }
        else if (s === SPECIAL.RAINBOW) {
            const c = commonestColor(board);
            for (let j = 0; j < SIZE; j++) for (let i = 0; i < SIZE; i++) if (board[j][i] && board[j][i].c === c) addCell(i, j);
        }
    }
    // 作る場所は、消さない（そこに新しい宝石ができる）
    const list = [...cleared.entries()].filter(([k]) => !protect.has(k)).map(([, cell]) => cell).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
    return { cleared: list, spawns, blasts, matched: runs.length, protected: [...protect].map(k => [k % SIZE, Math.floor(k / SIZE)]) };
}

// ---- 入れ替え ----

const isSpecial = (g) => !!g && g.s !== SPECIAL.NONE;

/**
 * 入れ替えの種類（盤は変えない）。返り値：null（消えないので戻る）か、{ kind, forced, wholeColor }
 *   kind：'match'（並びができる）・'rainbow'（レインボーを動かした）・'rainbow-all'（レインボー同士）・'combo'（特別な宝石同士）
 */
export function swapPlan(board, x1, y1, x2, y2) {
    if (!inside(x1, y1) || !inside(x2, y2)) return null;
    if (Math.abs(x1 - x2) + Math.abs(y1 - y2) !== 1) return null;
    const a = board[y1][x1];
    const b = board[y2][x2];
    if (!a || !b) return null;
    if (a.s === SPECIAL.RAINBOW && b.s === SPECIAL.RAINBOW) return { kind: 'rainbow-all', forced: [], plain: [], wholeColor: null };
    // 入れ替えたあとの位置で返す（a は (x2, y2) へ、b は (x1, y1) へ動く）
    if (a.s === SPECIAL.RAINBOW) return { kind: 'rainbow', forced: [], plain: [[x2, y2]], wholeColor: b.c };
    if (b.s === SPECIAL.RAINBOW) return { kind: 'rainbow', forced: [], plain: [[x1, y1]], wholeColor: a.c };
    if (isSpecial(a) && isSpecial(b)) return { kind: 'combo', forced: [[x1, y1], [x2, y2]], plain: [], wholeColor: null };
    const copy = cloneBoard(board);
    copy[y1][x1] = b;
    copy[y2][x2] = a;
    if (findRuns(copy).length === 0) return null;
    return { kind: 'match', forced: [], plain: [], wholeColor: null };
}

export function hasMove(board) {
    return findMoves(board).length > 0;
}

// 動かせる手の一覧（[{ x1, y1, x2, y2 }]）。右と下の隣だけを見る（左上から順）
export function findMoves(board) {
    const moves = [];
    for (let y = 0; y < SIZE; y++) {
        for (let x = 0; x < SIZE; x++) {
            if (x + 1 < SIZE && swapPlan(board, x, y, x + 1, y)) moves.push({ x1: x, y1: y, x2: x + 1, y2: y });
            if (y + 1 < SIZE && swapPlan(board, x, y, x, y + 1)) moves.push({ x1: x, y1: y, x2: x, y2: y + 1 });
        }
    }
    return moves;
}

// ---- 盤を作る・シャッフル ----

function randomColor(game) {
    return Math.min(game.colors - 1, Math.floor(game.rng() * game.colors));
}

// 最初から 3 つ並ばず、動かせる手がある盤を作る
function generateBoard(game) {
    for (let attempt = 0; attempt < 200; attempt++) {
        const board = emptyBoard();
        for (let y = 0; y < SIZE; y++) {
            for (let x = 0; x < SIZE; x++) {
                const banned = new Set();
                if (x >= 2 && board[y][x - 1].c === board[y][x - 2].c) banned.add(board[y][x - 1].c);
                if (y >= 2 && board[y - 1][x].c === board[y - 2][x].c) banned.add(board[y - 1][x].c);
                const choices = [];
                for (let c = 0; c < game.colors; c++) if (!banned.has(c)) choices.push(c);
                board[y][x] = gem(choices[Math.floor(game.rng() * choices.length)]);
            }
        }
        if (hasMove(board)) return board;
    }
    // ふつうは起きない（200 回でも見つからない）。決まった並びにする
    const board = emptyBoard();
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) board[y][x] = gem((x + y * 2) % game.colors);
    return board;
}

// 動かせる手がなくなった盤をシャッフルする（今ある宝石を並べ替える。氷はそのまま）。3 つ並ばず動かせる手がある並びになるまで繰り返す
export function shuffleBoard(game) {
    for (let attempt = 0; attempt < 200; attempt++) {
        const gems = game.board.flat().filter(Boolean);
        for (let i = gems.length - 1; i > 0; i--) {
            const j = Math.floor(game.rng() * (i + 1));
            [gems[i], gems[j]] = [gems[j], gems[i]];
        }
        const board = emptyBoard();
        gems.forEach((g, i) => { board[Math.floor(i / SIZE)][i % SIZE] = g; });
        if (findRuns(board).length === 0 && hasMove(board)) { game.board = board; return true; }
    }
    game.board = generateBoard(game);
    return false;
}

// ---- ゲーム ----

export function createGame({ seed, mode = 'score', stage = 1 } = {}) {
    mode = normalizeMode(mode);
    stage = normalizeStage(stage);
    const def = mode === 'mission' ? stageOf(stage) : null;
    const game = {
        seed: seed >>> 0,
        mode,
        stage,
        rng: createRandom(seed),
        colors: def ? def.colors : MAX_COLORS,
        board: null,
        ice: Array.from({ length: SIZE }, () => Array(SIZE).fill(false)),
        iceTotal: 0,
        iceBroken: 0,
        goal: def ? def.goal : null,
        score: 0,
        moves: 0,
        movesLeft: mode === 'score' ? SCORE_MOVES : def ? def.moves : null,
        movesMax: mode === 'score' ? SCORE_MOVES : def ? def.moves : null,
        timeLimit: mode === 'time' ? TIME_LIMIT_MS : null,
        elapsed: 0,
        redCleared: 0,
        gemsCleared: 0,
        maxChain: 0,
        specialsMade: 0,
        shuffles: 0,
        log: [],
        history: [],
        over: false,
        outcome: null          // 'ended'（得点を競うモードの終わり）・'cleared'・'failed'
    };
    if (def?.ice) {
        def.ice.forEach((text, y) => text.split('').forEach((ch, x) => {
            if (ch === '#') { game.ice[y][x] = true; game.iceTotal++; }
        }));
    }
    game.board = generateBoard(game);
    return game;
}

// 消えたあとの盤を、下へ詰める（新しい宝石は入れない。遊び方の図用）。空きは null のまま
export function collapse(board) {
    const rows = board.length;
    const cols = board[0].length;
    const out = board.map(row => row.map(() => null));
    for (let x = 0; x < cols; x++) {
        let write = rows - 1;
        for (let y = rows - 1; y >= 0; y--) if (board[y][x]) out[write--][x] = board[y][x];
    }
    return out;
}

// 落とす：下へ詰めて、空いた上へ新しい宝石を入れる。返り値：{ moves: [{ from, to }], spawns: [{ to, from, c }] }（from は盤の外の上も含む）
function gravity(game) {
    const moves = [];
    const spawns = [];
    for (let x = 0; x < SIZE; x++) {
        let write = SIZE - 1;
        for (let y = SIZE - 1; y >= 0; y--) {
            const g = game.board[y][x];
            if (!g) continue;
            if (write !== y) {
                game.board[write][x] = g;
                game.board[y][x] = null;
                moves.push({ from: [x, y], to: [x, write] });
            }
            write--;
        }
    }
    for (let x = 0; x < SIZE; x++) {
        let empty = 0;
        while (empty < SIZE && !game.board[empty][x]) empty++;
        for (let y = empty - 1; y >= 0; y--) {
            const c = randomColor(game);
            game.board[y][x] = gem(c);
            spawns.push({ to: [x, y], from: [x, y - empty], c });
        }
    }
    return { moves, spawns };
}

// 消す → 落とす を、並びがなくなるまで繰り返す。events に、画面が動きを作る材料を積む
function resolve(game, events, first) {
    let chain = 0;
    let plan = first;
    let total = 0;
    while (true) {
        const cleared = planClear(game.board, plan);
        if (cleared.cleared.length === 0 && cleared.spawns.length === 0 && cleared.blasts.length === 0) break;
        chain++;
        const cells = cleared.cleared.map(([x, y]) => ({ x, y, c: game.board[y][x].c, s: game.board[y][x].s }));
        // 氷：宝石が消えた（作る場所も、並びの中なので含む）所の氷を割る
        const iceCells = [...cleared.cleared, ...cleared.protected];
        const broken = [];
        iceCells.forEach(([x, y]) => { if (game.ice[y][x]) { game.ice[y][x] = false; game.iceBroken++; broken.push([x, y]); } });
        let red = 0;
        cells.forEach(cell => { if (cell.c === RED) red++; });
        game.redCleared += red;
        game.gemsCleared += cells.length;
        const points = cells.length * POINTS_PER_GEM * chain;
        game.score += points;
        total += points;
        game.maxChain = Math.max(game.maxChain, chain);
        cleared.cleared.forEach(([x, y]) => { game.board[y][x] = null; });
        cleared.spawns.forEach(sp => { game.board[sp.y][sp.x] = gem(sp.c, sp.s); game.specialsMade++; });
        const clearEvent = { type: 'clear', chain, cells, spawns: cleared.spawns.map(sp => ({ ...sp })), blasts: cleared.blasts, ice: broken, points };
        events.push(clearEvent);
        const fall = gravity(game);
        events.push({ type: 'fall', moves: fall.moves, spawns: fall.spawns });
        plan = {};
    }
    return { chain, points: total };
}

function finishIfNeeded(game) {
    if (game.over) return;
    if (game.mode === 'mission') {
        const g = game.goal;
        const done = g.type === 'score' ? game.score >= g.target : g.type === 'red' ? game.redCleared >= g.target : game.iceBroken >= game.iceTotal;
        if (done) { game.over = true; game.outcome = 'cleared'; return; }
        if (game.movesLeft <= 0) { game.over = true; game.outcome = 'failed'; }
    } else if (game.mode === 'score') {
        if (game.movesLeft <= 0) { game.over = true; game.outcome = 'ended'; }
    }
}

// 目標の進み具合（画面の表示用）：{ now, target }
export function progress(game) {
    if (game.mode !== 'mission') return { now: game.score, target: null };
    const g = game.goal;
    if (g.type === 'score') return { now: Math.min(game.score, g.target), target: g.target };
    if (g.type === 'red') return { now: Math.min(game.redCleared, g.target), target: g.target };
    return { now: game.iceBroken, target: game.iceTotal };
}

// ミッションの目標に、どこまで届いたか（画面の上の欄と、結果の窓で使う）
export function progressText(game) {
    const { now, target } = progress(game);
    const n = (value) => value.toLocaleString('en-US');
    if (game.goal.type === 'score') return `${n(now)} / ${n(target)}`;
    return `${game.goal.type === 'red' ? '赤' : '氷'} ${now} / ${target}`;
}

/**
 * 入れ替えを 1 手指す。返り値：{ ok, events, reason }
 *   ok が false：入れ替えられない（終わっている・隣でない）か、何も消えないので元に戻る（events に swap と revert が入る）
 */
export function applyMove(game, { x1, y1, x2, y2, t = null }) {
    if (game.over) return { ok: false, events: [], reason: 'over' };
    if (game.timeLimit !== null && t !== null && t >= game.timeLimit) {
        endGame(game, t);
        return { ok: false, events: [], reason: 'over' };
    }
    const plan = swapPlan(game.board, x1, y1, x2, y2);
    const adjacent = inside(x1, y1) && inside(x2, y2) && Math.abs(x1 - x2) + Math.abs(y1 - y2) === 1;
    if (!adjacent) return { ok: false, events: [], reason: 'far' };
    const events = [{ type: 'swap', a: [x1, y1], b: [x2, y2] }];
    if (!plan) {
        events.push({ type: 'revert', a: [x1, y1], b: [x2, y2] });
        return { ok: false, events, reason: 'nothing' };
    }
    const a = game.board[y1][x1];
    game.board[y1][x1] = game.board[y2][x2];
    game.board[y2][x2] = a;
    if (t !== null) game.elapsed = Math.max(game.elapsed, t);
    game.moves++;
    if (game.movesLeft !== null) game.movesLeft--;
    game.log.push({ type: 'move', x1, y1, x2, y2, t });
    const scoreBefore = game.score;
    const first = { forced: plan.forced, plain: plan.plain, wholeColor: plan.wholeColor, prefer: [[x1, y1], [x2, y2]] };
    if (plan.kind === 'rainbow-all') {
        // レインボー同士：盤の全部を消す
        for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) first.plain.push([x, y]);
    }
    const result = resolve(game, events, first);
    if (!hasMove(game.board)) {
        shuffleBoard(game);
        game.shuffles++;
        events.push({ type: 'shuffle' });
    }
    finishIfNeeded(game);
    game.history.push({ move: game.moves, points: game.score - scoreBefore, chain: result.chain, kind: plan.kind, cleared: events.filter(e => e.type === 'clear').reduce((n, e) => n + e.cells.length, 0), specials: events.filter(e => e.type === 'clear').reduce((n, e) => n + e.spawns.length, 0) });
    return { ok: true, events, reason: null, kind: plan.kind };
}

// タイムアタックの時間切れ（得点を競うモードで終わっていなければ、ここで終わる）
export function endGame(game, t = null) {
    if (game.over) return false;
    if (t !== null) game.elapsed = Math.max(game.elapsed, t);
    game.log.push({ type: 'end', t });
    game.over = true;
    game.outcome = 'ended';
    return true;
}

export function applyCommand(game, command) {
    if (command.type === 'move') return applyMove(game, command);
    if (command.type === 'end') return { ok: endGame(game, command.t ?? null), events: [], reason: null };
    return { ok: false, events: [], reason: 'unknown' };
}

// 記録から、同じ局面を作り直す
export function replay(seed, mode, stage, log) {
    const game = createGame({ seed, mode, stage });
    for (const command of log) applyCommand(game, command);
    return game;
}

// ---- ヒント ----

/**
 * おすすめの手（盤は変えない）。レインボー・特別な宝石を作る手・たくさん消える手を選ぶ
 * ミッションの目標（赤・氷）に近い手を少し優先する。同じ点なら、左上に近い手
 * ヒントは、ゲームの結果に影響しない（乱数も使わない）
 */
export function suggest(game) {
    if (game.over) return null;
    let best = null;
    let bestScore = -1;
    for (const move of findMoves(game.board)) {
        const plan = swapPlan(game.board, move.x1, move.y1, move.x2, move.y2);
        const copy = cloneBoard(game.board);
        const a = copy[move.y1][move.x1];
        copy[move.y1][move.x1] = copy[move.y2][move.x2];
        copy[move.y2][move.x2] = a;
        const planned = planClear(copy, { forced: plan.forced, plain: plan.plain, wholeColor: plan.wholeColor, prefer: [[move.x1, move.y1], [move.x2, move.y2]] });
        let value = planned.cleared.length * 10;
        planned.spawns.forEach(sp => { value += sp.s === SPECIAL.RAINBOW ? 120 : sp.s === SPECIAL.BOMB ? 70 : 45; });
        if (plan.kind === 'rainbow-all') value += 400;
        else if (plan.kind === 'rainbow') value += 100;
        else if (plan.kind === 'combo') value += 80;
        if (game.goal?.type === 'red') planned.cleared.forEach(([x, y]) => { if (copy[y][x].c === RED) value += 12; });
        if (game.goal?.type === 'ice') planned.cleared.forEach(([x, y]) => { if (game.ice[y][x]) value += 25; });
        if (value > bestScore) { bestScore = value; best = move; }
    }
    return best;
}
