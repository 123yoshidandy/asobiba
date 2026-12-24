/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * server/src/handler.js（AWS）と、web-games の npm run dev:online（手元のテスト用サーバー）が、この定義を使う
 *
 * 部屋には参加者・シード・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * 海戦ゲームには隠れた情報がある。各プレイヤーには、自分の艦と、自分が撃った結果と沈めた艦だけのビューを送る
 * （相手の艦の位置は、撃沈まで、か終了まで送らない。シードも送らない）
 * 2人で、足りない席は CPU で埋められる。ロビーの設定：CPU の強さ・「命中したらもう一度撃つ」「一斉射撃」「艦が動ける」
 */

import Game, { COMMAND_FIELDS, PLAYER_COUNT } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, isCpuTurn, PROFILES, normalizeLevel } from '../../public/js/cpu-player.js';
import { cpuTakesOver } from 'netplay-kit/server/cpu-takes-over.js';

export default {
    minPlayers: PLAYER_COUNT,
    maxPlayers: PLAYER_COUNT,
    allowCpu: true,

    // 部屋の設定：CPU の強さ、命中したらもう一度撃つか、一斉射撃にするか、艦が動けるか（設定がない古い部屋は、しない）
    settings: {
        defaults: () => ({ level: 'normal', chain: false, salvo: false, mobile: false }),
        validate: (patch, current) => ({
            level: typeof patch?.level === 'string' ? normalizeLevel(patch.level) : normalizeLevel(current.level),
            chain: typeof patch?.chain === 'boolean' ? patch.chain : Boolean(current.chain),
            salvo: typeof patch?.salvo === 'boolean' ? patch.salvo : Boolean(current.salvo),
            mobile: typeof patch?.mobile === 'boolean' ? patch.mobile : Boolean(current.mobile)
        })
    },

    // シードは共通部品の乱数から作る（テストでは乱数を固定できる）。CPU の強さは記録とは別に持つ
    create: ({ players, random, settings }) => {
        const game = new Game(players, { seed: Math.floor(random() * 2 ** 32), chain: Boolean(settings?.chain), salvo: Boolean(settings?.salvo), mobile: Boolean(settings?.mobile) });
        game.level = normalizeLevel(settings?.level);
        return game;
    },

    // 保存するのは記録だけ。読み込むたびに記録から再現する
    persist: (game) => ({ ...game.persist(), level: game.level }),
    restore: (saved) => Object.assign(Game.replay(saved.players, saved.options, saved.commands), { level: normalizeLevel(saved.level) }),

    view: (game, seat, { since } = {}) => createGameView(game, seat, { since: since ?? 0 }),
    // 観戦者には、どちらの艦の位置も終局まで送らない（撃たれた結果と沈んだ艦だけ）
    maxSpectators: 8,
    spectatorView: (game, { since } = {}) => createGameView(game, null, { since: since ?? 0 }),
    mark: (game) => game.eventSeq,
    joinMark: (game) => Math.max(0, game.eventSeq - 20),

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

    // CPU が操作できるとき（配置の途中も含む）は進める
    cpu: {
        needsStep: (game) => isCpuTurn(game),
        step: (game) => runCpuStep(game, PROFILES[game.level ?? 'normal']),
        progress: (game) => game.commands.length
    },

    // 対戦中に自分で部屋を出たら負け（部屋の側で終える）
    leaveEffect: 'lose',

    // 切断したまま替えられた席は、CPU が代わりに続ける（ルールは CPU かどうかに関係しないので、記録の再現はずれない）
    // 配置の途中で替えられた席の艦隊は、CPU がでたらめに置く。切断は戻ってくるかもしれないので待つ
    onPlayerGone: cpuTakesOver()
};
