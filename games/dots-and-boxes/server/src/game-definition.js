/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * server/src/handler.js（AWS）と、web-games の npm run dev:online（手元のテスト用サーバー）が、この定義を使う
 *
 * 部屋には参加者・シード・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * 各プレイヤーには、そのプレイヤーから見える状態（ビュー）を送る。ドット&ボックスには隠す情報がない
 * 人数は2人から4人。CPU で埋めてもよい。部屋の設定は、CPU の強さと盤の大きさと形（四角・三角・六角）とルール（逆ルール＝四角が少ない人の勝ち）
 */

import Game, { COMMAND_FIELDS, DEFAULT_SIZE } from '../../public/js/game.js';
import { SIZES, SHAPES } from '../../public/js/rules.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, isCpuTurn, PROFILES, normalizeLevel } from '../../public/js/cpu-player.js';
import { cpuTakesOver } from 'netplay-kit/server/cpu-takes-over.js';
import { withClockDefinition, FISCHER_PRESETS } from '../../public/js/clock-kit.js';

const normalizeRule = (rule, fallback = 'standard') => (rule === 'misere' || rule === 'standard' ? rule : fallback);
const normalizeShape = (shape, fallback = 'square') => (SHAPES.includes(shape) ? shape : fallback);
const normalizeSize = (size, fallback = DEFAULT_SIZE) => (SIZES.includes(size) ? size : fallback);

const definition = {
    minPlayers: 2,
    maxPlayers: 4,
    allowCpu: true,
    // 隠れた情報も先の乱数もない（ビューに入るシードは何も明かさない）
    perfectInformation: true,

    // 部屋で1つの設定：CPU の強さと、盤の大きさ（3・4・5）と、ルール（standard・misere）と、盤の形（square・triangle・hex）
    settings: {
        defaults: () => ({ level: 'normal', size: DEFAULT_SIZE, rule: 'standard', shape: 'square' }),
        validate: (patch, current) => ({
            level: typeof patch?.level === 'string' ? normalizeLevel(patch.level) : normalizeLevel(current.level),
            size: normalizeSize(patch?.size, normalizeSize(current.size)),
            rule: normalizeRule(patch?.rule, normalizeRule(current.rule)),
            shape: normalizeShape(patch?.shape, normalizeShape(current.shape))
        })
    },

    // シードは共通部品の乱数から作る（テストでは乱数を固定できる）。CPU の強さは記録とは別に持つ
    create: ({ players, random, settings }) => {
        const game = new Game(players, { seed: Math.floor(random() * 2 ** 32), size: normalizeSize(settings?.size), ...(normalizeRule(settings?.rule) === 'misere' ? { misere: true } : {}), ...(normalizeShape(settings?.shape) !== 'square' ? { shape: normalizeShape(settings?.shape) } : {}) });
        game.level = normalizeLevel(settings?.level);
        return game;
    },

    // 保存するのは記録だけ。読み込むたびに記録から再現する
    persist: (game) => ({ ...game.persist(), level: game.level }),
    restore: (saved) => Object.assign(Game.replay(saved.players, saved.options, saved.commands), { level: normalizeLevel(saved.level) }),

    view: (game, seat, { since } = {}) => createGameView(game, seat, { since: since ?? 0 }),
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

    // CPU の手番なら進める
    cpu: {
        needsStep: (game) => isCpuTurn(game),
        // 持ち時間の残りが少ないときは「やさしい」（clock-kit.js が player.cpuLevel に入れる）
        step: (game) => runCpuStep(game, game.current, PROFILES[game.players[game.current].cpuLevel ?? game.level ?? 'normal']),
        progress: (game) => game.commands.length
    },

    // 対戦中に部屋を出た人の席は、CPU が代わりに続ける（ルールは CPU かどうかに関係しないので、記録の再現はずれない）
    // 切断は戻ってくるかもしれないので待つ
    onPlayerGone: cpuTakesOver()
};

// ロビーの設定に持ち時間を足し、サーバーの時計で判定する（clock-kit.js）
export default withClockDefinition(definition, FISCHER_PRESETS);
