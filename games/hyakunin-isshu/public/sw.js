// オフラインでも開けるようにする service worker
// 中身は packages/pwa の js/sw-core.js（同期した写し）。ここには、このゲームのキャッシュの名前と、先に読むファイルの一覧だけを書く
// キャッシュの名前は、直すたびに変えない
const CACHE = 'hyakunin-isshu-v1';
const PRECACHE = [
    './', 'apple-touch-icon.png', 'css/style.css', 'favicon.png', 'favicon.svg', 'icon-192.png', 'icon-512.png',
    'icon-maskable-512.png', 'index.html', 'js/asobiba-logo.svg', 'js/card-view.js', 'js/cpu-levels.js',
    'js/cpu-player.js', 'js/game-controller.js', 'js/game-view.js', 'js/game.js', 'js/help-pictures.js',
    'js/help-tabs/help-tabs.js', 'js/kimariji.js', 'js/main.js', 'js/music.js', 'js/netplay/netplay-client.js',
    'js/netplay/netplay-client.mjs', 'js/netplay/netplay-lobby.js', 'js/netplay/user-stats.js', 'js/online-config.js',
    'js/poems.js', 'js/pwa.js', 'js/pwa.mjs', 'js/random.js', 'js/safe-storage.js', 'js/sound/bgm.js',
    'js/sound/effects.js', 'js/sound/engine.js', 'js/sound/engine.mjs', 'js/storage.js', 'js/sw-core.js',
    'manifest.webmanifest'
];
importScripts('js/sw-core.js');
