// オフラインでも開けるようにする service worker
// 中身は packages/pwa の js/sw-core.js（同期した写し）。ここには、このゲームのキャッシュの名前と、先に読むファイルの一覧だけを書く
// キャッシュの名前は、直すたびに変えない（変えると、前の版が入れた分が消えて、かえってオフラインに弱くなる）
const CACHE = 'chess-v1';
const PRECACHE = [
    './', 'index.html', 'manifest.webmanifest', 'favicon.svg', 'favicon.png', 'apple-touch-icon.png', 'icon-192.png',
    'icon-512.png', 'icon-maskable-512.png', 'css/style.css', 'css/tsume.css', 'js/anti-cpu.js', 'js/art.js',
    'js/asobiba-logo.svg', 'js/clock-kit.js', 'js/clock-ui.js', 'js/clock.js', 'js/cpu-levels.js', 'js/cpu-player.js',
    'js/cpu-worker.js', 'js/duck-cpu.js', 'js/engine.js', 'js/fog-cpu.js', 'js/game-controller.js', 'js/game-view.js',
    'js/game.js', 'js/help-pictures.js', 'js/help-tabs/help-tabs.js', 'js/main.js', 'js/more-settings.js',
    'js/motion/motion.js', 'js/music.js', 'js/netplay/netplay-client.js', 'js/netplay/netplay-client.mjs',
    'js/netplay/netplay-lobby.js', 'js/netplay/user-stats.js', 'js/notation.js', 'js/online-config.js',
    'js/progressive-cpu.js', 'js/pwa.js', 'js/pwa.mjs', 'js/random.js', 'js/record-copy.js', 'js/reveal.js',
    'js/review-kit.js', 'js/rules.js', 'js/safe-storage.js', 'js/sound/bgm.js', 'js/sound/effects.js',
    'js/sound/engine.js', 'js/sound/engine.mjs', 'js/sw-core.js', 'js/tsume-data.js', 'js/tsume-progress.js',
    'js/tsume-ui.js', 'js/tsume.js', 'js/turning-feed.js', 'js/turning-judge.js', 'js/turning-points.js', 'js/ui.js'
];
importScripts('js/sw-core.js');
