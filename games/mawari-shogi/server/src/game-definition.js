/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 *
 * 部屋には参加者・シード・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * まわり将棋には伏せる情報がないので、全員に同じビューを送る（先の出目が分かるので、ビューにシードは入れない）
 * 2〜4人で、足りない席は CPU で埋められる。ロビーの設定：コースと3つのローカルルール
 */

import Game, { MIN_PLAYERS, MAX_PLAYERS } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, cpuActors } from '../../public/js/cpu-player.js';
import { RULES, RULE_IDS, normalizeCourse } from '../../public/js/course.js';
import { cpuTakesOver } from 'netplay-kit/server/cpu-takes-over.js';

// ロビーの設定の項目は文字列（'on'・'off'）で持つ
const onOff = (value) => (value === 'on' || value === 'off' ? value : null);

export default {
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    allowCpu: true,

    settings: {
        defaults: () => ({ course: 'full', ...Object.fromEntries(RULE_IDS.map(id => [id, RULES[id].default ? 'on' : 'off'])) }),
        validate: (patch, current) => ({
            course: normalizeCourse(typeof patch?.course === 'string' ? patch.course : current.course),
            ...Object.fromEntries(RULE_IDS.map(id => [id, onOff(patch?.[id]) ?? current[id]]))
        })
    },

    create: ({ players, random, settings, firstSeat }) => new Game(players, {
        seed: Math.floor(random() * 2 ** 32),
        firstSeat,
        course: settings?.course,
        ...Object.fromEntries(RULE_IDS.map(id => [id, settings?.[id] === undefined ? undefined : settings[id] === 'on']))
    }),

    persist: (game) => game.persist(),
    restore: (saved) => Game.replay(saved.players, saved.options, saved.commands),

    view: (game, seat, { since } = {}) => createGameView(game, seat, { since: since ?? 0 }),
    spectatorView: (game, { since } = {}) => createGameView(game, null, { since: since ?? 0 }),
    mark: (game) => game.logTotal,
    joinMark: (game) => Math.max(0, game.logTotal - 50),

    actions: {
        command({ game, seat, message, reject }) {
            if (!game.applyCommand(seat, message?.command)) return reject(game.lastError ?? '今はその操作はできません');
        }
    },

    isOver: (game) => game.isOver(),

    cpu: {
        needsStep: (game) => cpuActors(game).length > 0,
        step: (game) => runCpuStep(game, cpuActors(game)[0]),
        progress: (game) => game.commands.length
    },

    // 対戦中に部屋を出た人の席は、CPU が代わりに続ける。切断は戻ってくるかもしれないので待つ
    onPlayerGone: cpuTakesOver()
};
