/**
 * ポケモンいえるかな のオンライン（ゲームの定義）：部屋の全員で1つの図鑑を埋める協力プレイ
 * 部屋の作成・参加・再接続・保存・送信などは netplay-kit の共通部品（packages/netplay-kit）が行い、ここでは図鑑の中身だけを決める
 *
 * - 図鑑は部屋の共有の状態。答えは「図鑑番号・答えた人の席・時刻」の記録で持ち、ルールは1人用と同じ logic.js の applyCommand
 * - 同じポケモンを同時に答えたら、先にサーバーに届いたほうが取る（あとの人は「先に答えた人がいる」と断られる）
 * - 全部そろったら（コンプ）対戦が終わり、全員の勝ち（協力）。「もう1回」で、同じ顔ぶれで新しい図鑑を始める
 * - 日をまたいで続けられるように、部屋は最後の操作から30日で消える
 * - 隠す情報も乱数もない。記録は新しい分だけを logs で送り、画面側が対戦の初めからためる（1025匹ぶんを毎回送らない）
 */

import { GameError } from 'netplay-kit/server/room-service.js';
import { GENS } from '../../public/js/gen-info.js';
import { applyCommand, createGame, isAnswered, isComplete } from '../../public/js/logic.js';

export const SCOPES = ['all', ...GENS.map(String)];

// ロビーの「範囲」の値から、1人用と同じ設定にする
export function configOf(scope) {
    return scope === 'all' ? { mode: 'all' } : { mode: 'gen', gen: Number(scope) };
}

export default {
    minPlayers: 2,
    maxPlayers: 6,
    joinMidGame: true,                   // 途中からでも、招待や一覧から加われる（図鑑を分け合う）
    rematch: 'ready',                    // コンプのあとは、全員が「もう1回」を押したら、新しい図鑑を始める
    roomTtlSeconds: 30 * 24 * 60 * 60,   // 日をまたいで続けられるように、最後の操作から30日
    perfectInformation: true,

    // ロビーの設定：範囲（1〜9世代か、全世代）
    settings: {
        defaults: () => ({ scope: '1' }),
        validate(patch, current) {
            const scope = patch.scope ?? current.scope;
            if (!SCOPES.includes(scope)) throw new GameError('範囲の指定が正しくありません');
            return { ...current, scope };
        }
    },

    create({ players, settings, now }) {
        return {
            ...createGame({ ...configOf(settings.scope), startedAt: now }),
            names: players.map(player => player.name),
            phase: 'playing'
        };
    },

    // 記録の数。操作の前に呼ばれ、view の since に渡る
    mark: game => game.answers.length,

    view(game, seat, { since, room }) {
        const counts = game.names.map(() => 0);
        game.answers.forEach(answer => { counts[answer.by] += 1; });
        return {
            mode: game.mode,
            gen: game.gen,
            startedAt: game.startedAt,
            phase: game.phase,
            players: game.names.map((name, s) => ({
                name,
                count: counts[s],
                left: Boolean(room?.players?.find(player => player.seat === s)?.left)
            })),
            // 答えた記録 [図鑑番号, 席, 時刻（秒）]。新しい分だけ（画面側が、対戦の初めからためる）
            logs: game.answers.slice(since ?? 0).map(answer => [answer.no, answer.by, Math.floor(answer.ts / 1000)])
        };
    },

    actions: {
        command({ game, seat, message, now, reject }) {
            const command = message.command;
            if (command?.type !== 'answer' || !Number.isInteger(command.no)) reject('操作の形が正しくありません');
            if (isAnswered(game, command.no)) reject('先に答えた人がいます');
            const applied = applyCommand(game, { type: 'answer', no: command.no, ts: now(), by: seat });
            if (!applied.ok) reject('この範囲にはいないポケモンです');
            game.answers = applied.state.answers;
            if (isComplete(game)) game.phase = 'end';
        }
    },

    // 途中から加わった人に席の名前を足す
    onJoin({ game, players }, { seat }) {
        while (game.names.length <= seat) game.names.push(players[game.names.length]?.name ?? '');
    },

    // 抜けても図鑑は続く（記録も席も残る）
    onPlayerGone: ctx => ctx.ignore(),

    isOver: game => game.phase === 'end',

    // 利用者ごとの記録：コンプは全員の勝ち（協力。相手ごとの記録はなし）
    result: game => (game.phase === 'end' ? { coop: true, won: true } : null)
};
