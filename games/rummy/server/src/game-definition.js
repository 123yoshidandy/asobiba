/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * server/src/handler.js（AWS）と、web-games の npm run dev:online（手元のテスト用サーバー）が、この定義を使う
 *
 * 部屋には参加者・シード・設定・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * 各プレイヤーには、そのプレイヤーから見える状態（ビュー）だけを送る。ほかの人の手札と山札の中身は送らない
 * 部屋の設定で、ラウンド数と CPU の強さを選ぶ
 */

import Game, { MIN_PLAYERS, MAX_PLAYERS, COMMAND_FIELDS, ROUND_CHOICES, DEFAULT_ROUNDS } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, cpuActors, normalizeLevel, PROFILES } from '../../public/js/cpu-player.js';
import { cpuTakesOver } from 'netplay-kit/server/cpu-takes-over.js';

// rule：'basic'（基本のラミー）か '500'（ラミー500。ラウンド数は使わない）
const defaults = () => ({ rounds: String(DEFAULT_ROUNDS), level: 'normal', rule: 'basic' });

// 設定を確かめて、決まった形に直す（知らない項目は捨てる）
function validate(patch, current) {
    const next = { ...defaults(), ...current, ...patch };
    if (!ROUND_CHOICES.map(String).includes(String(next.rounds))) throw new Error('ラウンド数が正しくありません');
    if (typeof next.level !== 'string') throw new Error('CPU の強さが正しくありません');
    return { rounds: String(next.rounds), level: normalizeLevel(next.level), rule: next.rule === '500' ? '500' : 'basic' }; // 古い名前（hard など）は読み替える
}

const profileOf = (game) => PROFILES[normalizeLevel(game.options.cpuLevel)];

export default {
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    allowCpu: true,

    settings: { defaults, validate },

    // シードは共通部品の乱数から作る（テストでは乱数を固定できる）
    create: ({ players, settings, random }) => {
        const s = validate({}, settings);
        return new Game(players, { seed: Math.floor(random() * 2 ** 32), rounds: Number(s.rounds), cpuLevel: s.level, ...(s.rule === '500' ? { rummy500: true } : {}) });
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
    result: (game) => ({ winners: [...game.winners] }),

    // 手番の人が CPU なら、1つずつ操作を進める
    cpu: {
        needsStep: (game) => cpuActors(game).length > 0,
        step: (game) => runCpuStep(game, cpuActors(game)[0], profileOf(game)),
        progress: (game) => game.commands.length
    },

    // 対戦中に部屋を出た人の席は、CPU が代わりに続ける（ルールは CPU かどうかに関係しないので、記録の再現はずれない）
    // 切断は戻ってくるかもしれないので待つ
    onPlayerGone: cpuTakesOver()
};
