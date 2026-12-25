/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * まとめたサーバー（server/src/handler.js・AWS）と、手元のテスト用サーバー（npm run dev:online）が、この定義を使う
 *
 * 部屋には参加者・オプション・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * ダイヤモンドゲームに隠す情報も乱数もない。2・3・4・6人で遊べる（ロビーの人数＝人と CPU の合計。5人は始められない）。
 * 席は、人数ごとに決まった陣に座る（rules.js の SEAT_CORNERS）。最初に動く席は create に渡される firstSeat（毎回ランダム）。待った（1手戻す）は、ローカルの対戦だけにする
 */

import Game, { COMMAND_FIELDS } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, isCpuTurn, normalizeLevel } from '../../public/js/cpu-player.js';
import { validPlayerCount } from '../../public/js/rules.js';
import { levelSettings } from 'netplay-kit/server/level-settings.js';

// 跳び方（'short'・'long'＝長跳び）。設定がない古い部屋は short
const jumpOf = (value) => (value === 'long' ? 'long' : 'short');
const level = levelSettings(normalizeLevel, {
    base: {
        defaults: () => ({ jump: 'short' }),
        validate: (patch, current) => ({ jump: jumpOf(patch && Object.hasOwn(patch, 'jump') ? patch.jump : current?.jump) })
    }
});

export default {
    minPlayers: 2,
    maxPlayers: 6,
    allowCpu: true,

    // ロビーで CPU の強さと跳び方を選ぶ
    settings: level,
    perfectInformation: true,

    // 人数が 2・3・4・6 のときだけ始められる（人と CPU の合計）
    canStart: (lobby) => (validPlayerCount(lobby.players.filter(p => !p.left).length) ? null : '人数は 2・3・4・6 人です（CPU を足すか外してください）'),

    // 部屋の CPU の強さは、ロビーで選ぶ。乱数は使わない
    // 最初に動く席は beginMatch が決めた firstSeat（毎回ランダム）。席順は変えない
    create: ({ players, settings, firstSeat }) => new Game(
        level.players(players, settings),
        { firstSeat: firstSeat ?? 0, blockedWin: true, ...(jumpOf(settings?.jump) === 'long' ? { longJump: true } : {}) }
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

    cpu: {
        needsStep: (game) => isCpuTurn(game),
        step: (game) => runCpuStep(game),
        progress: (game) => game.commands.length
    },

    // 対戦中に部屋を出た人の席は、CPU（ロビーで選んだ強さ）が代わりに続ける（ルールは CPU かどうかに関係しないので、記録の再現はずれない）
    // 切断は戻ってくるかもしれないので待つ
    onPlayerGone: level.takeover()
};
