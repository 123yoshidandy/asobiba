/**
 * オンライン（同じ盤で上がりの早さを競う）の画面のつなぎ
 * 入口とロビーは netplay-kit の NetplayLobby、同時プレイの進め方・残り時間の帯・結果の窓は solo-race-kit の写し（js/solo-race/）
 * 牌の操作は ui.js のまま（ui.beginOnline で、配られたシードの盤を出す。操作のたびに session.changed()）
 */

import { NetplayLobby } from './netplay/netplay-lobby.js';
import { getServerUrl } from './online-config.js';
import { SoloRaceSession, RaceHud, showRaceResult } from './solo-race/solo-race-screen.js';
import { CPU_LEVELS } from './solo-race/solo-race.js';
import adapter, { raceSettingsOptions, formatMeasure } from './race-adapter.js';

export function setupOnline(ui) {
    const serverUrl = getServerUrl();
    const button = document.getElementById('online');
    button.hidden = !serverUrl;

    const hud = new RaceHud(document.getElementById('race-hud'), { format: formatMeasure });

    const session = new SoloRaceSession({
        adapter,
        storageKey: 'mahjong-solitaire.race',
        onBegin: (game) => ui.beginOnline(game, session),
        onTick: (info) => hud.render(info),
        onEnd: (view) => {
            ui.closeDialogs();
            showRaceResult({
                view,
                format: formatMeasure,
                title: view.ranking?.[0]?.seat === view.seat ? '1位です！' : '結果',
                onAgain: () => lobby.rematch(),
                onHome: () => lobby.leave()
            });
        }
    });

    let current = null;
    // 交互に取る対戦は、サーバーの局面をそのまま映す。上がりの早さは、今までどおり端末で遊んで記録を送る
    const update = () => {
        const view = current?.getView();
        if (view?.mode === 'duel') {
            session.stop();
            hud.show(false);
            ui.showDuelOnline(view, (command) => current.send(command));
        } else if (current) {
            if (session.controller !== current) session.attach(current);
            else session.update();
        }
    };
    ui.onlineRematch = () => lobby.rematch();
    ui.onlineHome = () => lobby.leave();

    const lobby = new NetplayLobby({
        title: '麻雀ソリティア',
        game: 'mahjong-solitaire',
        serverUrl,
        allowCpu: true,
        minPlayers: 2,
        maxPlayers: 4,
        settings: [
            { key: 'play', label: '対戦の形', options: [{ value: 'race', label: '上がりの早さ' }, { value: 'duel', label: '交互に取る（2人・並べ替えと時間は使わない）' }] },
            ...raceSettingsOptions,
            { key: 'cpuLevel', label: 'CPU の強さ', options: CPU_LEVELS.map(level => ({ value: level.id, label: level.label })) }
        ],
        onStart: (controller) => {
            current = controller;
            update();
        },
        onUpdate: () => update(),
        onError: (message) => ui.toast(message),
        onExit: () => {
            current = null;
            session.stop();
            hud.show(false);
            ui.endOnline();
        }
    });

    button.addEventListener('click', () => lobby.open());
    ui.onlineLeave = () => lobby.confirmLeave();
    lobby.boot();
    return lobby;
}
