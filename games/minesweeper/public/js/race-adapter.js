/**
 * オンライン（同じ盤を、先に開け切るのを競う）のための、マインスイーパーのつなぎ（solo-race-kit の adapter。DOM に触れない）
 * サーバーのゲームの定義（server/src/game-definition.js）と、画面（online.js）の両方が使う
 *
 * 型 A「上がりの早さ」（order: 'clear'）：全員が同じ盤を、制限時間のあいだ遊ぶ。地雷でないマスをすべて開けた人を、確定の早い順に先に並べる
 * 開け切れなかった人（地雷を踏んだ人・時間切れ）は、開けたマスの多い順
 *
 * 盤：最初に開けるマスをシードから決めて、開けた状態で始める（今日の問題と同じ。だれが最初にどこを開けても、地雷の置き方が変わらず、全員が同じ盤になる）
 *   地雷はシードから決まるので、端末を調べれば位置は分かる（伏せ情報は端末に渡る。不正はできるが、そのまま遊べる、と割り切る）
 * 記録は、操作を並べた文字列：開く 'o<マス>;'・旗など 'm<マス>.<印>;'・まわりを開ける 'c<マス>;'
 *   地雷の置き方を選ぶ layout は受けない（運に頼らず解ける盤の探索は、オンラインでは使わない。選べると、好きな置き方にできてしまう）
 *   「元に戻す」・ヒントはオンラインでは使わない（記録に残らない）
 */

import { createGame, applyCommand, replay as replayGame, randomCell, LEVELS, LEVEL_IDS, isFlag, frontier } from './game.js';
import { deduce, viewOf, pickLayout } from './solver.js';

export const RACE_MINUTES = [3, 5, 10];
const RACE_LOG = /^(?:o\d{1,4};|c\d{1,4};|m\d{1,4}\.[0-4];)*$/;
const START_SALT = 0x5BD1E995;

export const raceSettingsOptions = [
    { key: 'level', label: '難しさ', options: LEVEL_IDS.map(id => ({ value: id, label: LEVELS[id].label })) },
    { key: 'minutes', label: '時間', options: RACE_MINUTES.map(n => ({ value: n, label: `${n}分` })) },
    { key: 'torus', label: '端がつながる盤', options: [{ value: 'off', label: 'なし' }, { value: 'on', label: 'あり' }] },
    { key: 'hex', label: '六角の盤', options: [{ value: 'off', label: 'なし' }, { value: 'on', label: 'あり' }] },
    { key: 'multi', label: '1マスに地雷が複数', options: [{ value: 'off', label: 'なし' }, { value: 'on', label: 'あり（最大3）' }] },
    { key: 'path', label: '道をたどる', options: [{ value: 'off', label: 'なし' }, { value: 'on', label: 'あり' }] },
    { key: 'liar', label: 'うそつきの数字', options: [{ value: 'off', label: 'なし' }, { value: 'on', label: 'あり（±1）' }] }
];

// 部屋の設定から、盤の変え方（設定がない部屋は、今までの盤）
const rulesOf = (settings) => ({ torus: settings.torus === 'on', multi: settings.multi === 'on', hex: settings.hex === 'on', path: settings.path === 'on', liar: settings.liar === 'on' });

// うそつきは、運に頼らず解ける置き方をシードから選ぶ（同じシードなら、サーバーも端末も同じ置き方）
const layouts = new Map();
function layoutOf(seed, settings) {
    if (settings.liar !== 'on') return null;
    const key = `${seed}:${settings.level}`;
    if (!layouts.has(key)) {
        if (layouts.size > 100) layouts.clear();
        layouts.set(key, pickLayout(seed, settings.level, startCell(seed, settings.level), { limit: 400, liar: true }).layout);
    }
    return layouts.get(key);
}

// 結果の短い文（帯と結果の窓）。boom：地雷を踏んだ
export const formatMeasure = (measure) => {
    if (measure.cleared) return 'クリア';
    return `${measure.score}/${measure.total}マス${measure.boom ? '・地雷' : ''}`;
};

// 最初に開けるマス（シードから決まる）
export const startCell = (seed, level) => randomCell(level, (seed ^ START_SALT) >>> 0);

// 操作 ⇔ 記録の1項目
export function encodeCommand(command) {
    if (command.type === 'open') return `o${command.i};`;
    if (command.type === 'chord') return `c${command.i};`;
    return `m${command.i}.${command.mark};`;
}

export function decodeLog(log) {
    const out = [];
    for (const token of log.match(/[^;]+;/g) ?? []) {
        const body = token.slice(1, -1);
        if (token[0] === 'o') out.push({ type: 'open', i: Number(body) });
        else if (token[0] === 'c') out.push({ type: 'chord', i: Number(body) });
        else {
            const [i, mark] = body.split('.');
            out.push({ type: 'mark', i: Number(i), mark: Number(mark) });
        }
    }
    return out;
}

// CPU が先に開けると分かっている安全なマス（局面ごとに、決まった分を使い切るまで推理し直さない。安全なマスは、あとから危なくならない）
const queues = new WeakMap();

function nextSafe(game) {
    let queue = queues.get(game);
    if (queue) queue = queue.filter(i => !game.opened[i]);
    const next = game.path ? frontier(game) : null; // 道をたどる盤は、道のとなりだけ開けられる
    if (!queue?.length || (next && !queue.some(i => next.has(i)))) queue = [...deduce(viewOf(game), { maxNodes: 2000 }).safe.keys()].filter(i => !game.opened[i]);
    queues.set(game, queue);
    if (!next) return queue.length ? queue.shift() : null;
    const k = queue.findIndex(i => next.has(i));
    return k < 0 ? null : queue.splice(k, 1)[0];
}

// 当てずっぽうに開けるマス（旗のないマスから、でたらめに。確実な手がないときだけ使う）
function guess(game, random) {
    const closed = [];
    const next = game.path ? frontier(game) : null;
    for (let i = 0; i < game.cols * game.rows; i++) if (!game.opened[i] && !isFlag(game.marks[i]) && (!next || next.has(i))) closed.push(i);
    return closed.length ? closed[Math.floor(random() * closed.length)] : null;
}

const adapter = {
    order: 'clear',
    maxLogChars: 12000,

    settings: {
        defaults: () => ({ level: 'beginner', minutes: 3, torus: 'off', multi: 'off', hex: 'off', path: 'off', liar: 'off' }),
        validate(next) {
            if (!LEVEL_IDS.includes(next.level)) throw new Error('難しさを選んでください');
            const minutes = Number(next.minutes);
            if (!RACE_MINUTES.includes(minutes)) throw new Error(`時間は ${RACE_MINUTES.join('・')} 分から選んでください`);
            const torus = next.torus ?? 'off';
            const multi = next.multi ?? 'off';
            const hex = next.hex ?? 'off';
            const path = next.path ?? 'off';
            const liar = next.liar ?? 'off';
            if (![torus, multi, hex, path, liar].every(value => value === 'on' || value === 'off')) throw new Error('盤の設定を選んでください');
            if (torus === 'on' && hex === 'on') throw new Error('六角の盤と端がつながる盤は、一緒に選べません');
            if (path === 'on' && [torus, multi, hex].includes('on')) throw new Error('道をたどる盤は、ほかの変わった盤と一緒に選べません');
            if (liar === 'on' && [torus, multi, hex, path].includes('on')) throw new Error('うそつきの数字は、ほかの変わった盤と一緒に選べません');
            return { level: next.level, minutes, torus, multi, hex, path, liar };
        }
    },

    timeLimitMs: (settings) => settings.minutes * 60000,

    create: ({ seed, settings }) => createGame({ seed, level: settings.level, start: startCell(seed, settings.level), layout: layoutOf(seed, settings), ...rulesOf(settings) }),

    // 通らない操作・layout つきの操作・形が違う記録は、正しくない記録として断る
    replay({ seed, settings, log }) {
        if (typeof log !== 'string' || !RACE_LOG.test(log)) throw new Error('記録の形が違います');
        const game = replayGame({ seed, level: settings.level, start: startCell(seed, settings.level), layout: layoutOf(seed, settings), ...rulesOf(settings), commands: decodeLog(log) });
        if (game.commands.map(encodeCommand).join('') !== log) throw new Error('記録が再現と合いません');
        return game;
    },

    logOf: (game) => game.commands.map(encodeCommand).join(''),

    measure: (game) => ({
        score: game.openedCount,
        done: game.status === 'won' || game.status === 'lost',
        cleared: game.status === 'won',
        boom: game.status === 'lost',
        total: game.safeTotal
    }),

    cpu: {
        // 確実に安全なマスを開ける。なければ当てずっぽう。やさしいは、ときどき確実な手があっても当てずっぽうに開ける
        step(game, { level, random }) {
            if (game.status !== 'playing') return false;
            const careless = level === 'easy' && random() < 0.08;
            const safe = careless ? null : nextSafe(game);
            const cell = safe ?? guess(game, random);
            if (cell === null) return false;
            return applyCommand(game, { type: 'open', i: cell }).ok;
        },
        // 1手にかかる時間（ミリ秒）。盤が大きいほどかかる
        msPerStep: (level, settings) => {
            const base = ({ easy: 1600, normal: 1000, strong: 650 })[level] ?? 1000;
            return base * (({ beginner: 1, intermediate: 1.3, expert: 1.6 })[settings?.level] ?? 1);
        }
    }
};

export default adapter;
