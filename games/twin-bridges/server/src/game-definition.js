/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * 部屋には参加者・設定・シード・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する。隠す情報はない
 */
import Game, { COMMAND_FIELDS, PLAYER_COUNT } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, isCpuTurn, PROFILES, normalizeLevel } from '../../public/js/cpu-player.js';
import { normalizeSize } from '../../public/js/board.js';
import { levelSettings } from 'netplay-kit/server/level-settings.js';

// ロビーの値は文字列。盤の大きさと、色の入れ替えのあり・なし
const options = (settings) => ({ size: normalizeSize(settings?.size), swap: settings?.swap !== 'off' });
const clean = (s) => ({ size: String(normalizeSize(s?.size)), swap: s?.swap === 'off' ? 'off' : 'on' });
const level = levelSettings(normalizeLevel, {
    base: { defaults: () => clean({}), validate: (patch, current) => clean({ ...current, ...patch }) }
});

export default level.remember({
    minPlayers: PLAYER_COUNT,
    maxPlayers: PLAYER_COUNT,
    allowCpu: true,
    maxSpectators: 8,
    perfectInformation: true,
    settings: level,
    create: ({ players, settings, random }) => new Game(players, { ...options(settings), seed: Math.floor(random() * 2 ** 32) }),
    persist: (game) => game.persist(),
    restore: (saved) => Game.replay(saved.players, saved.options, saved.commands),
    view: (game, seat, { since } = {}) => createGameView(game, seat, { since: since ?? 0 }),
    spectatorView: (game, { since } = {}) => createGameView(game, null, { since: since ?? 0 }),
    mark: (game) => game.eventSeq,
    joinMark: (game) => Math.max(0, game.eventSeq - 5),
    actions: {
        command({ game, seat, message, reject }) {
            const command = message?.command;
            if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return reject('今はその操作はできません');
            if (!game.applyCommand(seat, command)) return reject(game.lastError ?? '今はその操作はできません');
        }
    },
    isOver: (game) => game.isOver(),
    result: (game) => ({ winners: game.state.result?.winners ?? [] }),
    cpu: {
        needsStep: (game) => isCpuTurn(game),
        step: (game) => runCpuStep(game, PROFILES[game.cpuLevel ?? 'normal']),
        progress: (game) => game.commands.length
    },
    leaveEffect: 'lose',
    onPlayerGone: level.takeover()
});
