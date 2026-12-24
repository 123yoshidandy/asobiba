/**
 * オンライン（同じ玉の順で得点を競う）のための、solo-race-kit の adapter（DOM に触れない）
 * サーバーのゲームの定義（server/src/game-definition.js）と、画面（online.js）の両方が使う
 *
 * 全員が同じシードで「ひとりで」の形を遊び、制限時間のあいだの得点で並ぶ。出る所がふさがったら、その得点で確定する（対戦・連鎖の問題は使わない）
 * 記録（race-log.js）の操作は1文字：L・R（左右）、A・C（左回り・右回り）、D・U（速く落とすを押す・離す）、H（一気に落とす）
 * 始まりの 3 秒の数えは、オンラインの待ちで済むので飛ばす（刻みは数え終わりの直前から）
 * CPU は、対戦の CPU と同じ読みで置く（ときどきでたらめに置く）
 */

import { FPS, COUNTDOWN, createGame, applyCommand, step } from './game.js';
import { createBrain, think } from './driver.js';
import { placements } from './cpu-player.js';
import { createRaceLog } from './race-log.js';

export const RACE_MINUTES = [2, 3, 5];
const SLACK_FRAMES = 2 * FPS;
const START = COUNTDOWN - 1;

export const raceSettingsOptions = [
    { key: 'minutes', label: '時間', options: RACE_MINUTES.map(n => ({ value: n, label: `${n}分` })) }
];

export const formatMeasure = (measure) => `${measure.score}点 ${measure.chain}連鎖`;

const raceLog = createRaceLog('[LRACDUH]');

const COMMANDS = {
    L: { type: 'move', dir: -1 }, R: { type: 'move', dir: 1 }, A: { type: 'rotate', dir: -1 }, C: { type: 'rotate', dir: 1 },
    D: { type: 'soft', down: true }, U: { type: 'soft', down: false }, H: { type: 'hard' }
};

function encode([frame, , type, arg]) {
    const op = type === 'move' ? (arg === 1 ? 'R' : 'L') : type === 'rotate' ? (arg === 1 ? 'C' : 'A') : type === 'soft' ? (arg === 1 ? 'D' : 'U') : 'H';
    return [frame - START, op];
}

function create({ seed, settings }) {
    const game = createGame(seed, 'solo');
    game.frame = START;
    game.raceEnd = START + settings.minutes * 60 * FPS;   // CPU は、ここを超えて進めない
    return game;
}

// CPU の考え（ゲームごと）と、でたらめに置く割合
const brains = new WeakMap();
const MISS = { easy: 0.3, normal: 0.12, strong: 0.03 };

function cpuStep(game, { level, random }) {
    if (game.phase === 'over' || game.frame >= game.raceEnd) return false;
    let brain = brains.get(game);
    if (!brain) brains.set(game, brain = createBrain(level, 0));
    const player = game.players[0];
    const before = player.pieces;
    let missed = false;
    for (let i = 0; i < 20 * FPS && game.phase !== 'over' && game.frame < game.raceEnd && player.pieces === before; i++) {
        think(game, brain);
        if (!missed && brain.n === player.n && player.state === 'fall') {
            missed = true;
            if (random() < (MISS[level] ?? MISS.normal)) {
                const options = placements(player.board);
                if (options.length) brain.target = options[Math.floor(random() * options.length)];
            }
        }
        step(game);
    }
    return true;
}

const adapter = {
    order: 'score',
    diffLog: true,

    settings: {
        defaults: () => ({ minutes: 3 }),
        validate(next) {
            const minutes = Number(next.minutes);
            if (!RACE_MINUTES.includes(minutes)) throw new Error(`時間は ${RACE_MINUTES.join('・')} 分から選んでください`);
            return { minutes };
        }
    },

    timeLimitMs: (settings) => settings.minutes * 60000,

    create,

    logOf: (game) => raceLog.write(game, game.frame - START, encode),

    logBoundary: (log, from, to) => raceLog.boundary(log, from, to),

    replay({ seed, settings, log }) {
        const entries = raceLog.read(log);
        const last = entries.length ? entries[entries.length - 1][0] : 0;
        if (last > settings.minutes * 60 * FPS + SLACK_FRAMES) throw new Error('記録が制限時間より長いです');
        const game = create({ seed, settings });
        for (const [t, op] of entries) {
            while (game.frame - START < t) {
                if (game.phase === 'over') throw new Error('記録の時間が合いません');
                step(game);
            }
            if (op !== 'S' && !applyCommand(game, { ...COMMANDS[op], p: 0 })) throw new Error('記録に正しくない操作があります');
        }
        raceLog.adopt(game, log, last);
        return game;
    },

    measure: (game) => ({ score: game.players[0].score, done: game.phase === 'over', cleared: false, chain: game.players[0].maxChain, pieces: game.players[0].pieces }),

    cpu: {
        step: cpuStep,
        msPerStep: (level) => ({ easy: 6500, normal: 1900, strong: 1400 }[level] ?? 1900)
    }
};

export default adapter;
