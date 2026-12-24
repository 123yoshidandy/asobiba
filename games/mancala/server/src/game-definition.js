/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * server/src/handler.js（AWS）と、web-games の npm run dev:online（手元のテスト用サーバー）が、この定義を使う
 *
 * 部屋には参加者・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * マンカラに隠す情報も乱数もない。先手の席は create に渡される firstSeat（毎回ランダム）で決まる。待った（1手戻す）は、ローカルの対戦だけにする
 */

import Game, { PLAYERS, COMMAND_FIELDS, normalizeOptions } from '../../public/js/game.js';
import { PITS, SEEDS, PIT_CHOICES, SEED_CHOICES, VARIANTS } from '../../public/js/rules.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, isCpuTurn, normalizeLevel } from '../../public/js/cpu-player.js';
import { levelSettings } from 'netplay-kit/server/level-settings.js';
import { withClockDefinition, FISCHER_PRESETS } from '../../public/js/clock-kit.js';

// ロビーで決める穴の数と石の数（文字で持つ）
const pick = (choices, value, current) => (choices.map(String).includes(String(value)) ? String(value) : current);
const level = levelSettings(normalizeLevel, {
    base: {
        defaults: () => ({ variant: 'kalah', pits: String(PITS), seeds: String(SEEDS) }),
        validate: (patch, current) => ({
            variant: pick(VARIANTS, patch?.variant, current?.variant ?? 'kalah'),
            pits: pick(PIT_CHOICES, patch?.pits, current?.pits ?? String(PITS)),
            seeds: pick(SEED_CHOICES, patch?.seeds, current?.seeds ?? String(SEEDS))
        })
    }
});

const definition = {
    minPlayers: PLAYERS,
    maxPlayers: PLAYERS,
    allowCpu: true,

    // seeds は穴に入れる石の数で、乱数のシードではない
    notRandomKeys: ['seeds'],

    // ロビーで穴の数・石の数・CPU の強さを選ぶ
    settings: level,

    // 部屋の CPU の強さは、ロビーで選ぶ。乱数は使わない
    // 先手の席は beginMatch が決めた firstSeat（毎回ランダム）。席順は変えない
    create: ({ players, settings, firstSeat }) => new Game(level.players(players, settings), normalizeOptions({ firstSeat: firstSeat ?? 0, variant: settings?.variant, pits: Number(settings?.pits) || PITS, seeds: Number(settings?.seeds) || SEEDS })),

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

    // 利用者ごとの記録（勝ち・負け・引き分け）に渡す結果。引き分けは winner が null
    result: (game) => (game.winner === null ? { draw: true } : { winners: [game.winner] }),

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
