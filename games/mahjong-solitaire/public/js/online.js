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

    const lobby = new NetplayLobby({
        title: '麻雀ソリティア',
        game: 'mahjong-solitaire',
        serverUrl,
        allowCpu: true,
        minPlayers: 2,
        maxPlayers: 4,
        settings: [
            ...raceSettingsOptions,
            { key: 'cpuLevel', label: 'CPU の強さ', options: CPU_LEVELS.map(level => ({ value: level.id, label: level.label })) }
        ],
        onStart: (controller) => session.attach(controller),
        onUpdate: () => session.update(),
        onError: (message) => ui.toast(message),
        onExit: () => {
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
