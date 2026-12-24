/**
 * オンライン対戦のゲームの定義（netplay-kit の形）
 * 部屋には参加者・シード・操作の記録だけを保存し、記録からゲームを再現する。ビューにシードは入れない
 */

import Game, { MAX_PLAYERS, PLAYER_COMMANDS, normalizeLevel } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep } from '../../public/js/cpu-player.js';
import { cpuTakesOver } from 'netplay-kit/server/cpu-takes-over.js';

const cpuToMove = (game) => {
    const seat = game.actor();
    return seat !== null && game.players[seat].isCPU;
};

export default {
    minPlayers: 2,
    maxPlayers: MAX_PLAYERS,
    allowCpu: true,
    rematch: 'host',
    maxSpectators: 8,

    settings: {
        defaults: () => ({ cpuLevel: 'normal' }),
        validate: (patch, current) => ({ cpuLevel: normalizeLevel(patch?.cpuLevel ?? current?.cpuLevel) })
    },

    create: ({ players, settings, random }) => new Game(
        players.map((p) => ({ name: p.name, isCPU: !!p.isCPU })),
        { seed: Math.floor(random() * 2 ** 32), cpuLevel: normalizeLevel(settings?.cpuLevel) }
    ),

    persist: (game) => game.persist(),
    restore: (saved) => Game.replay(saved.players, saved.options, saved.commands),

    view: (game, seat, { since } = {}) => createGameView(game, seat, { since: since ?? 0 }),
    spectatorView: (game, { since } = {}) => createGameView(game, null, { since: since ?? 0 }),
    mark: (game) => game.logTotal,
    joinMark: (game) => Math.max(0, game.logTotal - 30),

    actions: {
        command({ game, seat, message, reject }) {
            const command = message?.command;
            if (!command || !PLAYER_COMMANDS.includes(command.type)) return reject('今はその操作はできません');
            const { type, die, area, cell } = command;
            if (!game.applyCommand(seat, { type, die, area, cell })) return reject(game.lastError ?? '今はその操作はできません');
        }
    },

    isOver: (game) => game.isOver(),
    result: (game) => (game.isOver() ? { winners: game.winners() } : null),

    cpu: {
        needsStep: cpuToMove,
        step: (game) => runCpuStep(game),
        progress: (game) => game.commands.length
    },

    onPlayerGone: cpuTakesOver()
};
