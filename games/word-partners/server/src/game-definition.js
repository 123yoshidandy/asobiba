/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * 部屋には参加者・シード・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * ビューには、その人の札の色だけを入れる。相手の色とシードは入れない
 */

import Game, { MIN_PLAYERS, MAX_PLAYERS, OPTIONS, PLAYER_COMMANDS } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, cpuActors, normalizeLevel, PROFILES } from '../../public/js/cpu-player.js';
import { cpuTakesOver } from 'netplay-kit/server/cpu-takes-over.js';

const [tokens] = OPTIONS;
const pick = (value) => (tokens.values.some(v => v.value === value) ? value : null);

export default {
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    allowCpu: false,
    rematch: 'host',

    settings: {
        defaults: () => ({ tokens: tokens.default }),
        validate: (patch, current) => ({ tokens: pick(patch?.tokens) ?? pick(current?.tokens) ?? tokens.default })
    },

    create: ({ players, settings, random }) => new Game(
        players.map(p => ({ name: p.name, isCPU: !!p.isCPU })),
        { tokens: settings?.tokens, seed: Math.floor(random() * 2 ** 32) }
    ),

    persist: (game) => game.persist(),
    restore: (saved) => Game.replay(saved.players, saved.options, saved.commands),

    view: (game, seat) => createGameView(game, seat),
    spectatorView: (game) => createGameView(game, null),

    actions: {
        command({ game, seat, message, reject }) {
            const command = message?.command;
            if (!command || typeof command !== 'object' || !PLAYER_COMMANDS.includes(command.type)) return reject('今はその操作はできません');
            if (!game.applyCommand(seat, command)) return reject(game.lastError ?? '今はその操作はできません');
        }
    },

    isOver: (game) => game.isOver(),
    // 協力ゲームなので、2人とも同じ結果
    result: (game) => (game.isOver() ? { coop: true, won: game.result === 'win' } : null),

    // 抜けた人の席だけを、CPU の相棒が引き継ぐ
    cpu: {
        needsStep: (game) => cpuActors(game).length > 0,
        step: (game) => runCpuStep(game, cpuActors(game)[0], PROFILES[normalizeLevel(game.options.cpuLevel)]),
        progress: (game) => game.commands.length
    },

    // 協力なので、抜けた席は CPU の相棒が続ける
    leaveEffect: 'cpu',
    onPlayerGone: cpuTakesOver()
};
