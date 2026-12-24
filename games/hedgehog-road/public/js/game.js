/**
 * はりねずみの帰り道のルール（DOM に触れない）
 *
 * 60 分の 1 秒の固定の刻みで進める。横の位置は整数（1マス = 600）で、車と丸太の位置は刻みの数から決まる。
 * 乱数は面を作るときだけ、シードから使う。同じシードと難しさに、同じ刻みで同じ操作を入れれば、同じ結果になる（replay）
 * 操作（applyCommand）：{ type: 'move', dir }（0 前 / 1 右 / 2 後ろ / 3 左。1マス進む）
 */

import { nextRandom } from './random.js';

export const FPS = 60;
export const UNIT = 600;
export const COLS = 9;
export const ROWS = 11;                 // 0：出発の草地 1〜4：道 5：中ほどの草地 6〜9：川 10：巣
export const GOAL_ROW = ROWS - 1;
export const MIDDLE_ROW = 5;
export const PERIOD = 13 * UNIT;        // 車と丸太が一巡りする長さ
export const STAGES = 8;
export const TIME_LIMIT = 45;
export const HOP = 9;                   // 次に動けるまでの刻み
export const LEVELS = ['easy', 'normal', 'strong'];
export const LEVEL_LABELS = { easy: 'やさしい', normal: 'ふつう', strong: 'むずかしい' };
// speed：車と丸太の速さの倍率 / log：丸太の長さの足し / checkpoint：中ほどの草地から出直せる
export const RULES = {
    easy: { lives: 7, speed: 0.65, log: 1, cars: 0, checkpoint: true },
    normal: { lives: 5, speed: 1, log: 0, cars: 1, checkpoint: true },
    strong: { lives: 3, speed: 1.35, log: -1, cars: 2, checkpoint: false }
};
const READY = 45;
const START_X = 4 * UNIT;
const MAX_X = (COLS - 1) * UNIT;

export const normalizeLevel = (level) => (LEVELS.includes(level) ? level : 'normal');
export const laneType = (row) => (row >= 1 && row <= 4 ? 'road' : row >= 6 && row <= 9 ? 'river' : 'grass');

// 面の車と丸太（シードと面から決まる）
export function buildLanes(seed, stage, level) {
    const rule = RULES[level];
    let rng = (seed + stage * 7919) >>> 0;
    const random = (n) => {
        const { value, state } = nextRandom(rng);
        rng = state;
        return Math.floor(value * n);
    };
    const first = random(2) ? 1 : -1;
    return Array.from({ length: ROWS }, (_, row) => {
        const type = laneType(row);
        if (type === 'grass') return null;
        const dir = row % 2 ? first : -first;
        const base = (type === 'road' ? 8 + random(6) : 6 + random(4)) + stage * 0.7;
        const speed = Math.max(3, Math.round(base * rule.speed));
        const count = type === 'road' ? 2 + rule.cars + (stage >= 4 && random(2) ? 1 : 0) : 3;
        const items = Array.from({ length: count }, (_, i) => {
            const len = type === 'road' ? (random(4) === 0 ? 2 : 1) : Math.max(2, 3 + rule.log - (stage >= 3 ? random(2) : 0));
            return { at: Math.floor(i * PERIOD / count) + random(type === 'road' ? 600 : 300), len };
        });
        return { type, dir, speed, items };
    });
}

// frame の刻みでの、左端の位置（-4 マス 〜 9 マス）
export function itemX(lane, item, frame) {
    const raw = (item.at + lane.dir * lane.speed * frame) % PERIOD;
    return (raw < 0 ? raw + PERIOD : raw) - 4 * UNIT;
}

const newPlayer = (row) => ({ x: START_X, row, hop: 0, next: -1, face: 0 });

function setStage(state, stage) {
    state.stage = stage;
    state.lanes = buildLanes(state.seed, stage, state.level);
    state.checkpoint = 0;
    state.best = 0;
    respawn(state);
}

function respawn(state) {
    state.player = newPlayer(state.checkpoint);
    state.time = TIME_LIMIT * FPS;
    state.ready = READY;
}

export function createGame(seed, level = 'normal') {
    const lv = normalizeLevel(level);
    const state = { version: 1, seed: seed >>> 0, level: lv, phase: 'play', frame: 0, score: 0, lives: RULES[lv].lives, log: [] };
    setStage(state, 1);
    return state;
}

function hop(state, dir, emit) {
    const p = state.player;
    p.next = -1;
    p.face = dir;
    if (dir === 0 || dir === 2) {
        const row = p.row + (dir === 0 ? 1 : -1);
        if (row < 0 || row > GOAL_ROW) return;
        p.row = row;
        // 川の外では、マスにそろえる
        if (laneType(row) !== 'river') p.x = Math.max(0, Math.min(MAX_X, Math.round(p.x / UNIT) * UNIT));
    } else {
        const x = p.x + (dir === 1 ? UNIT : -UNIT);
        if (laneType(p.row) !== 'river' && (x < 0 || x > MAX_X)) return;
        p.x = x;
    }
    p.hop = HOP;
    emit?.({ type: 'hop' });
}

export function applyCommand(state, command) {
    if (command?.type !== 'move' || state.phase !== 'play') return false;
    const { dir } = command;
    if (!Number.isInteger(dir) || dir < 0 || dir > 3 || state.ready > 0) return false;
    state.log.push({ type: 'move', dir, frame: state.frame });
    state.player.next = dir;
    return true;
}

// 今いる場所で無事か。戻り値：null（無事）か、わけ
export function danger(state) {
    const p = state.player;
    const lane = state.lanes[p.row];
    if (!lane) return null;
    if (lane.type === 'road') {
        const hit = lane.items.some(item => {
            const x = itemX(lane, item, state.frame);
            return x < p.x + 480 && x + item.len * UNIT > p.x + 120;
        });
        return hit ? 'car' : null;
    }
    const center = p.x + UNIT / 2;
    if (center < 0 || center > COLS * UNIT) return 'away';
    const riding = lane.items.some(item => {
        const x = itemX(lane, item, state.frame);
        return center >= x - 120 && center <= x + item.len * UNIT + 120;
    });
    return riding ? null : 'water';
}

function lose(state, cause, emit) {
    state.lives--;
    emit?.({ type: 'lose', cause, x: state.player.x, row: state.player.row });
    if (state.lives <= 0) state.phase = 'over';
    else respawn(state);
}

// 1刻み進める
export function step(state, emit) {
    if (state.phase !== 'play') return;
    state.frame++;
    if (state.ready > 0) {
        state.ready--;
        return;
    }
    const p = state.player;
    const lane = state.lanes[p.row];
    if (lane?.type === 'river') p.x += lane.dir * lane.speed;
    if (p.hop > 0) p.hop--;
    if (p.hop === 0 && p.next >= 0) hop(state, p.next, emit);
    if (p.row > state.best) {
        state.score += 10 * (p.row - state.best);
        state.best = p.row;
    }
    if (p.row === GOAL_ROW) {
        state.score += 200 + Math.floor(state.time / FPS) * 5;
        if (state.stage >= STAGES) {
            state.phase = 'clear';
            state.score += state.lives * 500;
            emit?.({ type: 'clear' });
        } else {
            setStage(state, state.stage + 1);
            emit?.({ type: 'stage', stage: state.stage });
        }
        return;
    }
    if (RULES[state.level].checkpoint && p.row === MIDDLE_ROW) state.checkpoint = MIDDLE_ROW;
    state.time--;
    const cause = danger(state) ?? (state.time <= 0 ? 'time' : null);
    if (cause) lose(state, cause, emit);
}

export function replay(seed, level, log, frames) {
    const state = createGame(seed, level);
    let at = 0;
    while (state.phase === 'play') {
        while (at < log.length && log[at].frame === state.frame) applyCommand(state, log[at++]);
        if (state.frame >= frames) break;
        step(state);
    }
    return state;
}

// 保存を読み直す。壊れた保存と、終わった回は読まない
export function restore(saved) {
    if (saved?.version !== 1 || saved.phase !== 'play' || !LEVELS.includes(saved.level)) return null;
    if (!Array.isArray(saved.lanes) || saved.lanes.length !== ROWS || !Array.isArray(saved.log) || !saved.player) return null;
    return JSON.parse(JSON.stringify(saved));
}
