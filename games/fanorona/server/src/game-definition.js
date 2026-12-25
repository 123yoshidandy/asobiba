/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * 配備先のサーバーと、npm run dev:online（手元のテスト用サーバー）が、この定義を使う
 *
 * 部屋には参加者・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * ファノロナに隠す情報も乱数もない。白（先手）の席は create に渡される firstSeat（毎回ランダム）で決まる。待った（1手戻す）は、ローカルの対戦だけにする
 */

import Game, { PLAYERS, COMMAND_FIELDS } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, isCpuTurn, normalizeLevel } from '../../public/js/cpu-player.js';
import { levelSettings } from 'netplay-kit/server/level-settings.js';
import { withClockDefinition, FISCHER_PRESETS } from '../../public/js/clock-kit.js';

// ロビーの設定 vela（'off'・'on'。再戦の特別局。設定がない古い部屋は off）
const velaOf = (settings) => (settings?.vela === 'on' ? 'on' : 'off');
const level = levelSettings(normalizeLevel, {
    base: {
        defaults: () => ({ vela: 'off' }),
        validate: (patch, current) => ({ ...current, vela: velaOf(patch && Object.hasOwn(patch, 'vela') ? patch : current) })
    }
});

const definition = {
    minPlayers: PLAYERS,
    maxPlayers: PLAYERS,
    allowCpu: true,

    // ロビーで CPU の強さと、決まり（ふつう・ヴェラ）を選ぶ
    settings: level,

    // 部屋の CPU の強さは、ロビーで選ぶ。乱数は使わない
    // 先手（白）の席は beginMatch が決めた firstSeat（毎回ランダム）。席順は変えない
    // ヴェラは、前の対戦の敗者（carry.challenger）が白
    create: ({ players, settings, firstSeat, carry }) => {
        const vela = velaOf(settings) === 'on';
        const ids = players.map(p => p.id);
        const challenger = vela && carry?.challenger !== undefined ? ids.indexOf(carry.challenger) : -1;
        return new Game(level.players(players, settings), {
            firstSeat: challenger >= 0 ? challenger : firstSeat ?? 0,
            ...(vela && { vela: true }),
            ...(ids.every(id => id !== undefined) && { ids }) // 次の対戦で敗者を見分けるための、参加者の id
        });
    },

    // 次の対戦でヴェラに挑む人：ふつうの対局は敗者。ヴェラで黒が勝ったら同じ人、白が勝ったら解消。引き分けは変えない
    carryOver: (game, carry) => {
        if (!Number.isInteger(game.winner)) return carry ?? null;
        if (game.options.vela && game.winner === game.whiteSeat) return null;
        return { challenger: game.options.ids?.[1 - game.winner] };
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
