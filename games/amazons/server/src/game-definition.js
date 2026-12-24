/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * 配備先のサーバーと、手元の npm run dev:online（テスト用サーバー）が、この定義を使う
 *
 * 部屋には参加者・オプション・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * アマゾンに隠す情報も乱数もない。朱が先手で、朱の席は create に渡される firstSeat（毎回ランダム）で決まる。待った（1手戻す）は、ローカルの対戦だけにする
 * 盤の大きさ（size）と、部屋の CPU の強さ（level）は、部屋の設定で決める。強さは記録に入れず、options に持たせて、保存しても残す
 */

import Game, { PLAYERS, COMMAND_FIELDS } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, isCpuTurn, normalizeLevel } from '../../public/js/cpu-player.js';
import { normalizeSize } from '../../public/js/rules.js';
import { cpuTakesOver } from 'netplay-kit/server/cpu-takes-over.js';
import { withClockDefinition, FISCHER_PRESETS } from '../../public/js/clock-kit.js';

const definition = {
    minPlayers: PLAYERS,
    maxPlayers: PLAYERS,
    allowCpu: true,

    settings: {
        defaults: () => ({ size: '10', level: 'normal' }),
        validate: (patch, current) => ({
            size: patch?.size != null ? String(normalizeSize(patch.size)) : current.size,
            level: patch?.level != null ? normalizeLevel(patch.level) : current.level
        })
    },

    // 乱数は使わない。先手（朱）の席は beginMatch が決めた firstSeat（毎回ランダム）。席順は変えない
    create: ({ players, firstSeat, settings }) => {
        const level = normalizeLevel(settings?.level);
        return new Game(players.map(p => ({ ...p, cpuLevel: p.isCPU ? level : null })), { firstSeat: firstSeat ?? 0, size: normalizeSize(settings?.size), level });
    },

    // 保存するのは記録だけ。読み込むたびに記録から再現する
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

    cpu: {
        needsStep: (game) => isCpuTurn(game),
        step: (game) => runCpuStep(game),
        progress: (game) => game.commands.length
    },

    // 対戦中に自分で部屋を出たら負け（部屋の側で終える）
    leaveEffect: 'lose',

    // 切断したまま替えられた席は、CPU（部屋の設定の強さ）が代わりに続ける（ルールは CPU かどうかに関係しないので、記録の再現はずれない）
    // 切断は戻ってくるかもしれないので待つ
    onPlayerGone: cpuTakesOver({ cpuLevel: (game) => normalizeLevel(game.options.level) })
};

// ロビーの設定に持ち時間を足し、サーバーの時計で判定する（clock-kit.js）
export default withClockDefinition(definition, FISCHER_PRESETS);
