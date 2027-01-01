/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * server/src/handler.js（AWS）と、web-games の npm run dev:online（手元のテスト用サーバー）が、この定義を使う
 *
 * 部屋には参加者・シード・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * 各プレイヤーには、そのプレイヤーから見える状態（ビュー）だけを送る。ほかの人の手札の中身と、裏向きで出したカードの中身
 * （ダウトで開くまで）は送らない
 *
 * ダウトを選ぶ時間は、出したカードを受けた時刻（サーバーの時刻）から数える。Lambda はタイマーを持てないので期限（deadline）にし、
 * 届いたメッセージ（端末が送る ping を含む）のたびに確かめる。時間切れは、返事をしていなかった席を記録した timeout の操作にする
 */

import Game, { MIN_PLAYERS, MAX_PLAYERS, PLAYER_COMMANDS, normalizeJoker } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, cpuActors, normalizeLevel, PROFILES } from '../../public/js/cpu-player.js';
import { cpuTakesOver } from 'netplay-kit/server/cpu-takes-over.js';

export default {
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    allowCpu: true,
    rematch: 'host',

    settings: {
        defaults: () => ({ joker: 'on', cpuLevel: 'normal', near: 'off' }),
        validate: (patch, current) => {
            const next = { ...current, ...patch };
            if (typeof next.joker !== 'string') throw new Error('ジョーカーの設定が正しくありません');
            if (typeof next.cpuLevel !== 'string') throw new Error('CPU の強さが正しくありません');
            // 知らない値や旧い id（hard など）は読み替える
            return { joker: normalizeJoker(next.joker), cpuLevel: normalizeLevel(next.cpuLevel), near: next.near === 'on' ? 'on' : 'off' };
        }
    },

    // シードは共通部品の乱数から作る（テストでは乱数を固定できる）
    create: ({ players, settings, random }) => new Game(
        players.map(p => ({ name: p.name, isCPU: !!p.isCPU })),
        { seed: Math.floor(random() * 2 ** 32), joker: settings?.joker, cpuLevel: normalizeLevel(settings?.cpuLevel), near: settings?.near === 'on' }
    ),

    // 保存するのは記録だけ。読み込むたびに記録から再現する
    persist: (game) => game.persist(),
    restore: (saved) => Game.replay(saved.players, saved.options, saved.commands),

    view: (game, seat, { since } = {}) => createGameView(game, seat, { since: since ?? 0 }),
    spectatorView: (game, { since } = {}) => createGameView(game, null, { since: since ?? 0 }),
    mark: (game) => game.logTotal,
    joinMark: (game) => Math.max(0, game.logTotal - 50),

    actions: {
        command({ game, seat, message, reject, now }) {
            // 操作の中身の検証と、記録する項目の絞り込みは Game.applyCommand が行う（断るときは状態を変えない）
            // timeout は端末からは受けない。出す操作の時刻（at）は、端末の申告ではなくサーバーの時刻にする
            const command = message?.command;
            if (!command || typeof command !== 'object' || !PLAYER_COMMANDS.includes(command.type)) {
                return reject('今はその操作はできません');
            }
            // 返事は、画面に出ていた宣言の番号（seen = plays）を添えて届く。先に宣言が進んでいたら、次の宣言に当てずに断る
            // 番号を添えない古い画面は、そのまま受ける
            if (command.type !== 'play' && command.seen !== undefined && (game.phase !== 'challenge' || command.seen !== game.plays)) {
                return reject('宣言が先に進みました');
            }
            const received = command.type === 'play' ? { ...command, at: now() } : command;
            if (!game.applyCommand(seat, received)) return reject(game.lastError ?? '今はその操作はできません');
        }
    },

    isOver: (game) => game.isOver(),

    // 勝ち負けの記録：先に手札をなくした人が勝ち、ほかは負け
    result: (game) => (game.winner === null ? null : { winners: [game.winner] }),

    // 手番の CPU が出し、人の返事がそろったあと（かその時間が切れたあと）に、CPU がダウトを選ぶ
    cpu: {
        needsStep: (game) => cpuActors(game).length > 0,
        step: (game, { now }) => runCpuStep(game, cpuActors(game)[0], PROFILES[normalizeLevel(game.options.cpuLevel)], { at: now }),
        progress: (game) => game.commands.length
    },

    // ダウトを選ぶ時間の終わり（サーバーの時刻）。なければ期限なし
    deadline: (game) => (game.phase === 'challenge' ? game.challengeEndsAt : null),

    // 時間切れ：返事をしていなかった人を「しない」にする
    onDeadline(ctx) {
        const seats = ctx.game.waitingHumans();
        if (seats.length === 0 || !ctx.game.applyCommand(null, { type: 'timeout', seats })) ctx.ignore();
    },

    // 対戦中に部屋を出た人の席は、CPU が代わりに続ける（記録される操作は席と中身だけなので、再現はずれない）
    // 切断は戻ってくるかもしれないので待つ
    onPlayerGone: cpuTakesOver()
};
