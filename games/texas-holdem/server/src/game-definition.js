/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * server/src/handler.js（AWS）と、web-games の npm run dev:online（手元のテスト用サーバー）が、この定義を使う
 *
 * 部屋には参加者・シード・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * 各プレイヤーには、そのプレイヤーから見える状態（ビュー）だけを送る。ほかの人の手札の中身は、ショーダウンまで残った人の分を、
 * 結果と一緒に送るまで、どの端末にも送らない（山札・シードも送らない）
 *
 * 持ち時間は、操作を受けた時刻（サーバーの時刻）から数える。Lambda はタイマーを持てないので期限（deadline）にし、
 * 届いたメッセージ（端末が送る ping を含む）のたびに確かめる。時間切れは、操作していなかった席を記録した timeout の操作にする
 * （ベットなら、チェックできればチェック、なければフォールド。ハンドの結果の「次へ」なら、押したことにする）
 */

import Game, { MIN_PLAYERS, MAX_PLAYERS, PLAYER_COMMANDS, TURN_MS, READY_MS, normalizeHands, KNOCKOUT_CHOICES, sceneOf } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, cpuActors, normalizeLevel, PROFILES } from '../../public/js/cpu-player.js';
import { cpuTakesOver } from 'netplay-kit/server/cpu-takes-over.js';

export default {
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    allowCpu: true,
    rematch: 'host',

    settings: {
        // ハンド数は、ロビーの選択肢と厳密に比べるので、文字列で持つ
        // knockout：勝ち残り戦の参加料が上がる間隔（'off'・'3'・'5'・'10'。'off' 以外は、ハンド数を使わない）
        // holeCards：手札の枚数（'2'・'4'。'3' はパイナップル：フロップのあと1枚捨てる）。deck：山札（'full'・'short'）。設定のない前からの部屋は '2' と 'full'
        defaults: () => ({ hands: '20', cpuLevel: 'normal', holeCards: '2', deck: 'full', knockout: 'off' }),
        validate: (patch, current) => {
            const next = { ...current, ...patch };
            if (!Number.isFinite(Number(next.hands))) throw new Error('ハンド数の設定が正しくありません');
            if (typeof next.cpuLevel !== 'string') throw new Error('CPU の強さが正しくありません');
            // 知らない値や旧い id（hard など）は読み替える
            return {
                hands: String(normalizeHands(next.hands)), cpuLevel: normalizeLevel(next.cpuLevel),
                holeCards: ['3', '4'].includes(next.holeCards) ? next.holeCards : '2', deck: next.deck === 'short' ? 'short' : 'full',
                knockout: KNOCKOUT_CHOICES.map(String).includes(String(next.knockout)) ? String(next.knockout) : 'off'
            };
        }
    },

    // シードは共通部品の乱数から作る（テストでは乱数を固定できる）
    create: ({ players, settings, random, now }) => new Game(
        players.map(p => ({ name: p.name, isCPU: !!p.isCPU })),
        {
            seed: Math.floor(random() * 2 ** 32), hands: normalizeHands(settings?.hands), cpuLevel: normalizeLevel(settings?.cpuLevel),
            turnMs: TURN_MS, readyMs: READY_MS, startAt: now,
            holeCards: ['3', '4'].includes(settings?.holeCards) ? Number(settings.holeCards) : 2, shortDeck: settings?.deck === 'short', knockout: Number(settings?.knockout)
        }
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
            // timeout は端末からは受けない。操作の時刻（at）は、端末の申告ではなくサーバーの時刻にする
            const command = message?.command;
            if (!command || typeof command !== 'object' || !PLAYER_COMMANDS.includes(command.type)) {
                return reject('今はその操作はできません');
            }
            // 操作は、画面に出ていた場面の印（seen）を添えて届く。先に場面が進んでいたら、次の場面に当てずに断る
            // 印を添えない古い画面は、そのまま受ける
            if (command.seen !== undefined && command.seen !== sceneOf(game)) return reject('場面が先に進みました');
            if (!game.applyCommand(seat, { ...command, at: now() })) return reject(game.lastError ?? '今はその操作はできません');
        }
    },

    isOver: (game) => game.isOver(),

    // 勝ち負けの記録：最後にチップがいちばん多い人が勝ち（同じなら引き分け）、ほかは負け
    result: (game) => (game.isOver() && game.winners.length > 0 ? { winners: [...game.winners] } : null),

    // 手番の CPU が打ち、ハンドの結果のあとに CPU が「次へ」を押す
    cpu: {
        needsStep: (game) => cpuActors(game).length > 0,
        step: (game, { now }) => runCpuStep(game, cpuActors(game)[0], PROFILES[normalizeLevel(game.options.cpuLevel)], { at: now }),
        progress: (game) => game.commands.length
    },

    // 持ち時間の終わり（サーバーの時刻）。人が待たれていなければ期限なし
    deadline: (game) => (game.waitingHumans().length > 0 ? game.deadline : null),

    // 時間切れ：操作していなかった人の代わりに動く
    onDeadline(ctx) {
        const seats = ctx.game.waitingHumans();
        if (seats.length === 0 || !ctx.game.applyCommand(null, { type: 'timeout', seats, at: ctx.now() })) ctx.ignore();
    },

    // 対戦中に部屋を出た人の席は、CPU が代わりに続ける（記録される操作は席と中身だけなので、再現はずれない）
    // 切断は戻ってくるかもしれないので待つ
    onPlayerGone: cpuTakesOver()
};
