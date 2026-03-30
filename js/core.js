(function () {
  "use strict";

  window.OtoGame = window.OtoGame || {};

  const keyMap = {
    KeyD: 0,
    KeyF: 1,
    KeyJ: 2,
    KeyK: 3,
  };

  const laneLabels = ["D", "F", "J", "K"];

  window.OtoGame.config = {
    laneCount: 4,
    keyMap: keyMap,
    laneLabels: laneLabels,
    scrollWindowMs: 1800,
    leadInMs: 1600,
    judgmentWindows: {
      perfect: 45,
      great: 90,
      good: 140,
      miss: 190,
    },
    judgeScores: {
      perfect: 1000,
      great: 700,
      good: 400,
      miss: 0,
    },
    holdScoreBonus: 300,
  };

  window.OtoGame.utils = {
    clamp: function (value, min, max) {
      return Math.min(max, Math.max(min, value));
    },

    round: function (value, digits) {
      const factor = Math.pow(10, digits || 0);
      return Math.round(value * factor) / factor;
    },

    formatMs: function (ms) {
      return (Math.max(0, ms) / 1000).toFixed(3) + "s";
    },

    createId: function () {
      return "n_" + Math.random().toString(36).slice(2, 10);
    },

    downloadTextFile: function (fileName, text, mimeType) {
      const blob = new Blob([text], { type: mimeType || "text/plain" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = fileName;
      anchor.click();
      setTimeout(function () {
        URL.revokeObjectURL(url);
      }, 1000);
    },

    readFileAsText: function (file) {
      return new Promise(function (resolve, reject) {
        const reader = new FileReader();
        reader.onload = function () {
          resolve(String(reader.result || ""));
        };
        reader.onerror = function () {
          reject(new Error("ファイルの読み込みに失敗しました。"));
        };
        reader.readAsText(file);
      });
    },

    readFileAsArrayBuffer: function (file) {
      return new Promise(function (resolve, reject) {
        const reader = new FileReader();
        reader.onload = function () {
          resolve(reader.result);
        };
        reader.onerror = function () {
          reject(new Error("音源ファイルの読み込みに失敗しました。"));
        };
        reader.readAsArrayBuffer(file);
      });
    },
  };
})();
