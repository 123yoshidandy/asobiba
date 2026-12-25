/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * server/src/handler.js（AWS）と、web-games の npm run dev:online（手元のテスト用サーバー）が、この定義を使う
 *
 * 部屋には参加者・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * 四目並べに隠す情報も乱数もない。赤が先手で、赤の席は create に渡される firstSeat（毎回ランダム）で決まる。待った（1手戻す）は、ローカルの対戦だけにする
 *
 * 協力（ロビーの設定 team が coop）：部屋は人2人のままで、相手の CPU は部屋の席にせず、ゲームの3つ目の席に足す。
 * ゲームの席 0・1 は部屋の席と同じ。部屋を出た人の席は CPU が引き継ぐ（相手の CPU も引き継ぐ CPU も、ロビーで選んだ強さ）。記録は、ふたりに同じ結果が付く。
 * 協力の先手は first（random・team・cpu。対戦では使わない）
 *
 * 3人（ロビーの遊び方が three）：協力と同じく、部屋は人2人のままで、3人目の CPU をゲームの3つ目の席に足す（部屋の人数の上限は設定で変えられないため）。
 * 盤の大きさと協力は使わない
 *
 * ロビーの設定：盤の大きさ（size。'5x4'・'7x6'・'8x7'。既定 '7x6'）と遊び方（rule。'normal'・'misere'・'pop'・'sides'。既定 normal）
 * どちらも options に入れて記録し、記録から同じゲームを再現する（既定のままなら options に入れない）
 */

import Game, { PLAYERS, COMMAND_FIELDS, RULES, normalizeOptions } from '../../public/js/game.js';
import { BOARD_SIZES, DEFAULT_SIZE } from '../../public/js/rules.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, isCpuTurn, normalizeLevel } from '../../public/js/cpu-player.js';
import { levelSettings } from 'netplay-kit/server/level-settings.js';
import { withClockDefinition, FISCHER_PRESETS } from '../../public/js/clock-kit.js';

// ロビーで決める盤の大きさ（BOARD_SIZES の名前）と遊び方（RULES の名前）
const level = levelSettings(normalizeLevel, {
    base: {
        defaults: () => ({ size: DEFAULT_SIZE, rule: 'normal', team: 'versus', first: 'random' }),
        validate: (patch, current) => {
            const rule = Object.hasOwn(RULES, patch?.rule) ? patch.rule : current?.rule ?? 'normal';
            const team = ['versus', 'coop'].includes(patch?.team) ? patch.team : current?.team ?? 'versus';
            return {
                size: Object.hasOwn(BOARD_SIZES, patch?.size) ? patch.size : current?.size ?? DEFAULT_SIZE,
                rule,
                // 3人は協力にできない
                team: rule === 'three' ? 'versus' : team,
                first: ['random', 'team', 'cpu'].includes(patch?.first) ? patch.first : current?.first ?? 'random'
            };
        }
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
    create: ({ players, firstSeat, settings }) => {
        const three = settings?.rule === 'three';
        if (three) {
            return new Game(level.players([...players, { name: 'CPU', isCPU: true }], settings), { firstSeat: firstSeat ?? 0, three });
        }
        const coop = settings?.team === 'coop';
        const options = {
            firstSeat: (coop ? { team: 0, cpu: 1 }[settings.first] : undefined) ?? firstSeat ?? 0,
            ...(coop ? { coop } : {}),
            ...(Object.hasOwn(BOARD_SIZES, settings?.size) ? { size: settings.size } : {}),
            ...(settings?.rule === 'misere' ? { misere: true } : {}),
            ...(settings?.rule === 'pop' ? { pop: true } : {}),
            ...(settings?.rule === 'sides' ? { sides: true } : {})
        };
        const roster = coop ? [...players, { name: 'CPU', isCPU: true }] : players;
        return new Game(level.players(roster, settings), normalizeOptions(options));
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

    // 利用者ごとの記録に使う結果：勝った席か、引き分け（winner が席でなければ引き分け）。協力は、ふたりとも勝ちか、ふたりとも負け
    result: (game) => {
        if (!game.isOver()) return null;
        if (!Number.isInteger(game.winner)) return { draw: true };
        // 3人：部屋にいない3人目（CPU）が勝ったら、ふたりとも負け。席が部屋にないと順位を作れず、記録に残らない
        if (game.three && game.winner === 2) return { coop: true, won: false };
        return game.coop ? { coop: true, won: game.winner === 0 } : { winners: [game.winner] };
    },

    cpu: {
        needsStep: (game) => isCpuTurn(game),
        step: (game) => runCpuStep(game),
        progress: (game) => game.commands.length
    },

    // 対戦中に自分で部屋を出たら負け（部屋の側で終える）。協力と3人では、CPU が席を引き継ぐ
    leaveEffect: (settings) => (settings?.team === 'coop' || settings?.rule === 'three' ? 'cpu' : 'lose'),

    // 協力で部屋を出た人の席と、切断したまま替えられた席は、CPU（ロビーで選んだ強さ）が代わりに続ける（ルールは CPU かどうかに関係しないので、記録の再現はずれない）
    // 切断は戻ってくるかもしれないので待つ
    onPlayerGone: level.takeover()
};

// ロビーの設定に持ち時間を足し、サーバーの時計で判定する（clock-kit.js）
export default withClockDefinition(definition, FISCHER_PRESETS);
