/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * server/src/handler.js（AWS）と、web-games の npm run dev:online（手元のテスト用サーバー）が、この定義を使う
 *
 * 2人で遊ぶ。1人が並びを決め（出題）、もう1人が当てる。出題と回答を交代して2回行い、少ない回数で当てた人の勝ち
 * 部屋には参加者・シード・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * 答えは、出題した人と、その回が終わったあとの対局者にだけ届く（観戦者には終局まで届かない）。ビューにシードは入れない
 */

import Game, { LENGTHS, normalizeLevel } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';

// 部屋の設定の「難しさどおり」は、length が 0・repeat が 'auto'
const lengthOf = (value) => (LENGTHS.includes(value) ? value : 0);
const repeatOf = (value) => (value === 'on' || value === 'off' ? value : 'auto');
const customFrom = (settings) => ({ length: lengthOf(settings?.length), repeat: { on: true, off: false }[settings?.repeat] });
const playersOf = (game) => game.players.map(player => ({ name: player.name }));

export default {
    minPlayers: 2,
    maxPlayers: 2,
    rematch: 'ready', // 対戦のあとは、2人が「もう1回」を押したら、同じ顔ぶれで次の対戦を始める

    settings: {
        // lie がない古い部屋は、嘘なし
        defaults: () => ({ level: 'normal', lie: false, length: 0, repeat: 'auto' }),
        validate: (patch, current) => ({
            level: patch?.level != null ? normalizeLevel(patch.level) : current.level,
            lie: typeof patch?.lie === 'boolean' ? patch.lie : Boolean(current.lie),
            length: lengthOf(patch?.length ?? current.length),
            repeat: repeatOf(patch?.repeat ?? current.repeat)
        })
    },

    create: ({ players, random, settings }) => new Game(players.map(player => ({ name: player.name })), {
        level: normalizeLevel(settings?.level),
        seed: Math.floor(random() * 2 ** 32),
        lie: Boolean(settings?.lie),
        ...customFrom(settings)
    }),

    // 保存するのは記録だけ。読み込むたびに記録から再現する
    persist: (game) => ({ players: playersOf(game), seed: game.seed, level: game.level, lie: game.lie, ...game.custom, commands: game.commands }),
    restore: (saved) => Game.replay(saved.players, { seed: saved.seed, level: saved.level, lie: saved.lie, length: saved.length, repeat: saved.repeat }, saved.commands),

    view: (game, seat) => createGameView(game, seat),
    maxSpectators: 8,
    spectatorView: (game) => createGameView(game, null),

    actions: {
        command({ game, seat, message, reject }) {
            // 操作の中身の検証は Game.applyCommand が行う（断るときは状態を変えない）。記録するのは決まった項目だけ
            const command = message?.command;
            if (!command || typeof command !== 'object') return reject('今はその操作はできません');
            if (command.type === 'abandon') return reject('今はその操作はできません');
            if (!game.applyCommand(seat, { type: command.type, code: command.code, lie: command.lie })) return reject(game.lastError ?? '今はその操作はできません');
        }
    },

    isOver: (game) => game.isOver,

    // 利用者ごとの記録に使う結果：勝った席（同じ回数なら2人とも）
    result: (game) => (game.result ? { winners: game.result.winners } : null),

    leaveEffect: 'forfeit', // 画面の確認・通知の文に使う：抜けた人の負け（投了にする）
    // 対戦中に部屋を出た人は負け（相手の勝ちで終わる）。切断は戻ってくるかもしれないので待つ
    onPlayerGone(ctx, { seat, reason }) {
        if (reason !== 'left' || ctx.game.isOver) return ctx.ignore();
        ctx.game.applyCommand(seat, { type: 'abandon' });
    }
};
