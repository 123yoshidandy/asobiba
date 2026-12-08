/**
 * CPU の強さ（ローカル対戦で選ぶ）
 * - ふつう：1手ごとに10% は、良い手を考えずに打つ（うっかり）。残りは cpu-player.js の戦略そのまま
 * - つよい：うっかりなしで、判断の境目（取る・置く・置けなくなる空きマス）の値が違う（TUNING）
 * - やさしい：1手ごとに85% は、良い手を考えずに打つ（山札を引くか、場のタイルを適当に取る・置ける所へ適当に置く・捨てる）。残りの15% だけふつうと同じ
 * 乱数はゲームのシードと手数から作るので、同じ局面では同じ手になる（「続きから」で再開しても変わらない）
 */

import { validPlacements } from './game.js';
import { chooseCpuCommand, isCpuTurn, TUNING } from './cpu-player.js';
import { createRandom } from './random.js';

export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };
export const DEFAULT_LEVEL = 'normal';
const CARELESS_RATE = { easy: 0.85, normal: 0.1 }; // 1手ごとに、良い手を考えずに打つ割合（つよいは 0）

export const isLevel = (level) => Object.hasOwn(LEVELS, level);

// 旧い強さの id（hard・expert・practice など）を今の id に読み替える（保存した設定や遊びかけを読むときに通す）
const LEVEL_ALIASES = { hard: 'strong', expert: 'strong', master: 'strong', practice: 'easy', novice: 'easy', '見習い': 'easy' };
export function normalizeLevel(id) {
    if (isLevel(id)) return id;
    return Object.hasOwn(LEVEL_ALIASES, id) ? LEVEL_ALIASES[id] : DEFAULT_LEVEL;
}

// この局面での乱数（シードと手数で決まる）
const positionRandom = (game) => createRandom((game.seed ^ Math.imul(game.commands.length + 1, 0x9E3779B1)) >>> 0);

// 良い手を考えない手
function carelessCommand(game, random) {
    const { garden } = game.getCurrentPlayer();
    if (!game.holding) {
        // 山札を引くか、置ける場のタイルのどれかを取る
        const options = game.pool.length > 0 ? [{ type: 'draw' }] : [];
        game.table.forEach((number, index) => { if (validPlacements(garden, number).length) options.push({ type: 'take', index }); });
        return options.length ? options[Math.floor(random() * options.length)] : null;
    }
    const cells = validPlacements(garden, game.holding.number);
    const mustPlace = game.holding.from === 'table';
    if (cells.length === 0 || (!mustPlace && random() < 0.3)) return mustPlace ? null : { type: 'discard' };
    const { row, col } = cells[Math.floor(random() * cells.length)];
    return { type: 'place', row, col };
}

// 今の手番の CPU が、強さ level で次に送る操作
export function chooseLeveledCommand(game, level = DEFAULT_LEVEL) {
    level = normalizeLevel(level);
    if (CARELESS_RATE[level]) {
        const random = positionRandom(game);
        if (random() < CARELESS_RATE[level]) {
            const command = carelessCommand(game, random);
            if (command) return command;
        }
    }
    return chooseCpuCommand(game, level === 'strong' ? TUNING.strong : TUNING.normal);
}

// 強さ level の CPU の手を1つ進める
export function runLeveledCpuStep(game, level = DEFAULT_LEVEL) {
    if (!isCpuTurn(game)) return false;
    return game.applyCommand(game.currentPlayerIndex, chooseLeveledCommand(game, level));
}
