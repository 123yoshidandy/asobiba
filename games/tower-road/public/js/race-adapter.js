/**
 * オンライン（同じ面で守りの得点を競う）のための、solo-race-kit の adapter（DOM に触れない）
 * サーバーのゲームの定義（server/src/game-definition.js）と、画面（online.js）の両方が使う
 *
 * 全員が同じ面・難しさで遊ぶ（乱数はない）。得点は、守りきった波の数×1000＋残り体力×10（1波も守っていなければ 0）。体力がなくなる・10波を守りきったら確定する
 * 記録（race-log.js）の操作：W（波を始める）、B＋横・縦・塔の番号（建てる）、U＋横・縦（強くする）、L＋横・縦（売る）。刻みは波の間だけ進む
 * CPU は、道に多く届くマスに塔を建てて、波を始める
 */

import {
    TPS, TOWERS, TOWER_KINDS, DIFFICULTIES, DIFFICULTY_LABELS, createGame, applyCommand, step, isOver, towerAt, upgradeCost
} from './game.js';
import { MAPS, COLS, ROWS, isRoad } from './maps.js';
import { createRaceLog } from './race-log.js';

export const RACE_MINUTES = [5, 10, 15];
const SLACK_TICKS = 2 * TPS;

export const raceSettingsOptions = [
    { key: 'map', label: '面', options: MAPS.map(m => ({ value: m.id, label: m.name })) },
    { key: 'difficulty', label: '難しさ', options: DIFFICULTIES.map(id => ({ value: id, label: DIFFICULTY_LABELS[id] })) },
    { key: 'minutes', label: '時間', options: RACE_MINUTES.map(n => ({ value: n, label: `${n}分` })) }
];

export const formatMeasure = (measure) => `${measure.wave}波 ♥${measure.lives}`;

const raceLog = createRaceLog('W|B[0-7][0-9a][0-3]|[UL][0-7][0-9a]');

function encode([tick, command]) {
    if (command.type === 'start') return [tick, 'W'];
    const cell = `${command.x}${command.y.toString(36)}`;
    if (command.type === 'build') return [tick, `B${cell}${TOWER_KINDS.indexOf(command.kind)}`];
    return [tick, `${command.type === 'upgrade' ? 'U' : 'L'}${cell}`];
}

function decode(op) {
    if (op === 'W') return { type: 'start' };
    const x = parseInt(op[1], 36);
    const y = parseInt(op[2], 36);
    if (op[0] === 'B') return { type: 'build', x, y, kind: TOWER_KINDS[Number(op[3])] };
    return { type: op[0] === 'U' ? 'upgrade' : 'sell', x, y };
}

// ---- CPU（1手は、建てる・強くする・波を始める・1秒進めるのどれか）----

// 道に多く届く順の、草地のマス
function spots(map) {
    const cells = [];
    for (let y = 0; y < ROWS; y++) {
        for (let x = 0; x < COLS; x++) {
            if (isRoad(map, x, y)) continue;
            let near = 0;
            for (let ry = 0; ry < ROWS; ry++) {
                for (let rx = 0; rx < COLS; rx++) {
                    if (isRoad(map, rx, ry) && (rx - x) * (rx - x) + (ry - y) * (ry - y) <= 5) near++;
                }
            }
            cells.push({ x, y, near });
        }
    }
    return cells.sort((a, b) => b.near - a.near || a.y - b.y || a.x - b.x);
}

const PLAN = ['rapid', 'splash', 'slow', 'rapid', 'splash', 'far'];

function build(game, level, random) {
    const free = spots(game.map).filter(c => !towerAt(game, c.x, c.y));
    if (level === 'easy') {
        if (random() < 0.5 || game.towers.length >= 6) return false;
        const cell = free[Math.floor(random() * free.length)];
        return applyCommand(game, { type: 'build', x: cell.x, y: cell.y, kind: 'rapid' });
    }
    // 塔が増えたら、建てるより先に強くする
    if (game.towers.length >= (level === 'strong' ? 7 : 10)) {
        const target = game.towers.find(t => upgradeCost(t) !== null && upgradeCost(t) <= game.gold);
        if (target) return applyCommand(game, { type: 'upgrade', x: target.x, y: target.y });
        if (game.towers.some(t => upgradeCost(t) !== null)) return false;
    }
    const kind = PLAN[game.towers.length % PLAN.length];
    if (!free.length || game.gold < TOWERS[kind].cost) return false;
    const cell = free[level === 'strong' ? 0 : Math.floor(random() * Math.min(8, free.length))];
    return applyCommand(game, { type: 'build', x: cell.x, y: cell.y, kind });
}

function cpuStep(game, { level, random }) {
    if (isOver(game)) return false;
    if (build(game, level, random)) return true;
    if (game.phase === 'build') return applyCommand(game, { type: 'start' });
    for (let i = 0; i < TPS && game.phase === 'wave'; i++) step(game);
    return true;
}

// ---- adapter ----

const scoreOf = (game) => (game.wave ? game.wave * 1000 + game.lives * 10 : 0);

const adapter = {
    order: 'score',
    diffLog: true,
    seedless: true,   // 乱数を使わない（面と難しさだけで決まる）

    settings: {
        defaults: () => ({ map: MAPS[0].id, difficulty: 'normal', minutes: 10 }),
        validate(next) {
            if (!MAPS.some(m => m.id === next.map)) throw new Error('面の指定が正しくありません');
            if (!DIFFICULTIES.includes(next.difficulty)) throw new Error('難しさの指定が正しくありません');
            const minutes = Number(next.minutes);
            if (!RACE_MINUTES.includes(minutes)) throw new Error(`時間は ${RACE_MINUTES.join('・')} 分から選んでください`);
            return { map: next.map, difficulty: next.difficulty, minutes };
        }
    },

    timeLimitMs: (settings) => settings.minutes * 60000,

    create: ({ settings }) => createGame(settings.map, settings.difficulty),

    logOf: (game) => raceLog.write(game, game.tick, encode),

    logBoundary: (log, from, to) => raceLog.boundary(log, from, to),

    replay({ settings, log }) {
        const entries = raceLog.read(log);
        const last = entries.length ? entries[entries.length - 1][0] : 0;
        // 早送り（2倍）があるので、刻みは時間の 2 倍まで
        if (last > settings.minutes * 60 * TPS * 2 + SLACK_TICKS) throw new Error('記録が制限時間より長いです');
        const game = createGame(settings.map, settings.difficulty);
        for (const [tick, op] of entries) {
            while (game.tick < tick) {
                if (game.phase !== 'wave') throw new Error('記録の時間が合いません');
                step(game);
            }
            if (op !== 'S' && !applyCommand(game, decode(op))) throw new Error('記録に正しくない操作があります');
        }
        raceLog.adopt(game, log, last);
        return game;
    },

    measure: (game) => ({ score: scoreOf(game), done: isOver(game), cleared: game.phase === 'won', wave: game.wave, lives: game.lives }),

    cpu: {
        step: cpuStep,
        msPerStep: (level) => ({ easy: 1300, normal: 1100, strong: 1000 }[level] ?? 1100)
    }
};

export default adapter;
