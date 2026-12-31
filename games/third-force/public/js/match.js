/**
 * 対戦の記録：操作は「戦術の提出（submit）」と「開始（start：シードを決める）」だけ
 * 記録 { engine, seed, tactics: [A, B] } があれば、リプレイ・URL の共有・オンラインのどれでも同じ対戦を流せる
 */

import { ENGINE_VERSION, createBattle, supportsEngine } from './battle.js';
import { MAX_TICKS } from './arms.js';
import { normalizeTactic } from './rules.js';

export function createMatch() {
    return { engine: ENGINE_VERSION, tactics: [null, null], seed: null, commands: [] };
}

// 操作を1つ当てる。当てられなければ false（状態は変えない）
export function applyCommand(match, command) {
    if (!command || typeof command !== 'object' || match.seed !== null) return false;
    if (command.type === 'submit') {
        if (command.side !== 0 && command.side !== 1) return false;
        let tactic;
        try { tactic = normalizeTactic(command.tactic); } catch { return false; }
        match.tactics[command.side] = tactic;
        match.commands.push({ type: 'submit', side: command.side, tactic });
        return true;
    }
    if (command.type === 'start') {
        if (!match.tactics[0] || !match.tactics[1] || !Number.isInteger(command.seed) || command.seed < 0 || command.seed >= 2 ** 32) return false;
        match.seed = command.seed;
        match.commands.push({ type: 'start', seed: command.seed });
        return true;
    }
    return false;
}

// 記録の操作から、同じ対戦の準備を作り直す
export function replay(commands) {
    const match = createMatch();
    for (const command of commands) {
        if (!applyCommand(match, command)) throw new Error('記録の操作を当てられません');
    }
    return match;
}

export const recordOf = (match) => ({ engine: match.engine, seed: match.seed, tactics: match.tactics });

// 打ち切りで決着したか（どちらの体力も残っている）。結果の画面で理由を添える
export const endedByTime = (summary) => summary.time >= MAX_TICKS && summary.life.every((life) => life > 0);

// 体力の行の頭に添える、打ち切りの理由
export const timeNote = (summary) => (!endedByTime(summary) ? ''
    : summary.winner === null ? '時間切れ（体力が同じで引き分け）　' : '時間切れ（体力の多い方の勝ち）　');

// 時間切れの引き分けで、どちらも陣地を攻撃できなかったときに、結果に添える理由と次の手がかり
export const noRaidNote = (summary) => (endedByTime(summary) && summary.winner === null && summary.stats.every((s) => s.raids === 0)
    ? 'どちらの兵器も敵陣に届きませんでした。体力を減らせるのは、敵陣に着いた歩兵と爆撃機だけです。' : '');

// 記録から対戦を作る。記録の版の計算で流す。知らない版は作らない
export function battleFromRecord(record) {
    if (!supportsEngine(record.engine)) throw new Error('この版では再現できない記録です');
    return createBattle({ seed: record.seed, tactics: record.tactics.map(normalizeTactic), engine: record.engine });
}

// 結果の見出し。観るだけの対戦（観戦・リプレイ・オンラインの観戦）は、勝った側の名前で言う
export function resultTitle(summary, { watching, mySide, names }) {
    if (summary.winner === null) return '引き分け';
    if (watching) return `${names[summary.winner]}の勝ち`;
    return summary.winner === mySide ? '勝利' : '敗北';
}
