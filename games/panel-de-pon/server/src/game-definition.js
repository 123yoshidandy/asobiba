/**
 * オンライン対戦のゲームの定義（2人対戦）
 * 部屋の処理は netplay-kit（packages/netplay-kit）が行い、ここでは対戦の中身だけを決める
 *
 * ゲームはそれぞれの端末で進め、サーバーは2人に同じシードを配り、攻撃・フィールドの様子を相手に中継する。
 * 中継は保存しない（readOnly）。観戦者には盤の様子だけを届ける。負けは端末が申告する。通算の勝ち数は対戦をまたいで残す（carryOver）
 */

import { canAbort } from '../../public/js/online-rules.js';

export const RELAY_KINDS = ['attack', 'snapshot'];
export const MAX_RELAY_LENGTH = 4096; // 中継するデータの大きさの上限（JSON の文字数）

export default {
    minPlayers: 2,
    maxPlayers: 2,
    maxSpectators: 8,
    rematch: 'ready',      // 対戦後は2人とも「もう一度」を押したら始まる
    messagesPerSecond: 25, // 1人あたり毎秒5回ほどフィールドの様子を送るので多めにする
    messagesBurst: 50,

    canStart: (lobby) => lobby.players.length === 2 && lobby.players.every(player => player.connected)
        ? null
        : '2人そろってから開始してください',

    create: ({ players, random, carry }) => ({
        seed: Math.floor(random() * 2 ** 32),
        loser: null,
        wins: players.map(player => carry?.wins?.[player.id] ?? 0),
        ids: players.map(player => player.id)
    }),

    // 勝ち数は席と参加者の id の両方で渡す（部屋に戻ったあとも、id で引けるように）
    view: (game) => ({ seed: game.seed, loser: game.loser, wins: game.wins, ids: game.ids }),

    // 観戦者には、シード（これから出るパネルの並び）を送らない
    spectatorView: (game) => ({ loser: game.loser, wins: game.wins, ids: game.ids }),

    actions: {
        // 攻撃・フィールドの様子を相手に送る。前の対戦（matchId 違い）や対戦の後に届いたものは共通側が捨てる
        relay: {
            readOnly: true,
            handle({ message, opponents, toSeat, toSpectators, seat }) {
                if (!RELAY_KINDS.includes(message.kind)) return;
                if (JSON.stringify(message.data ?? null).length > MAX_RELAY_LENGTH) return;
                const relayed = { type: 'relay', kind: message.kind, data: message.data, from: seat };
                opponents().forEach(opponent => toSeat(opponent, relayed));
                // 観戦者には、盤の様子だけを見せる
                if (message.kind === 'snapshot') toSpectators(relayed);
            }
        },

        // ゲームオーバーになった。相手の勝ち
        lose({ game, seat, opponents, endMatch }) {
            lose(game, seat, opponents());
            endMatch();
        },

        // 対戦をやめる。勝ち負けはつけない。相手の接続がしばらく切れたままのときだけ（つながっている相手には使えない）
        abort({ players, seat, now, reject, endMatch }) {
            if (!canAbort(players, seat, now())) reject('相手がつながっている間は、対戦をやめられません');
            endMatch();
        }
    },

    leaveEffect: 'forfeit', // 画面の確認・通知の文に使う：抜けた人の負け
    // 対戦中に部屋を出たら相手の勝ち。切断は戻ってくるかもしれないので待つ
    onPlayerGone(ctx, { seat, reason }) {
        if (reason !== 'left') return ctx.ignore();
        lose(ctx.game, seat, ctx.opponents());
        ctx.endMatch();
    },

    // 利用者ごとの記録：負けた席の相手が勝ち。勝ち負けのつかなかった対戦（abort）は null（回数だけ数える）
    result: (game) => (game.loser === null ? null : { winners: game.ids.map((id, seat) => seat).filter(seat => seat !== game.loser) }),

    // 通算の勝ち数を、参加者の id ごとに残す（席が変わっても引き継げるように）
    carryOver: (game) => ({ wins: Object.fromEntries(game.ids.map((id, seat) => [id, game.wins[seat]])) })
};

function lose(game, seat, opponents) {
    game.loser = seat;
    opponents.forEach(opponent => { game.wins[opponent] += 1; });
}
