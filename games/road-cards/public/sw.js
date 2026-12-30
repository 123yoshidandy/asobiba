// オフラインでも開けるようにする service worker。中身は packages/pwa の sw-core.js（写し）
const CACHE = 'road-cards-v1';
const PRECACHE = [
    './', 'index.html', 'manifest.webmanifest', 'favicon.svg', 'favicon.png', 'apple-touch-icon.png', 'icon-192.png',
    'icon-512.png', 'icon-maskable-512.png', 'css/style.css', 'js/asobiba-logo.svg', 'js/cpu-levels.js',
    'js/cpu-player.js', 'js/search.js', 'js/game-controller.js', 'js/game-view.js', 'js/game.js', 'js/help-pictures.js',
    'js/help-tabs/help-tabs.js', 'js/main.js', 'js/music.js', 'js/netplay/netplay-client.js',
    'js/netplay/netplay-client.mjs', 'js/netplay/netplay-lobby.js', 'js/netplay/user-stats.js', 'js/online-config.js',
    'js/pwa.js', 'js/pwa.mjs', 'js/random.js', 'js/record.js', 'js/safe-storage.js', 'js/sound/bgm.js',
    'js/sound/effects.js', 'js/sound/engine.js', 'js/sound/engine.mjs', 'js/sw-core.js', 'js/table-ui.js', 'js/ui.js'
];
importScripts('js/sw-core.js');
