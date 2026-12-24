/**
 * オンライン対戦のゲームの定義（netplay-kit の形）
 * 端末には、ほかの人の手元の牌と山の並びを送らない。置き方はサーバーが判定する
 */

import Game, { MIN_PLAYERS, MAX_PLAYERS, PLAYER_COMMANDS } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, normalizeLevel } from '../../public/js/cpu-player.js';
import { cpuTakesOver } from 'netplay-kit/server/cpu-takes-over.js';

const cleanTiles = (command) => {
    const tiles = Array.isArray(command.tiles) ? command.tiles.slice(0, 9) : [];
    return command.type === 'place' ? tiles.map((t) => ({ at: t?.at, tile: t?.tile })) : tiles.map(String);
};

export default {
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    allowCpu: true,
    maxSpectators: 8,
    rematch: 'host',

    settings: {
        defaults: () => ({ cpuLevel: 'normal' }),
        validate: (patch, current) => {
            const next = { ...current, ...patch };
            if (typeof next.cpuLevel !== 'string') throw new Error('CPU の強さが正しくありません');
            return { cpuLevel: normalizeLevel(next.cpuLevel) };
        }
    },

    create: ({ players, settings, random }) => new Game(
        players.map((p) => ({ name: p.name, isCPU: !!p.isCPU })),
        { seed: Math.floor(random() * 2 ** 32), cpuLevel: normalizeLevel(settings?.cpuLevel) }
    ),

    persist: (game) => game.persist(),
    restore: (saved) => Game.replay(saved.players, saved.options, saved.commands),

    view: (game, seat, { since } = {}) => createGameView(game, seat, { since: since ?? 0 }),
    spectatorView: (game, { since } = {}) => createGameView(game, null, { since: since ?? 0 }),
    mark: (game) => game.logs.length,
    joinMark: (game) => Math.max(0, game.logs.length - 50),

    actions: {
        command({ game, seat, message, reject }) {
            const command = message?.command;
            if (!command || typeof command !== 'object' || !PLAYER_COMMANDS.includes(command.type)) return reject('今はその操作はできません');
            const clean = command.type === 'pass' ? { type: 'pass' } : { type: command.type, tiles: cleanTiles(command) };
            if (!game.applyCommand(seat, clean)) return reject(game.lastError ?? '今はその操作はできません');
        }
    },

    isOver: (game) => game.isOver(),
    result: (game) => (game.isOver() ? { winners: game.winners } : null),

    cpu: {
        needsStep: (game) => !game.isOver() && game.players[game.turn].isCPU,
        step: (game) => runCpuStep(game),
        progress: (game) => game.commands.length
    },

    onPlayerGone: cpuTakesOver()
};
