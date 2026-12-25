/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * web-games の npm run dev:online（手元のテスト用サーバー）と、AWS のサーバーが、この定義を使う
 *
 * 部屋には参加者・シード・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * ニムには伏せる情報がないので、全員に同じビューを送る
 * ロビーの設定：山の数・配置・石の数（ランダム配置のとき）・勝ち方・1回に取れる数・CPU の強さ
 */

import Game, {
    MIN_PLAYERS, MAX_PLAYERS, COMMAND_FIELDS, DEFAULT_PILES, DEFAULT_MAX_STONES,
    normalizePiles, normalizeLayout, normalizeMaxStones, normalizeRule, normalizeLimit
} from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, cpuActors, PROFILES, normalizeLevel } from '../../public/js/cpu-player.js';
import { cpuTakesOver } from 'netplay-kit/server/cpu-takes-over.js';
import { withClockDefinition, FISCHER_PRESETS } from '../../public/js/clock-kit.js';

// 設定の1項目：patch にあればそれを、なければ今の値を、決まった形にそろえる
const pick = (key, normalize) => (patch, current) => normalize(patch?.[key] != null ? patch[key] : current[key]);

const definition = {
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    allowCpu: true,
    perfectInformation: true,

    settings: {
        defaults: () => ({ piles: DEFAULT_PILES, layout: 'standard', maxStones: DEFAULT_MAX_STONES, rule: 'normal', limit: 0, level: 'normal' }),
        validate: (patch, current) => ({
            piles: pick('piles', normalizePiles)(patch, current),
            layout: pick('layout', normalizeLayout)(patch, current),
            maxStones: pick('maxStones', normalizeMaxStones)(patch, current),
            rule: pick('rule', normalizeRule)(patch, current),
            limit: pick('limit', normalizeLimit)(patch, current),
            level: pick('level', normalizeLevel)(patch, current)
        })
    },

    // シードは共通部品の乱数から作る（テストでは乱数を固定できる）。CPU の強さは記録とは別に持つ
    create: ({ players, random, settings, firstSeat }) => {
        // 持ち時間（clock）は、下の withClockDefinition が受け持つ
        const { level, clock, ...rules } = settings ?? {};
        const game = new Game(players, { seed: Math.floor(random() * 2 ** 32), ...rules, firstSeat });
        game.level = normalizeLevel(level);
        return game;
    },

    // 保存するのは記録だけ。読み込むたびに記録から再現する
    persist: (game) => ({ ...game.persist(), level: game.level }),
    restore: (saved) => Object.assign(Game.replay(saved.players, saved.options, saved.commands), { level: normalizeLevel(saved.level) }),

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

    // 手番は1人ずつなので、手番の人が CPU なら進める
    cpu: {
        needsStep: (game) => cpuActors(game).length > 0,
        step: (game) => runCpuStep(game, cpuActors(game)[0], PROFILES[normalizeLevel(game.level)]),
        progress: (game) => game.commands.length
    },

    // 対戦中に自分で部屋を出たら負け（部屋の側で終える）
    leaveEffect: 'lose',

    // 切断したまま替えられた席は、CPU が代わりに続ける（ルールは CPU かどうかに関係しないので、記録の再現はずれない）
    // 切断は戻ってくるかもしれないので待つ
    onPlayerGone: cpuTakesOver()
};

// ロビーの設定に持ち時間を足し、サーバーの時計で判定する（clock-kit.js）
export default withClockDefinition(definition, FISCHER_PRESETS);
