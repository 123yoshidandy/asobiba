/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * 部屋には参加者・設定（種を含む）・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * 各プレイヤーには、その席から見える状態（ビュー）だけを送る。ほかの人の手札・場の3枚・捨てた札・種は送らない
 * 席は向かい合う2人が組（席0と2、席1と3）。足りない席は CPU が入る
 */

import Game, { COMMAND_FIELDS } from '../../public/js/game.js';
import { PLAYERS } from '../../public/js/rules.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, cpuActors, normalizeLevel } from '../../public/js/cpu-player.js';
import { levelSettings } from 'netplay-kit/server/level-settings.js';

// 部屋の設定：CPU の強さ
const level = levelSettings(normalizeLevel);

export default {
    minPlayers: PLAYERS,
    maxPlayers: PLAYERS,
    allowCpu: true,
    rematch: 'host',
    settings: level,

    create: ({ players, settings, random }) => new Game(level.players(players, settings), { seed: Math.floor(random() * 2 ** 32) }),

    persist: (game) => game.persist(),
    restore: (saved) => Game.replay(saved.players, saved.options, saved.commands),

    view: (game, seat, { since } = {}) => createGameView(game, seat, { since: since ?? 0 }),
    spectatorView: (game, { since } = {}) => createGameView(game, null, { since: since ?? 0 }),
    mark: (game) => game.logTotal,
    joinMark: (game) => Math.max(0, game.logTotal - 50),

    actions: {
        command({ game, seat, message, reject }) {
            // 操作の中身の検証と、記録する項目の絞り込みは Game.applyCommand が行う（断るときは状態を変えない）
            const command = message?.command;
            if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) {
                return reject('今はその操作はできません');
            }
            if (!game.applyCommand(seat, command)) return reject(game.lastError ?? '今はその操作はできません');
        }
    },

    isOver: (game) => game.isOver(),

    // 勝った組の2つの席を返す（点が同じまま回数の上限に達したら引き分け）
    result: (game) => {
        if (!game.isOver()) return null;
        return game.winners.length ? { winners: [...game.winners] } : { draw: true };
    },

    cpu: {
        needsStep: (game) => cpuActors(game).length > 0,
        step: (game) => runCpuStep(game),
        progress: (game) => game.commands.length
    },

    // 切断や退出で空いた席は、CPU（ロビーで選んだ強さ）が代わりに進む
    onPlayerGone: level.takeover()
};
