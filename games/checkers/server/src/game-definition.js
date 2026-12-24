/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * server/src/handler.js（AWS）と、web-games の npm run dev:online（手元のテスト用サーバー）が、この定義を使う
 *
 * 部屋には参加者・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * チェッカーに隠す情報も乱数もない。赤が先手で、赤の席は create に渡される firstSeat（毎回ランダム）で決まる。待った（1手戻す）は、ローカルの対戦だけにする
 *
 * 部屋の設定（ロビーで決める。文字で持つ）：盤の大きさ size（'8'・'10'。既定 '8'）とルール rule（'standard'・'misere'＝逆ルール。既定 'standard'）、王の動き king（'step'・'flying'＝とんで来る王。既定 'step'）
 * 既定のままなら、ゲームの設定（options）に何も入れない（従来の部屋と同じ記録になる）
 */

import Game, { PLAYERS, COMMAND_FIELDS } from '../../public/js/game.js';
import { SIZES } from '../../public/js/rules.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, isCpuTurn, normalizeLevel } from '../../public/js/cpu-player.js';
import { levelSettings } from 'netplay-kit/server/level-settings.js';
import { withClockDefinition, FISCHER_PRESETS } from '../../public/js/clock-kit.js';

const DEFAULT_SIZE = '8';
const RULES = ['standard', 'misere'];
const KINGS = ['step', 'flying'];

const level = levelSettings(normalizeLevel, {
    base: {
        defaults: () => ({ size: DEFAULT_SIZE, rule: 'standard', king: 'step', opening: 'standard' }),
        validate: (patch, current) => ({
            size: SIZES.map(String).includes(String(patch?.size)) ? String(patch.size) : current?.size ?? DEFAULT_SIZE,
            rule: RULES.includes(patch?.rule) ? patch.rule : current?.rule ?? 'standard',
            king: KINGS.includes(patch?.king) ? patch.king : current?.king ?? 'step',
            opening: ['standard', 'random'].includes(patch?.opening) ? patch.opening : current?.opening ?? 'standard'
        })
    }
});

const definition = {
    minPlayers: PLAYERS,
    maxPlayers: PLAYERS,
    allowCpu: true,

    // ロビーの設定（CPU の強さは levelSettings が足す）
    settings: level,

    // 部屋の CPU の強さは、ロビーで選ぶ（強さのない部屋は「ふつう」）。乱数は使わない
    // 先手（赤）の席は beginMatch が決めた firstSeat（毎回ランダム）。席順は変えない
    create: ({ players, firstSeat, settings, random }) => {
        const size = SIZES.map(String).includes(String(settings?.size)) ? Number(settings.size) : Number(DEFAULT_SIZE);
        const options = { redSeat: firstSeat ?? 0, ...(size !== Number(DEFAULT_SIZE) ? { size } : {}), ...(settings?.rule === 'misere' ? { misere: true } : {}), ...(settings?.king === 'flying' ? { flying: true } : {}) };
        // ランダムな出だしは、サーバーの乱数のシードから決める（記録に残り、同じ盤を再現できる）
        if (settings?.opening === 'random') Object.assign(options, { opening: 'random', seed: Math.floor((random ?? Math.random)() * 2 ** 32) });
        return new Game(level.players(players, settings), options);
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
