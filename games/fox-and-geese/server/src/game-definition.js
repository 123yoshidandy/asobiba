/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * 配備先のサーバーと、npm run dev:online（手元のテスト用サーバー）が、この定義を使う
 *
 * 部屋には参加者・オプション・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * きつねとがちょうに隠す情報も乱数もない。きつね（先手）の席は create に渡される firstSeat（毎回ランダム）で決まる。待った（1手戻す）は、ローカルの対戦だけにする
 *
 * ロビーの設定：variant（'ortho'：十字の盤・既定／'diag'：斜めの線あり）、geese（'13'・'15'・'17'。既定は '15'）
 */

import Game, { PLAYERS, COMMAND_FIELDS } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, isCpuTurn, normalizeLevel } from '../../public/js/cpu-player.js';
import { normalizeVariant, normalizeGeese, VARIANTS, GEESE_COUNTS } from '../../public/js/rules.js';
import { levelSettings } from 'netplay-kit/server/level-settings.js';
import { withClockDefinition, FISCHER_PRESETS } from '../../public/js/clock-kit.js';

const GEESE_VALUES = GEESE_COUNTS.map(String);

// ロビーの設定（CPU の強さは levelSettings が足す）
const level = levelSettings(normalizeLevel, {
    base: {
        defaults: () => ({ variant: 'ortho', geese: '15' }),
        validate: (patch, current) => ({
            variant: VARIANTS.includes(patch?.variant) ? patch.variant : current?.variant ?? 'ortho',
            geese: GEESE_VALUES.includes(String(patch?.geese)) ? String(patch.geese) : current?.geese ?? '15'
        })
    }
});

const definition = {
    minPlayers: PLAYERS,
    maxPlayers: PLAYERS,
    allowCpu: true,

    settings: level,

    // 部屋の CPU の強さは、ロビーで選ぶ。乱数は使わない
    // 先手（きつね）の席は beginMatch が決めた firstSeat（毎回ランダム）。席順は変えない
    create: ({ players, settings, firstSeat }) => new Game(
        level.players(players, settings),
        { firstSeat: firstSeat ?? 0, variant: normalizeVariant(settings?.variant), geese: normalizeGeese(settings?.geese) }
    ),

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

    // 利用者ごとの記録に使う結果：勝った席か、引き分け（winner が席でなければ引き分け）
    result: (game) => {
        if (!game.isOver()) return null;
        return Number.isInteger(game.winner) ? { winners: [game.winner] } : { draw: true };
    },

    cpu: {
        needsStep: (game) => isCpuTurn(game),
        step: (game) => runCpuStep(game),
        progress: (game) => game.commands.length
    },

    // 対戦中に自分で部屋を出たら負け（部屋の側で終える）
    leaveEffect: 'lose',

    // 切断したまま替えられた席は、CPU（ロビーで選んだ強さ）が代わりに続ける（ルールは CPU かどうかに関係しないので、記録の再現はずれない）
    // 切断は戻ってくるかもしれないので待つ
    onPlayerGone: level.takeover()
};

// ロビーの設定に持ち時間を足し、サーバーの時計で判定する（clock-kit.js）
export default withClockDefinition(definition, FISCHER_PRESETS);
