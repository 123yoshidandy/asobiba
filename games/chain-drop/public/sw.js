// オフラインでも開けるようにする service worker
// 中身は packages/pwa の js/sw-core.js（同期した写し）。ここには、このゲームのキャッシュの名前と、先に読むファイルの一覧だけを書く
// キャッシュの名前は、直すたびに変えない（変えると、前の版が入れた分が消えて、かえってオフラインに弱くなる）
const CACHE = 'chain-drop-v1';
const PRECACHE = [
    './', 'index.html', 'manifest.webmanifest', 'favicon.svg', 'favicon.png', 'apple-touch-icon.png', 'icon-192.png',
    'icon-512.png', 'icon-maskable-512.png', 'css/style.css', 'js/asobiba-logo.svg', 'js/cpu-levels.js',
    'js/cpu-player.js', 'js/driver.js', 'js/game.js', 'js/gesture.js', 'js/help-pictures.js',
    'js/help-tabs/help-tabs.js', 'js/main.js', 'js/music.js', 'js/netplay/netplay-client.js',
    'js/netplay/netplay-client.mjs', 'js/netplay/netplay-lobby.js', 'js/netplay/user-stats.js', 'js/online-config.js',
    'js/online.js', 'js/puzzle-list.js', 'js/puzzle-ui.js', 'js/puzzle.js', 'js/pwa.js', 'js/pwa.mjs',
    'js/race-adapter.js', 'js/race-log.js', 'js/random.js', 'js/render.js', 'js/safe-storage.js', 'js/send-result.js',
    'js/solo-race/solo-race-definition.js', 'js/solo-race/solo-race-screen.js', 'js/solo-race/solo-race.js',
    'js/sound/bgm.js', 'js/sound/effects.js', 'js/sound/engine.js', 'js/sound/engine.mjs', 'js/stats.js',
    'js/storage.js', 'js/sw-core.js', 'js/ui.js'
];
importScripts('js/sw-core.js');
