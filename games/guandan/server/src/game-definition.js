/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * 部屋には参加者・設定（種を含む）・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * 各プレイヤーには、その席から見える状態（ビュー）だけを送る。ほかの人の手札・種は送らない
 * 席は向かい合う2人が組（席0と2、席1と3）。足りない席は CPU が入る
 */

import Game, { PLAYERS, COMMAND_FIELDS, DEFAULT_LENGTH, normalizeLength } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, cpuActors, normalizeLevel } from '../../public/js/cpu-player.js';
import { cpuTakesOver } from 'netplay-kit/server/cpu-takes-over.js';

const defaults = () => ({ length: DEFAULT_LENGTH, level: 'normal' });

// 設定を確かめて、決まった形に直す（知らない項目は捨てる）
function validate(patch, current) {
    const next = { ...defaults(), ...current, ...patch };
    if (typeof next.level !== 'string' || typeof next.length !== 'string') throw new Error('設定が正しくありません');
    return { length: normalizeLength(next.length), level: normalizeLevel(next.level) };
}

export default {
    minPlayers: PLAYERS,
    maxPlayers: PLAYERS,
    allowCpu: true,
    rematch: 'host',

    settings: { defaults, validate },

    create: ({ players, settings, random }) => {
        const s = validate({}, settings);
        return new Game(players, { seed: Math.floor(random() * 2 ** 32), length: s.length, cpuLevel: s.level });
    },

    persist: (game) => game.persist(),
    restore: (saved) => Game.replay(saved.players, saved.options, saved.commands),

    view: (game, seat, { since } = {}) => createGameView(game, seat, { since: since ?? 0 }),
    spectatorView: (game, { since } = {}) => createGameView(game, null, { since: since ?? 0 }),
    mark: (game) => game.logTotal,
    joinMark: (game) => Math.max(0, game.logTotal - 50),

    actions: {
        command({ game, seat, message, reject }) {
            const command = message?.command;
            if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) {
                return reject('今はその操作はできません');
            }
            if (!game.applyCommand(seat, command)) return reject(game.lastError ?? '今はその操作はできません');
        }
    },

    isOver: (game) => game.isOver(),
    // 勝った組の2つの席
    result: (game) => (game.isOver() ? { winners: [...game.winners] } : null),

    cpu: {
        needsStep: (game) => cpuActors(game).length > 0,
        step: (game) => runCpuStep(game),
        progress: (game) => game.commands.length
    },

    // 対戦中に部屋を出た人の席は、CPU が代わりに続ける
    onPlayerGone: cpuTakesOver()
};
