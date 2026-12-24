/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * 部屋には参加者・シード・設定・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * 各プレイヤーには、そのプレイヤーから見える状態（ビュー）だけを送る。手札と伏せ駒の中身は本人にだけ送る
 * 席は向かい合う2人が組（席0と2、席1と3）。足りない席は CPU が入る。観戦者には公開の情報だけを送る
 */

import Game, { PLAYERS, COMMAND_FIELDS, TARGETS, DEFAULT_TARGET, normalizeTarget } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, cpuActors, normalizeLevel } from '../../public/js/cpu-player.js';
import { cpuTakesOver } from 'netplay-kit/server/cpu-takes-over.js';

export default {
    minPlayers: PLAYERS,
    maxPlayers: PLAYERS,
    allowCpu: true,
    rematch: 'host',
    maxSpectators: 8,

    settings: {
        defaults: () => ({ level: 'normal', target: DEFAULT_TARGET }),
        validate: (patch, current) => {
            const next = { ...current, ...patch };
            if (typeof next.level !== 'string') throw new Error('CPU の強さが正しくありません');
            if (!TARGETS.includes(Number(next.target))) throw new Error('目標の点が正しくありません');
            return { level: normalizeLevel(next.level), target: normalizeTarget(next.target) };
        }
    },

    create: ({ players, settings, random }) => new Game(
        players.map((p) => ({ name: p.name, isCPU: !!p.isCPU })),
        { seed: Math.floor(random() * 2 ** 32), target: settings?.target, cpuLevel: normalizeLevel(settings?.level) }
    ),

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
    result: (game) => (game.winners.length ? { winners: [...game.winners] } : null),

    cpu: {
        needsStep: (game) => cpuActors(game).length > 0,
        step: (game) => runCpuStep(game),
        progress: (game) => game.commands.length
    },

    // 対戦中に部屋を出た人の席は、CPU が代わりに続ける（ルールは CPU かどうかを見ないので、再現はずれない）
    onPlayerGone: cpuTakesOver()
};
