// packages/puzzle-kit 0.10.0 からコピーしたファイル。ここでは直さず、packages/puzzle-kit で直してから同期する
// 音（BGM はゲームの sound/bgm.js、効果音は共通の sound/effects.js、再生エンジンは packages/sound の写しの sound/engine.mjs）
// 最初のタップ・クリック・キー入力のあとに鳴り始める。.sound-toggle のボタン1つで BGM と効果音をまとめて ON/OFF し、localStorage に保存する
import Sound from './sound/engine.mjs';
import './sound/effects.js';
import './sound/bgm.js';
import game, { STORAGE_PREFIX } from './game.js';

export const music = Sound.setupGameMusic({ library: game.id, storageKey: `${STORAGE_PREFIX}sound`, bgm: game.bgm });
