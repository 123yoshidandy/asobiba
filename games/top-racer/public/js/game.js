/**
 * 上から見たコースのレース（DOM に触れない）
 * 60 分の 1 秒の固定の刻みで進める。使う計算は四則と平方根だけ（向きは trig.js の表）なので、
 * 同じシードと操作の記録から、どの端末でも同じレースになる
 * 操作（applyCommand）：{ type: 'drive', steer: -1|0|1（左・まっすぐ・右）, brake: true|false }。車は自分で加速する
 */

import { createRandom } from './random.js';
import { sin, cos, TURN } from './trig.js';
import { COURSE_IDS, courseOf, courseName } from './courses.js';

export { COURSE_IDS, courseOf, courseName };

export const FPS = 60;
export const LAPS = 3;
export const RIVALS = 3;
export const MAX_FRAMES = 5 * 60 * FPS;
export const LEVELS = ['easy', 'normal', 'strong'];
export const LEVEL_LABELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };
export const normalizeLevel = (level) => (LEVELS.includes(level) ? level : 'normal');
export const normalizeCourse = (course) => (COURSE_IDS.includes(course) ? course : COURSE_IDS[0]);

export const TOP_SPEED = 42;
const ACCEL = 20;
const BRAKE = 55;
const GRIP = 0.55;          // 1刻みで打ち消せる横滑りの速さ。これを超える曲がりは外へ滑る
const GRASS_SPEED = 17;
const TURN_RATE = 8;        // 1刻みで向きを変える量（1周 1024）
export const CAR_RADIUS = 1.7;
export const WALL = 2.5;    // 道の半分の幅の何倍で、壁に当たるか

// CPU の速さ：最高速と、曲がりで許す横向きの加速
const DRIVERS = {
    easy: { top: 29, corner: 22 },
    normal: { top: 34.5, corner: 28 },
    strong: { top: 40, corner: 34 }
};

const wrap = (i, n) => ((i % n) + n) % n;

// コースの中心線に対する位置：いちばん近い点（今の点の前後だけを探す）・道のりの中の位置・中心線からの距離
function locate(course, car) {
    const { line, tangents, step } = course;
    const n = line.length;
    let best = car.seg;
    let bestD = Infinity;
    for (let k = -5; k <= 8; k++) {
        const i = wrap(car.seg + k, n);
        const dx = car.x - line[i][0];
        const dy = car.y - line[i][1];
        const d = dx * dx + dy * dy;
        if (d < bestD) {
            best = i;
            bestD = d;
        }
    }
    const [px, py] = line[best];
    const [tx, ty] = tangents[best];
    const along = Math.max(-step, Math.min(step, (car.x - px) * tx + (car.y - py) * ty));
    return { seg: best, s: best * step + along, off: Math.sqrt(bestD), px, py };
}

function makeCar(course, slot, level, random) {
    const n = course.line.length;
    const back = 3 + slot * 2;
    const seg = wrap(n - back, n);
    const [px, py] = course.line[seg];
    const [tx, ty] = course.tangents[seg];
    const side = (slot % 2 ? 1 : -1) * course.half * 0.4;
    // 向き（表の中から、進む向きにいちばん近いもの）
    let dir = 0;
    let best = -2;
    for (let a = 0; a < TURN; a++) {
        const dot = cos(a) * tx + sin(a) * ty;
        if (dot > best) {
            best = dot;
            dir = a;
        }
    }
    return {
        x: px - ty * side, y: py + tx * side, vx: 0, vy: 0, dir, seg, s: seg * course.step, lap: -1, finish: 0, lapStart: 0, bestLap: 0,
        level, skill: 0.985 + random() * 0.03, lane: (random() - 0.5) * course.half * 0.9, off: false
    };
}

// rivals：相手の車の数（オンラインは 0 で、ひとりで走る）
export function createGame({ level = 'normal', seed = 1, course = COURSE_IDS[0], rivals = RIVALS } = {}) {
    const id = normalizeLevel(level);
    const track = courseOf(normalizeCourse(course));
    const random = createRandom(seed >>> 0);
    // 先頭の車はプレイヤー。並びは相手が前
    const count = Math.max(0, Math.min(RIVALS, rivals));
    const cars = [makeCar(track, count, null, random), ...Array.from({ length: count }, (_, i) => makeCar(track, i, id, random))];
    return {
        version: 1, level: id, course: track.id, seed: seed >>> 0, rivals: count, phase: 'play', frame: 0,
        steer: 0, brake: false, place: 0, cars, log: []
    };
}

export function applyCommand(state, command) {
    if (command?.type !== 'drive' || state.phase !== 'play' || ![-1, 0, 1].includes(command.steer) || typeof command.brake !== 'boolean') return false;
    if (command.steer === state.steer && command.brake === state.brake) return false;
    state.steer = command.steer;
    state.brake = command.brake;
    state.log.push([state.frame, command.steer, command.brake ? 1 : 0]);
    return true;
}

// CPU の運転（見るのは、コースと自分の車だけ）。{ steer, brake, top }
export function drive(state, car, level = car.level) {
    const course = courseOf(state.course);
    const { line, tangents, step, half } = course;
    const n = line.length;
    const spec = DRIVERS[normalizeLevel(level)];
    const top = spec.top * car.skill;
    const speed = Math.sqrt(car.vx * car.vx + car.vy * car.vy);
    // 先の曲がりの急さから、今出してよい速さを求める
    let allowed = top;
    for (let k = 0; k <= 18; k++) {
        const a = tangents[wrap(car.seg + k, n)];
        const b = tangents[wrap(car.seg + k + 3, n)];
        const bend = Math.sqrt((a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]));
        if (bend < 0.02) continue;
        const corner = spec.corner * (3 * step) / bend;
        const here = Math.sqrt(corner + 2 * BRAKE * 0.6 * Math.max(0, k * step - 4));
        if (here < allowed) allowed = here;
    }
    const i = wrap(car.seg + 3 + Math.round(speed * 0.12), n);
    const lane = car.lane * (car.off ? 0 : 1) * (half > 0 ? 1 : 0);
    const dx = line[i][0] - tangents[i][1] * lane - car.x;
    const dy = line[i][1] + tangents[i][0] * lane - car.y;
    const d = Math.sqrt(dx * dx + dy * dy) || 1;
    const cross = (cos(car.dir) * dy - sin(car.dir) * dx) / d;
    const front = (cos(car.dir) * dx + sin(car.dir) * dy) / d;
    const steer = cross > 0.06 || (front < 0 && cross >= 0) ? 1 : cross < -0.06 || front < 0 ? -1 : 0;
    return { steer, brake: speed > allowed + 1.5, top: Math.min(top, Math.max(12, allowed + 1.5)) };
}

function moveCar(state, course, car, input) {
    const speed = Math.sqrt(car.vx * car.vx + car.vy * car.vy);
    if (input.steer) {
        const rate = Math.max(4, Math.round(TURN_RATE * Math.min(1, speed / 16)));
        car.dir = wrap(car.dir + input.steer * rate, TURN);
    }
    const fx = cos(car.dir);
    const fy = sin(car.dir);
    let forward = car.vx * fx + car.vy * fy;
    let side = -car.vx * fy + car.vy * fx;
    const limit = car.off ? Math.min(GRASS_SPEED, input.top) : input.top;
    if (input.brake) forward = Math.max(Math.min(forward, 8), forward - BRAKE / FPS);
    else if (forward < limit) forward = Math.min(limit, forward + ACCEL / FPS);
    if (forward > limit) forward = Math.max(limit, forward - (car.off ? 40 : 14) / FPS);
    const grip = car.off ? GRIP * 0.6 : GRIP;
    const fix = Math.max(-grip, Math.min(grip, side * 0.25));
    side -= fix;
    forward -= Math.abs(side) * 0.004;
    car.vx = forward * fx - side * fy;
    car.vy = forward * fy + side * fx;
    car.x += car.vx / FPS;
    car.y += car.vy / FPS;
}

// 車どうしが重なったら、離して勢いを少し分ける
function bump(cars, emit) {
    for (let i = 0; i < cars.length; i++) {
        for (let j = i + 1; j < cars.length; j++) {
            const a = cars[i];
            const b = cars[j];
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const d = Math.sqrt(dx * dx + dy * dy);
            if (d >= CAR_RADIUS * 2 || d === 0) continue;
            const nx = dx / d;
            const ny = dy / d;
            const push = (CAR_RADIUS * 2 - d) / 2;
            a.x -= nx * push;
            a.y -= ny * push;
            b.x += nx * push;
            b.y += ny * push;
            const closing = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
            if (closing <= 0) continue;
            a.vx -= closing * 0.6 * nx;
            a.vy -= closing * 0.6 * ny;
            b.vx += closing * 0.6 * nx;
            b.vy += closing * 0.6 * ny;
            if (i === 0 && closing > 6) emit?.({ type: 'bump' });
        }
    }
}

function follow(state, course, car, index, emit) {
    let at = locate(course, car);
    const wall = course.half * WALL;
    if (at.off > wall) {
        const nx = (car.x - at.px) / at.off;
        const ny = (car.y - at.py) / at.off;
        car.x -= nx * (at.off - wall);
        car.y -= ny * (at.off - wall);
        const out = car.vx * nx + car.vy * ny;
        if (out > 0) {
            car.vx -= 1.3 * out * nx;
            car.vy -= 1.3 * out * ny;
            if (index === 0 && out > 6) emit?.({ type: 'bump' });
        }
        at = locate(course, car);
    }
    const before = car.s;
    car.seg = at.seg;
    car.s = at.s;
    car.off = at.off > course.half;
    // スタートの線をまたいだら周が変わる（逆向きなら戻る）
    if (before - car.s > course.length / 2) {
        car.lap++;
        if (car.lap >= 1) {
            const time = state.frame - car.lapStart;
            // 逆走して戻った分は数えない
            if (car.lap > (car.counted ?? 0)) {
                car.counted = car.lap;
                if (!car.bestLap || time < car.bestLap) car.bestLap = time;
                if (index === 0 && car.lap < LAPS) emit?.({ type: 'lap', lap: car.lap, time });
                car.lapStart = state.frame;
            }
        }
        if (car.lap >= LAPS && !car.finish) car.finish = state.frame;
    } else if (car.s - before > course.length / 2) {
        car.lap--;
    }
}

export const progressOf = (state, car) => car.lap * courseOf(state.course).length + car.s;

// 今の順位（ゴールした車は早い順、まだの車は進みの順）
export function placeOf(state, index = 0) {
    const me = state.cars[index];
    return 1 + state.cars.filter((car, i) => i !== index && (
        car.finish ? !me.finish || car.finish < me.finish : !me.finish && progressOf(state, car) > progressOf(state, me)
    )).length;
}

export function step(state, emit) {
    if (state.phase !== 'play') return;
    state.frame++;
    const course = courseOf(state.course);
    state.cars.forEach((car, i) => {
        const input = i === 0 ? { steer: state.steer, brake: state.brake, top: TOP_SPEED } : drive(state, car);
        moveCar(state, course, car, input);
    });
    bump(state.cars, emit);
    state.cars.forEach((car, i) => follow(state, course, car, i, emit));
    if (state.cars[0].finish || state.frame >= MAX_FRAMES) {
        state.place = placeOf(state);
        state.phase = 'over';
        emit?.({ type: 'over' });
    }
}

export const outcomeOf = (state) => ({ time: state.cars[0].finish, won: Boolean(state.cars[0].finish) && state.place === 1 });

export const timeText = (frames) => {
    const tenths = Math.floor(frames * 10 / FPS);
    const minutes = Math.floor(tenths / 600);
    const rest = ((tenths % 600) / 10).toFixed(1);
    return minutes ? `${minutes}分${rest.padStart(4, '0')}秒` : `${rest}秒`;
};

export function replay(options, log, frames) {
    const state = createGame(options);
    let at = 0;
    for (;;) {
        while (at < log.length && log[at][0] === state.frame) {
            const [, steer, brake] = log[at++];
            applyCommand(state, { type: 'drive', steer, brake: brake === 1 });
        }
        if (state.frame >= frames || state.phase !== 'play') return state;
        step(state);
    }
}

// 保存を読み直す。壊れた保存と、終わったレースは読まない
export function restore(saved) {
    if (saved?.version !== 1 || saved.phase !== 'play' || !LEVELS.includes(saved.level) || !COURSE_IDS.includes(saved.course)) return null;
    if (!Array.isArray(saved.log) || !Number.isInteger(saved.frame) || !Array.isArray(saved.cars) || saved.cars.length !== saved.rivals + 1) return null;
    const n = courseOf(saved.course).line.length;
    const sound = (car) => [car?.x, car?.y, car?.vx, car?.vy, car?.s, car?.lap].every(Number.isFinite)
        && Number.isInteger(car.seg) && car.seg >= 0 && car.seg < n && Number.isInteger(car.dir);
    return saved.cars.every(sound) ? JSON.parse(JSON.stringify(saved)) : null;
}
