/**
 * スネークのルール（DOM に触れない。乱数はシード付きの 1 本だけ）
 *
 * 盤は 16 列 × 20 行。ヘビは、向きを変えられるまで、決まった間隔で 1 マスずつ進み続ける。エサを食べると体が伸びて得点。
 * 時間は 60 分の 1 秒の「フレーム」で進み、操作は applyCommand で入れた時刻（フレーム）といっしょに game.log に残る。
 * replay(seed, mode, speed, log) で同じ結果を作り直せる（エサ・岩の場所もシードから決まる）
 *
 *   mode：'classic'（壁にぶつかると終わり）・'warp'（壁の反対側に出る）・'rocks'（盤に岩がある。レベルごとに増える。壁は classic と同じ）
 *   speed：'easy'・'normal'・'hard'（進む間隔の始まりと、いちばん速いときの間隔。レベルが上がるごとに一段ずつ速くなる）
 *   'stage'：壁のある 10 面（options.stage）。エサを STAGE_GOAL 個食べるとクリア（phase 'done'・reason 'clear'）
 *   'duo'：1台で2人。2匹目は game.mate（snake・dir・queue・grow）で、操作に who: 1 を付ける。得点は2人で1つ。どちらかが当たったら終わり
 *   phase：'countdown'（はじめの 2 秒）→ 'play' → 'over'（壁・岩・自分の体にぶつかった）か 'done'（盤がヘビでうまった）
 *   操作：{ type: 'turn', dir: 'up'|'down'|'left'|'right' }。向きの変更は入力キューに順に入り、1 マス進むごとに 1 つずつ使う
 *         （今の向き・キューの最後の向きと同じ向きと、その逆向き＝すぐ引き返す自殺は受け付けない）
 *   エサ：apple（ふつうのエサ。盤に常に 1 つ）・gold（金のエサ。一定時間だけ出る高得点）・shrink（短くなる実。一定時間だけ出る）
 *   できごと（game.emit が設定されていれば呼ぶ。音・光り用）：start・turn・step・eat・special・expire・shrink・level・rocks・over・done
 */

import { createRandom } from './random.js';

export const COLS = 16;
export const ROWS = 20;
export const FPS = 60;

export const COUNTDOWN_FRAMES = 120;   // はじめの 2 秒
export const MAX_QUEUE = 3;            // 先に入れておける向きの数
export const START_LENGTH = 3;
export const MIN_LENGTH = 3;           // 短くなる実で、これより短くならない

export const MODES = {
    classic: { label: 'クラシック', note: '壁にぶつかると終わり' },
    warp: { label: 'ワープ', note: '壁の反対側に出る' },
    rocks: { label: '障害物', note: '盤に岩がある。レベルごとに増える' },
    stage: { label: '面', note: '壁のある10面。エサを8個食べるとクリア' },
    duo: { label: '2匹', note: '1台で2人の協力。どちらかが当たったら終わり' }
};
export const MODE_IDS = Object.keys(MODES);
export const RACE_MODE_IDS = ['classic', 'warp', 'rocks'];   // オンラインで選べるもの

export const STAGE_GOAL = 8;
// 面の壁（[x, y, 幅, 高さ] の四角の並び）。始まりの列（10 行目の右向き）は空けておく
const STAGE_WALLS = [
    [[4, 5, 8, 1], [4, 14, 8, 1]],
    [[2, 4, 1, 12], [13, 4, 1, 12]],
    [[3, 4, 4, 1], [3, 5, 1, 3], [9, 4, 4, 1], [12, 5, 1, 3], [3, 15, 4, 1], [3, 12, 1, 3], [9, 15, 4, 1], [12, 12, 1, 3]],
    [[0, 5, 10, 1], [6, 14, 10, 1]],
    [[3, 3, 2, 2], [11, 3, 2, 2], [3, 15, 2, 2], [11, 15, 2, 2], [7, 6, 2, 2], [7, 13, 2, 2]],
    [[4, 0, 1, 7], [11, 0, 1, 7], [4, 13, 1, 7], [11, 13, 1, 7]],
    [[2, 3, 5, 1], [9, 3, 5, 1], [2, 16, 5, 1], [9, 16, 5, 1], [2, 4, 1, 4], [13, 4, 1, 4], [2, 12, 1, 4], [13, 12, 1, 4]],
    [[1, 3, 3, 1], [4, 5, 3, 1], [7, 7, 3, 1], [6, 12, 3, 1], [9, 14, 3, 1], [12, 16, 3, 1], [12, 3, 1, 4], [3, 13, 1, 4]],
    [[0, 3, 11, 1], [5, 7, 11, 1], [0, 13, 11, 1], [5, 17, 11, 1]],
    [[7, 0, 2, 7], [7, 13, 2, 7], [0, 6, 4, 1], [12, 6, 4, 1], [0, 13, 4, 1], [12, 13, 4, 1], [13, 9, 1, 2]]
];
export const STAGE_COUNT = STAGE_WALLS.length;
export const normalizeStage = (n) => (Number.isInteger(n) && n >= 1 && n <= STAGE_COUNT ? n : 1);
export function stageWalls(n) {
    const out = [];
    for (const [x, y, w, h] of STAGE_WALLS[normalizeStage(n) - 1]) {
        for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) out.push({ x: x + dx, y: y + dy });
    }
    return out;
}
export const normalizeMode = (id) => (MODE_IDS.includes(id) ? id : 'classic');

// 進む間隔（フレーム）：レベル 1 の start から、レベルが上がるごとに同じ幅ずつ縮み、レベル TOP_SPEED_LEVEL で min に着いて止まる
export const SPEEDS = {
    easy: { label: 'やさしい', start: 12, min: 8 },
    normal: { label: 'ふつう', start: 9, min: 6 },
    hard: { label: 'むずかしい', start: 7, min: 4 }
};
export const SPEED_IDS = Object.keys(SPEEDS);
export const normalizeSpeed = (id) => (SPEED_IDS.includes(id) ? id : 'normal');
export const FOODS_PER_LEVEL = 5;      // エサをこれだけ食べるごとにレベルが 1 上がる
export const levelOf = (eaten) => 1 + Math.floor(eaten / FOODS_PER_LEVEL);

export const TOP_SPEED_LEVEL = 9;      // このレベル（エサ 40 個）で、いちばん速くなる
export const stepInterval = (speed, eaten) => {
    const { start, min } = SPEEDS[normalizeSpeed(speed)];
    const steps = Math.min(levelOf(eaten), TOP_SPEED_LEVEL) - 1;
    return start - (start - min) * steps / (TOP_SPEED_LEVEL - 1);
};

// エサの得点（レベルをかける）と、体が伸びる量
export const FOOD_POINTS = { apple: 10, gold: 50, shrink: 5 };
export const FOOD_GROW = { apple: 1, gold: 2, shrink: 0 };
export const GOLD_FRAMES = 360;        // 金のエサが出ている時間（6 秒）
export const SHRINK_FRAMES = 480;      // 短くなる実が出ている時間（8 秒）
export const GOLD_CHANCE = 0.22;       // ふつうのエサを食べたあと、金のエサが出る確率
export const SHRINK_CHANCE = 0.15;     // 同じく、短くなる実（ヘビが SHRINK_MIN_LENGTH 以上のときだけ）
export const SHRINK_MIN_LENGTH = 7;
export const SHRINK_AMOUNT = 3;        // 短くなる実で減る体の数

export const START_ROCKS = 4;          // 障害物モードのはじめの岩の数
export const ROCKS_PER_LEVEL = 2;      // レベルが上がるごとに増える岩
export const MAX_ROCKS = 30;

export const DIRS = { up: [0, -1], right: [1, 0], down: [0, 1], left: [-1, 0] };
export const DIR_IDS = Object.keys(DIRS);
export const OPPOSITE = { up: 'down', down: 'up', left: 'right', right: 'left' };

const emit = (game, event) => { if (typeof game.emit === 'function') game.emit(event); };

/**
 * ゲームを作る
 *   options.countdown：はじめの待ち（既定 120 フレーム。テスト・遊び方の図は 0）
 *   options.snake：はじめのヘビ（頭から順の [{ x, y }]）・options.dir：はじめの向き
 *   options.rocks：はじめの岩（[{ x, y }]。障害物モードでも、これがあれば乱数で置かない）
 *   options.food：はじめのふつうのエサ { x, y }
 *   options.stage：面の番号（'stage'）。options.mate：2匹目の { snake, dir }（'duo'）
 */
export function createGame(seed, mode = 'classic', speed = 'normal', options = {}) {
    const game = {
        seed: seed >>> 0,
        mode: normalizeMode(mode),
        speed: normalizeSpeed(speed),
        rand: createRandom(seed),
        frame: 0,            // 経ったフレーム（はじめの待ちも数える）
        t: 0,                // 遊んでいるフレーム
        phase: 'countdown',
        reason: null,        // 終わった理由：'wall'・'rock'・'self'・'full'
        crash: null,         // ぶつかった場所 { x, y }
        countdown: options.countdown ?? COUNTDOWN_FRAMES,
        snake: options.snake ? options.snake.map(c => ({ x: c.x, y: c.y })) : startSnake(),
        dir: options.dir ?? 'right',
        queue: [],           // 入れた向き（1 マス進むごとに 1 つ使う）
        grow: 0,             // これから伸びる体の数
        foods: [],           // [{ kind, x, y, ttl }]（ttl は消えるまでのフレーム。apple は null）
        rocks: options.rocks ? options.rocks.map(r => ({ x: r.x, y: r.y })) : [],
        score: 0,
        eaten: 0,            // 食べたエサの数（3 種の合計）
        apples: 0,
        golds: 0,
        shrinks: 0,
        level: 1,
        maxLength: 0,
        acc: 0,              // 次に進むまでの数え
        log: [],
        emit: null
    };
    if (game.mode === 'stage') {
        game.stage = normalizeStage(options.stage);
        if (!options.rocks) game.rocks = stageWalls(game.stage);
    }
    if (game.mode === 'duo') {
        // 2匹は、上下に離れて、向かい合わない向きで始める
        if (!options.snake) game.snake = startSnake(14);
        game.mate = {
            snake: options.mate?.snake?.map(c => ({ x: c.x, y: c.y })) ?? Array.from({ length: START_LENGTH }, (_, i) => ({ x: 9 + i, y: 5 })),
            dir: options.mate?.dir ?? 'left', queue: [], grow: 0
        };
    }
    game.maxLength = game.snake.length;
    if (!options.rocks && game.mode === 'rocks') for (let i = 0; i < START_ROCKS; i++) placeRock(game);
    if (options.food) game.foods.push({ kind: 'apple', x: options.food.x, y: options.food.y, ttl: null });
    else if (!placeFood(game, 'apple')) game.phase = 'done';
    if (game.countdown <= 0 && game.phase === 'countdown') begin(game);
    return game;
}

function startSnake(y = Math.floor(ROWS / 2)) {
    return Array.from({ length: START_LENGTH }, (_, i) => ({ x: 6 - i, y }));
}

function begin(game) {
    game.phase = 'play';
    emit(game, { type: 'start' });
}

// ---------- 盤 ----------

export const wrapX = (x) => (x + COLS) % COLS;
export const wrapY = (y) => (y + ROWS) % ROWS;
export const rockAt = (game, x, y) => game.rocks.some(r => r.x === x && r.y === y);
export const foodAt = (game, x, y) => game.foods.find(f => f.x === x && f.y === y) ?? null;
export const actorsOf = (game) => (game.mate ? [game, game.mate] : [game]);
export const snakeAt = (game, x, y) => actorsOf(game).some(a => a.snake.some(c => c.x === x && c.y === y));

// ヘビ・岩・エサのどれもない場所の一覧（行の順）
function freeCells(game) {
    const taken = new Set();
    for (const actor of actorsOf(game)) for (const c of actor.snake) taken.add(c.y * COLS + c.x);
    for (const r of game.rocks) taken.add(r.y * COLS + r.x);
    for (const f of game.foods) taken.add(f.y * COLS + f.x);
    const out = [];
    for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) if (!taken.has(y * COLS + x)) out.push({ x, y });
    return out;
}

// エサを出す。空きがなければ false
function placeFood(game, kind) {
    const free = freeCells(game);
    if (!free.length) return false;
    const cell = free[Math.floor(game.rand() * free.length)];
    game.foods.push({ kind, x: cell.x, y: cell.y, ttl: kind === 'gold' ? GOLD_FRAMES : kind === 'shrink' ? SHRINK_FRAMES : null });
    return true;
}

// 岩を 1 つ置く（ヘビの近く・進む先・岩の隣・すみ・穴ができる所には置かない）。置けなければ false
function placeRock(game) {
    if (game.rocks.length >= MAX_ROCKS) return false;
    const head = game.snake[0];
    const [dx, dy] = DIRS[game.dir];
    const blocked = (x, y) => {
        if (game.mode !== 'warp' && (x < 0 || y < 0 || x >= COLS || y >= ROWS)) return true;
        return rockAt(game, wrapX(x), wrapY(y));
    };
    const candidates = freeCells(game).filter(({ x, y }) => {
        if (Math.abs(x - head.x) + Math.abs(y - head.y) < 5) return false;
        // 進む先の一直線（8 マス）には置かない
        for (let k = 1; k <= 8; k++) if (x === wrapX(head.x + dx * k) && y === wrapY(head.y + dy * k)) return false;
        // ヘビの体のすぐ隣には置かない
        for (const c of game.snake) if (Math.abs(c.x - x) <= 1 && Math.abs(c.y - y) <= 1) return false;
        // 岩の隣（斜めも）には置かない（岩がかたまって、行き止まりを作らない）
        for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) if ((ox || oy) && rockAt(game, x + ox, y + oy)) return false;
        // まわり 4 方向のうち 2 つ以上がふさがる場所（すみ・岩と壁のすきま）には置かない
        let walls = 0;
        for (const [cx, cy] of Object.values(DIRS)) if (blocked(x + cx, y + cy)) walls++;
        return walls < 2;
    });
    if (!candidates.length) return false;
    const cell = candidates[Math.floor(game.rand() * candidates.length)];
    game.rocks.push(cell);
    return true;
}

// ---------- 1 マス進む ----------

function finish(game, phase, reason, crash = null) {
    game.phase = phase;
    game.reason = reason;
    game.crash = crash;
    for (const actor of actorsOf(game)) actor.queue.length = 0;
    emit(game, { type: phase, reason, crash, summary: summary(game) });
}

function eat(game, food, actor) {
    game.foods = game.foods.filter(f => f !== food);
    const gained = FOOD_POINTS[food.kind] * game.level;
    game.score += gained;
    game.eaten++;
    actor.grow += FOOD_GROW[food.kind];
    if (food.kind === 'apple') game.apples++;
    else if (food.kind === 'gold') game.golds++;
    else game.shrinks++;
    emit(game, { type: 'eat', kind: food.kind, x: food.x, y: food.y, gained });
}

// 短くなる実：しっぽ側を SHRINK_AMOUNT 個、MIN_LENGTH を下回らない範囲で減らす
function shrinkTail(game, actor) {
    const removed = [];
    while (removed.length < SHRINK_AMOUNT && actor.snake.length > MIN_LENGTH) removed.push(actor.snake.pop());
    actor.grow = 0;
    emit(game, { type: 'shrink', removed });
}

// 2匹のときは、同時に進む（1匹ずつ調べてから、まとめて動かす）
function advance(game) {
    const moves = [];
    for (const actor of actorsOf(game)) {
        if (actor.queue.length) actor.dir = actor.queue.shift();
        const [dx, dy] = DIRS[actor.dir];
        const head = actor.snake[0];
        let x = head.x + dx;
        let y = head.y + dy;
        if (game.mode === 'warp') {
            x = wrapX(x);
            y = wrapY(y);
        } else if (x < 0 || y < 0 || x >= COLS || y >= ROWS) {
            return finish(game, 'over', 'wall', { x, y });
        }
        if (rockAt(game, x, y)) return finish(game, 'over', 'rock', { x, y });
        const food = foodAt(game, x, y);
        const willGrow = actor.grow > 0 || (food !== null && FOOD_GROW[food.kind] > 0);
        moves.push({ actor, x, y, food, willGrow });
    }
    for (const { actor, x, y } of moves) {
        for (const other of moves) {
            // しっぽは、伸びないときは先に空くので、ぶつからない
            const body = other.actor.snake;
            const length = other.willGrow ? body.length : body.length - 1;
            for (let i = 0; i < length; i++) {
                if (body[i].x === x && body[i].y === y) return finish(game, 'over', other.actor === actor ? 'self' : 'mate', { x, y });
            }
            if (other.actor !== actor && other.x === x && other.y === y) return finish(game, 'over', 'mate', { x, y });
        }
    }

    for (const { actor, x, y, food } of moves) {
        actor.snake.unshift({ x, y });
        if (food) eat(game, food, actor);
        if (actor.grow > 0) actor.grow--;
        else actor.snake.pop();
        if (food?.kind === 'shrink') shrinkTail(game, actor);
        game.maxLength = Math.max(game.maxLength, actor.snake.length);
    }
    emit(game, { type: 'step' });
    const eaten = moves.filter(m => m.food);
    if (!eaten.length) return;
    if (game.mode === 'stage' && game.apples >= STAGE_GOAL) return finish(game, 'done', 'clear');

    if (eaten.some(m => m.food.kind === 'apple')) {
        if (!placeFood(game, 'apple')) return finish(game, 'done', 'full');
        // 金のエサ・短くなる実は、同時に 1 つだけ。乱数は、出す出さないにかかわらず同じだけ使う
        const roll = game.rand();
        if (!game.foods.some(f => f.kind !== 'apple')) {
            const longest = Math.max(...actorsOf(game).map(a => a.snake.length));
            const kind = roll < GOLD_CHANCE ? 'gold' : roll < GOLD_CHANCE + SHRINK_CHANCE && longest >= SHRINK_MIN_LENGTH ? 'shrink' : null;
            if (kind && placeFood(game, kind)) emit(game, { type: 'special', kind });
        }
    }
    const level = levelOf(game.eaten);
    if (level > game.level) {
        game.level = level;
        emit(game, { type: 'level', level });
        if (game.mode === 'rocks') {
            let added = 0;
            for (let i = 0; i < ROCKS_PER_LEVEL; i++) if (placeRock(game)) added++;
            if (added) emit(game, { type: 'rocks', added });
        }
    }
}

// ---------- 操作 ----------

function execute(game, command) {
    if (command.type !== 'turn' || !DIRS[command.dir]) return false;
    const actor = command.who === 1 ? game.mate : game;
    if (!actor) return false;
    const last = actor.queue.length ? actor.queue[actor.queue.length - 1] : actor.dir;
    if (command.dir === last || command.dir === OPPOSITE[last]) return false;   // 同じ向き・すぐ引き返す向きは受け付けない
    if (actor.queue.length >= MAX_QUEUE) return false;
    actor.queue.push(command.dir);
    emit(game, { type: 'turn', dir: command.dir });
    return true;
}

/**
 * 操作を 1 つ入れる。遊んでいるとき（phase が 'play'）だけ受け付け、時刻（フレーム）といっしょに記録する
 * 返り値：向きが受け付けられたか（同じ向き・逆向き・キューがいっぱいは false。記録には残す）
 */
export function applyCommand(game, command) {
    if (game.phase !== 'play') return false;
    game.log.push({ t: game.frame, ...command });
    return execute(game, command);
}

// ---------- 1 フレーム ----------

// 今の進む間隔（フレーム）
export const currentInterval = (game) => stepInterval(game.speed, game.eaten);

export function step(game) {
    if (game.phase === 'countdown') {
        game.frame++;
        game.countdown--;
        if (game.countdown <= 0) begin(game);
        return;
    }
    if (game.phase !== 'play') return;
    game.frame++;
    game.t++;
    // 金のエサ・短くなる実は、時間が来ると消える
    for (const food of [...game.foods]) {
        if (food.ttl === null) continue;
        food.ttl--;
        if (food.ttl <= 0) {
            game.foods = game.foods.filter(f => f !== food);
            emit(game, { type: 'expire', kind: food.kind });
        }
    }
    game.acc++;
    const interval = currentInterval(game);
    if (game.acc >= interval) {
        game.acc -= interval;
        advance(game);
    }
}

/**
 * 記録から同じ局面を作り直す。log は applyCommand が残したもの
 * options.maxFrames：このフレームまで進める（途中の局面を作り直すとき。省くと、終わるまで）
 */
export function replay(seed, mode, speed, log, options = {}) {
    const game = createGame(seed, mode, speed, options);
    const limit = options.maxFrames ?? 60 * 60 * 60;
    let index = 0;
    for (;;) {
        // その時刻の操作を入れてから、1 フレーム進める（limit の時刻の操作までは入れる）
        while (index < log.length && log[index].t <= game.frame) {
            const { t, ...command } = log[index++];
            applyCommand(game, command);
        }
        if (game.phase === 'over' || game.phase === 'done' || game.frame >= limit) break;
        step(game);
    }
    return game;
}

// 結果（画面の結果・記録に使う）
export function summary(game) {
    return {
        mode: game.mode,
        speed: game.speed,
        score: game.score,
        length: game.snake.length,
        maxLength: game.maxLength,
        eaten: game.eaten,
        golds: game.golds,
        shrinks: game.shrinks,
        level: game.level,
        frames: game.t,
        seconds: game.t / FPS,
        reason: game.reason,
        full: game.phase === 'done' && game.reason !== 'clear',
        ...(game.mode === 'stage' && { stage: game.stage, cleared: game.reason === 'clear' }),
        ...(game.mate && { mateLength: game.mate.snake.length })
    };
}

// 一時停止の「最初から」を2回押しにするか（始まって、まだ終わっていないゲーム）
export const restartLoses = (game) => game?.phase === 'play';
