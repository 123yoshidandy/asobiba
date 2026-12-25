/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * 部屋には参加者・シード・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * 札の番号・送り先・効果を受け取り、サーバーが端末と同じ決まりで盤を直す。山札の並びが分かるので、シードは送らない
 */
import Game, { COMMAND_FIELDS, MIN_PLAYERS, MAX_PLAYERS } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, isCpuTurn, PROFILES, normalizeLevel } from '../../public/js/cpu-player.js';
import { levelSettings } from 'netplay-kit/server/level-settings.js';

const level = levelSettings(normalizeLevel);

export default level.remember({
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    allowCpu: true,
    rematch: 'host',
    maxSpectators: 8,
    settings: level,
    create: ({ players, random }) => new Game(players, { seed: Math.floor(random() * 2 ** 32) }),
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
    result: (game) => {
        if (!game.isOver()) return null;
        const winners = game.state.result.winners;
        // 一部の人だけが同点なら、その人たちが1位で、ほかの人は負け（全員が同点なら引き分け）
        return winners.length < game.players.length ? { winners: [...winners] } : { draw: true };
    },
    cpu: {
        needsStep: (game) => isCpuTurn(game),
        step: (game) => runCpuStep(game, PROFILES[game.cpuLevel ?? 'normal']),
        progress: (game) => game.commands.length
    },
    // 切断や退出で空いた席は、CPU（ロビーで選んだ強さ）が代わりに打つ
    onPlayerGone: level.takeover()
});
