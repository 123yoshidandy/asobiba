/**
 * オンライン（同じコースのタイムを競う）のための、solo-race-kit の adapter（DOM に触れない）
 * サーバーのゲームの定義（server/src/game-definition.js）と、画面（online.js）の両方が使う
 *
 * 全員が同じコースをひとりで走る（CPU の車は出さない）。ゴールした人は早い順、していない人は進んだ道のりの順
 * 記録（race-log.js）の操作は1文字（A〜F：ハンドル3通り × ブレーキの有無）。進行は四則と平方根と表だけなので、端末とサーバーで同じ結果になる
 */

import {
    FPS, LAPS, COURSE_IDS, courseName, courseOf, createGame, applyCommand, step, drive, progressOf, timeText
} from './game.js';
import { createRaceLog } from './race-log.js';

export const RACE_MINUTES = [3, 5];
const BASE = 100000; // ゴールした人の点は BASE − 時間（刻み）

export const raceSettingsOptions = [
    { key: 'course', label: 'コース', options: COURSE_IDS.map(id => ({ value: id, label: courseName(id) })) },
    { key: 'minutes', label: '時間', options: RACE_MINUTES.map(n => ({ value: n, label: `${n}分` })) }
];

export const formatMeasure = (m) => (m.cleared ? timeText(BASE - m.score) : `${m.lap}周目 ${m.percent}%`);

const raceLog = createRaceLog('[A-F]');
const encode = ([frame, steer, brake]) => [frame, 'ABCDEF'[(steer + 1) * 2 + brake]];
const decode = (op) => {
    const n = 'ABCDEF'.indexOf(op);
    return { type: 'drive', steer: Math.floor(n / 2) - 1, brake: n % 2 === 1 };
};

// ---- CPU（1手は 30 刻み）----

const CPU_TICKS = 30;

function cpuStep(game, { level }) {
    if (game.phase !== 'play') return false;
    for (let i = 0; i < CPU_TICKS && game.phase === 'play'; i++) {
        const car = game.cars[0];
        const plan = drive(game, car, level);
        const fast = Math.sqrt(car.vx * car.vx + car.vy * car.vy) > plan.top + 0.5;
        applyCommand(game, { type: 'drive', steer: plan.steer, brake: plan.brake || fast });
        step(game);
    }
    return true;
}

// ---- adapter ----

const adapter = {
    order: 'score',
    seedless: true,
    diffLog: true,
    maxLogChars: 64000,

    settings: {
        defaults: () => ({ course: COURSE_IDS[0], minutes: 3 }),
        validate(next) {
            if (!COURSE_IDS.includes(next.course)) throw new Error('コースの指定が正しくありません');
            const minutes = Number(next.minutes);
            if (!RACE_MINUTES.includes(minutes)) throw new Error(`時間は ${RACE_MINUTES.join('・')} 分から選んでください`);
            return { course: next.course, minutes };
        }
    },

    timeLimitMs: (settings) => settings.minutes * 60000,

    // コースは設定だけで決まるので、シードは使わない
    create: ({ settings }) => createGame({ course: settings.course, rivals: 0 }),

    logOf: (game) => raceLog.write(game, game.frame, encode),

    logBoundary: (log, from, to) => raceLog.boundary(log, from, to),

    replay({ settings, log }) {
        const entries = raceLog.read(log);
        const last = entries.length ? entries[entries.length - 1][0] : 0;
        if (last > settings.minutes * 60 * FPS + 2 * FPS) throw new Error('記録が制限時間より長いです');
        const game = adapter.create({ settings });
        for (const [frame, op] of entries) {
            while (game.frame < frame) {
                if (game.phase !== 'play') throw new Error('記録の時間が合いません');
                step(game);
            }
            if (op === 'S') continue;
            if (!applyCommand(game, decode(op))) throw new Error('記録の操作が正しくありません');
        }
        raceLog.adopt(game, log, last);
        return game;
    },

    measure(game) {
        const car = game.cars[0];
        const total = courseOf(game.course).length * LAPS;
        const progress = Math.max(0, progressOf(game, car));
        return {
            score: car.finish ? BASE - car.finish : Math.floor(progress),
            lap: Math.min(LAPS, Math.max(1, car.lap + 1)),
            percent: car.finish ? 100 : Math.min(99, Math.floor(progress * 100 / total)),
            done: game.phase !== 'play',
            cleared: car.finish > 0
        };
    },

    cpu: { step: cpuStep, msPerStep: () => (CPU_TICKS / FPS) * 1000 }
};

export default adapter;
