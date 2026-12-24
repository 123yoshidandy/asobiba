/**
 * オンライン対戦のゲームの定義（netplay-kit の形）
 * 部屋には参加者・シード・操作の記録だけを保存し、操作のたびに記録から再現する
 * 各端末には、その人のビューだけを送る（ほかの人の手札・山札の中身・シードは送らない）
 */

import Game, { MIN_PLAYERS, MAX_PLAYERS, SETTINGS } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, cpuActors, normalizeLevel } from '../../public/js/cpu-player.js';
import { cpuTakesOver } from 'netplay-kit/server/cpu-takes-over.js';

// ゲームごとの設定（知らない値は既定にする）
const pick = (source) => Object.fromEntries(Object.entries(SETTINGS)
    .map(([key, values]) => [key, values.includes(source?.[key]) ? source[key] : values[0]]));

export default {
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    allowCpu: true,
    // 2人の対戦なので、抜けたら負け
    leaveEffect: 'lose',
    rematch: 'host',

    settings: {
        defaults: () => ({ cpuLevel: 'normal', ...pick() }),
        validate: (patch, current) => {
            const next = { ...current, ...patch };
            if (typeof next.cpuLevel !== 'string') throw new Error('CPU の強さが正しくありません');
            return { cpuLevel: normalizeLevel(next.cpuLevel), ...pick(next) };
        }
    },

    create: ({ players, settings, random }) => new Game(
        players.map(p => ({ name: p.name, isCPU: !!p.isCPU })),
        { seed: Math.floor(random() * 2 ** 32), cpuLevel: normalizeLevel(settings?.cpuLevel), ...pick(settings) }
    ),

    persist: (game) => game.persist(),
    restore: (saved) => Game.replay(saved.players, saved.options, saved.commands),

    view: (game, seat, { since } = {}) => createGameView(game, seat, { since: since ?? 0 }),
    spectatorView: (game, { since } = {}) => createGameView(game, null, { since: since ?? 0 }),
    mark: (game) => game.logTotal,
    joinMark: (game) => Math.max(0, game.logTotal - 50),

    actions: {
        command({ game, seat, message, reject }) {
            if (!game.applyCommand(seat, message?.command)) return reject(game.lastError ?? '今はその操作はできません');
        }
    },

    isOver: (game) => game.isOver(),

    cpu: {
        needsStep: (game) => cpuActors(game).length > 0,
        step: (game) => runCpuStep(game, cpuActors(game)[0], normalizeLevel(game.options.cpuLevel)),
        progress: (game) => game.commands.length
    },

    // 対戦中に部屋を出た人の席は、CPU が代わりに続ける
    onPlayerGone: cpuTakesOver()
};
