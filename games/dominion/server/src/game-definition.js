/**
 * オンライン対戦の部屋に差し込む、ドミニオンのゲームの定義（部屋の仕組みは netplay-kit（packages/netplay-kit）の共通部品）
 *
 * 部屋には参加者・シード・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * 各プレイヤーには、そのプレイヤーから見える状態（ビュー）だけを送る
 */

import { GameError } from 'netplay-kit/server/room-service.js';
import Game, { RULES_VERSION } from '../../public/js/game.js';
import { createGameView, resultRank } from '../../public/js/game-view.js';
import { runCpuStep, isCpuToMove, normalizeLevel } from '../../public/js/cpu-player.js';
import { CARD_SETS } from '../../public/js/card-types.js';

const RECENT_LOGS = 200; // 参加・再接続したときに送るログの数

// 端末から受け付ける操作と、記録する項目（proxy はサーバーだけが使う）
const COMMAND_FIELDS = {
    play: ['cardIndex'],
    // 旭日：山札の影のカードをプレイする
    playShadow: ['cardId'],
    buyPhase: [],
    night: [],
    coffers: ['amount'],
    villager: ['amount'],
    buy: ['cardId'],
    buyLandscape: ['landscapeId'],
    endTurn: [],
    // リアルタイムモードでは1人に同時に2つの選択が出ることがあるので、どの選択への答えかを promptId で示す
    answer: ['answer', 'promptId']
};

export default {
    minPlayers: 2,
    maxPlayers: 4,
    allowCpu: true,
    maxSpectators: 8,
    maxCpuSteps: 5000, // 人の番が来るまで CPU を続けて進める手数の上限（安全装置）。CPU の番は手数が多いので、大きめにする

    // cardSets：使うカードのセット、realtime：全員が同時に自分の番を進めるか、level：CPU の強さ
    settings: {
        defaults: () => ({ cardSets: Object.values(CARD_SETS), realtime: false, level: 'normal', balanced: false }),
        validate(patch, current) {
            let next = current;
            if (patch.cardSets !== undefined) {
                const valid = Object.values(CARD_SETS);
                const { cardSets } = patch;
                if (!Array.isArray(cardSets) || cardSets.length === 0 || cardSets.some(set => !valid.includes(set))) {
                    throw new GameError('使うカードの指定が正しくありません');
                }
                next = { ...next, cardSets: [...new Set(cardSets)] };
            }
            if (patch.balanced !== undefined) {
                if (typeof patch.balanced !== 'boolean') throw new GameError('王国の選び方の指定が正しくありません');
                next = { ...next, balanced: patch.balanced };
            }
            if (patch.realtime !== undefined) {
                if (typeof patch.realtime !== 'boolean') throw new GameError('リアルタイムモードの指定が正しくありません');
                next = { ...next, realtime: patch.realtime };
            }
            if (patch.level !== undefined) next = { ...next, level: normalizeLevel(patch.level) };
            return next;
        }
    },

    create({ players, settings, random }) {
        const options = { cardSets: settings.cardSets, realtime: Boolean(settings.realtime), seed: Math.floor(random() * 2 ** 32), rules: RULES_VERSION, cpuLevel: normalizeLevel(settings.level), ...(settings.balanced ? { balanced: true } : {}) };
        return startGame(players.map(({ name, isCPU }) => ({ name, isCPU })), options, []);
    },

    // 保存するのは参加者（開始したときの CPU の指定）・オプション・操作の記録だけ
    persist: (game) => ({ players: game.startingPlayers, options: game.startingOptions, commands: game.commands }),
    restore: (saved) => startGame(saved.players, saved.options, saved.commands),

    // ログは操作の前の数から送る。再接続したときは最近のログだけ送る
    mark: (game) => game.logs.length,
    joinMark: (game) => Math.max(0, game.logs.length - RECENT_LOGS),
    view: (game, seat, { since }) => createGameView(game, seat, { logsFrom: since ?? 0 }),
    // 観戦者のビュー。手札・山札の順・原住民の村・選択の中身は入らない
    spectatorView: (game, { since }) => createGameView(game, null, { logsFrom: since ?? 0 }),

    actions: {
        command({ game, seat, message, reject }) {
            const command = message.command;
            const fields = command && typeof command === 'object' && Object.hasOwn(COMMAND_FIELDS, command.type) ? COMMAND_FIELDS[command.type] : null;
            if (!fields) return reject('不明な操作です');
            // 記録する項目だけに絞る
            const accepted = { type: command.type, ...Object.fromEntries(fields.map(field => [field, command[field]])) };
            if (!game.applyCommand(seat, accepted)) reject(game.lastError ?? '今はその操作はできません');
        }
    },

    isOver: (game) => game.phase === 'end',

    // 勝ち負けの記録：勝利点の多い順、同点は手番の少ない順（game.result は { playerId, points, turns }。どちらも同じなら同じ順位）
    result: (game) => {
        if (!Array.isArray(game.result)) return null;
        const entries = new Map(game.result.map(entry => [entry.playerId, entry]));
        return { ranks: game.players.map(player => resultRank(game.result, entries.get(player.id))) };
    },

    // CPUの手番・CPUへの選択待ち（支配のターン中は、支配したプレイヤーで判断する）
    cpu: {
        needsStep: (game) => isCpuToMove(game),
        // true は「打った」（部屋の側が止めるのは false のときだけ。試験の道具は、この値で手を選べたかを見る）
        step: (game) => { runCpuStep(game, game.startingOptions.cpuLevel); return true; },
        progress: (game) => game.commands.length
    },

    // 対戦中に部屋を出た人は、以後CPUが代わりに操作する（切断は戻ってくるかもしれないので待つ）
    onPlayerGone(ctx, { seat, reason }) {
        if (reason !== 'left' || !ctx.game.applyCommand(seat, { type: 'proxy' })) ctx.ignore();
    }
};

// 記録からゲームを作る（開始したときの参加者とオプションは、保存するために残しておく）
function startGame(players, options, commands) {
    const game = Game.replay(players, options, commands);
    game.startingPlayers = players;
    game.startingOptions = options;
    return game;
}
