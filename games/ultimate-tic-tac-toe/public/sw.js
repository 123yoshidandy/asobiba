// オフラインでも開けるようにする service worker
// 中身は packages/pwa の js/sw-core.js（同期した写し）。ここには、このゲームのキャッシュの名前と、先に読むファイルの一覧だけを書く
// キャッシュの名前は、直すたびに変えない（変えると、前の版が入れた分が消えて、かえってオフラインに弱くなる）
const CACHE = 'ultimate-tic-tac-toe-v1';
const PRECACHE = [
    'js/motion/motion.js', 'js/help-tabs/help-tabs.js',
    './', 'index.html', 'manifest.webmanifest', 'favicon.svg', 'favicon.png', 'apple-touch-icon.png', 'icon-192.png',
    'css/style.css', 'js/main.js', 'js/ui.js', 'js/art.js', 'js/board-svg.js', 'js/help-pictures.js', 'js/game-controller.js', 'js/safe-storage.js', 'js/game.js', 'js/rules.js',
    'js/engine.js', 'js/game-view.js', 'js/cpu-player.js', 'js/cpu-levels.js', 'js/random.js',
    'js/music.js', 'js/sound/engine.js', 'js/sound/engine.mjs', 'js/sound/effects.js', 'js/sound/bgm.js',
    'js/online-config.js', 'js/netplay/netplay-client.js', 'js/netplay/netplay-client.mjs', 'js/netplay/netplay-lobby.js', 'js/netplay/user-stats.js',
    'js/pwa.js', 'js/pwa.mjs', 'js/sw-core.js'
];
importScripts('js/sw-core.js');
