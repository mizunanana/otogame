(function () {
  "use strict";

  const config = window.OtoGame.config;
  const utils = window.OtoGame.utils;
  const chartApi = window.OtoGame.chart;
  const AudioManager = window.OtoGame.audio.AudioManager;
  const Renderer = window.OtoGame.renderer.Renderer;
  const GameController = window.OtoGame.game.GameController;
  const ChartEditor = window.OtoGame.editor.ChartEditor;

  const elements = {
    audioFile: document.getElementById("audioFile"),
    videoFile: document.getElementById("videoFile"),
    chartFile: document.getElementById("chartFile"),
    difficulty: document.getElementById("difficulty"),
    chartOffset: document.getElementById("chartOffset"),
    generateChartBtn: document.getElementById("generateChartBtn"),
    saveChartBtn: document.getElementById("saveChartBtn"),
    previewAudioBtn: document.getElementById("previewAudioBtn"),
    stopPreviewBtn: document.getElementById("stopPreviewBtn"),
    startGameBtn: document.getElementById("startGameBtn"),
    stopGameBtn: document.getElementById("stopGameBtn"),
    timelineRange: document.getElementById("timelineRange"),
    timeCurrent: document.getElementById("timeCurrent"),
    timeDuration: document.getElementById("timeDuration"),
    audioStatus: document.getElementById("audioStatus"),
    videoStatus: document.getElementById("videoStatus"),
    chartStatus: document.getElementById("chartStatus"),
    appStatus: document.getElementById("appStatus"),
    scoreValue: document.getElementById("scoreValue"),
    comboValue: document.getElementById("comboValue"),
    judgeValue: document.getElementById("judgeValue"),
    noteCountValue: document.getElementById("noteCountValue"),
    gameCanvas: document.getElementById("gameCanvas"),
    bgVideo: document.getElementById("bgVideo"),
    editorTime: document.getElementById("editorTime"),
    editorLane: document.getElementById("editorLane"),
    editorType: document.getElementById("editorType"),
    editorEndTime: document.getElementById("editorEndTime"),
    addNoteBtn: document.getElementById("addNoteBtn"),
    updateNoteBtn: document.getElementById("updateNoteBtn"),
    deleteNoteBtn: document.getElementById("deleteNoteBtn"),
    nudgeBackBtn: document.getElementById("nudgeBackBtn"),
    nudgeForwardBtn: document.getElementById("nudgeForwardBtn"),
    sortNotesBtn: document.getElementById("sortNotesBtn"),
    duplicateNoteBtn: document.getElementById("duplicateNoteBtn"),
    noteList: document.getElementById("noteList"),
    chartJson: document.getElementById("chartJson"),
    applyJsonBtn: document.getElementById("applyJsonBtn"),
    refreshJsonBtn: document.getElementById("refreshJsonBtn"),
  };

  const audioManager = new AudioManager();
  audioManager.attachMediaElement(elements.bgVideo);

  const renderer = new Renderer(elements.gameCanvas);
  const game = new GameController(audioManager);
  let chart = chartApi.createEmptyChart();
  let lastFrame = performance.now();
  let isPreviewing = false;

  function setStatus(message) {
    elements.appStatus.textContent = message;
  }

  function updateMediaPresentation() {
    const hasVideo = audioManager.hasVideo();
    elements.bgVideo.classList.toggle("is-visible", hasVideo);
  }

  function setChart(nextChart, statusMessage) {
    chart = chartApi.normalizeChart(nextChart);
    chart.offsetMs = Number(elements.chartOffset.value || 0);
    game.setChart(chart);
    elements.chartStatus.textContent =
      chart.metadata.title + " / " + chart.metadata.difficulty + " / " + chart.notes.length + " notes";
    elements.noteCountValue.textContent = String(chart.notes.length);
    editor.refresh();
    if (statusMessage) {
      setStatus(statusMessage);
    }
  }

  function refreshHud() {
    const state = game.getPublicState(editor.selectedNoteId);
    state.hasVideoBackground = audioManager.hasVideo();
    elements.scoreValue.textContent = String(state.score);
    elements.comboValue.textContent = String(state.combo);
    elements.judgeValue.textContent = state.lastJudgeText;
    elements.noteCountValue.textContent = String(state.chart.notes.length);
    renderer.draw(state);
  }

  function syncTimeline() {
    const duration = audioManager.getDurationMs();
    const current = game.isPlaying ? game.currentTimeMs : audioManager.getCurrentTimeMs();
    elements.timelineRange.value = duration > 0 ? String(Math.round((Math.max(0, current) / duration) * 1000)) : "0";
    elements.timeCurrent.textContent = utils.formatMs(current);
    elements.timeDuration.textContent = utils.formatMs(duration);
  }

  function isEditingField() {
    const active = document.activeElement;
    if (!active) {
      return false;
    }
    return active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.tagName === "SELECT";
  }

  const editor = new ChartEditor(elements, {
    getChart: function () {
      return chart;
    },
    setChart: function (nextChart, message) {
      setChart(nextChart, message);
    },
    getCurrentTime: function () {
      return audioManager.getCurrentTimeMs();
    },
    setStatus: setStatus,
  });

  setChart(chart, "音源または動画を読み込むと開始できます。");

  elements.audioFile.addEventListener("change", async function (event) {
    const file = event.target.files && event.target.files[0];
    if (!file) {
      return;
    }

    try {
      await audioManager.loadFile(file);
      chart.metadata.audioFileName = file.name;
      elements.audioStatus.textContent = file.name + " / " + utils.formatMs(audioManager.getDurationMs());
      elements.videoStatus.textContent = "未読込";
      updateMediaPresentation();
      setChart(chart, "音源を読み込みました。譜面を読み込むか自動生成してください。");
    } catch (error) {
      setStatus(error.message);
    }
  });

  elements.videoFile.addEventListener("change", async function (event) {
    const file = event.target.files && event.target.files[0];
    if (!file) {
      return;
    }

    try {
      await audioManager.loadVideoFile(file);
      chart.metadata.audioFileName = file.name;
      elements.videoStatus.textContent = file.name + " / " + utils.formatMs(audioManager.getDurationMs());
      elements.audioStatus.textContent = "mp4 動画の音声を使用中";
      updateMediaPresentation();
      setChart(chart, "動画を読み込みました。背景動画として再生し、音声から譜面生成できます。");
    } catch (error) {
      setStatus(error.message);
    }
  });

  elements.chartFile.addEventListener("change", async function (event) {
    const file = event.target.files && event.target.files[0];
    if (!file) {
      return;
    }

    try {
      const text = await utils.readFileAsText(file);
      const loadedChart = chartApi.parseChartText(text);
      elements.chartOffset.value = String(loadedChart.offsetMs || 0);
      setChart(loadedChart, "譜面JSONを読み込みました。");
    } catch (error) {
      setStatus(error.message);
    }
  });

  elements.generateChartBtn.addEventListener("click", function () {
    const analysisBuffer = audioManager.getAnalysisBuffer();
    if (!analysisBuffer) {
      setStatus("先に音源ファイルまたは mp4 動画を読み込んでください。");
      return;
    }

    const result = window.OtoGame.autoChart.generateChart(analysisBuffer, elements.difficulty.value, {
      title: audioManager.fileName ? audioManager.fileName.replace(/\.[^.]+$/, "") : "Auto Generated Chart",
      audioFileName: audioManager.fileName,
      offsetMs: Number(elements.chartOffset.value || 0),
    });

    setChart(result.chart, "自動譜面生成完了: " + result.summary.noteCount + " notes");
  });

  elements.saveChartBtn.addEventListener("click", function () {
    const safeTitle = (chart.metadata.title || "chart").replace(/[^\w\-]+/g, "_");
    utils.downloadTextFile(safeTitle + ".json", chartApi.serializeChart(chart), "application/json");
    setStatus("譜面JSONを保存しました。");
  });

  elements.previewAudioBtn.addEventListener("click", async function () {
    if (!audioManager.hasAudio()) {
      setStatus("音源ファイルまたは動画を読み込んでください。");
      return;
    }

    if (game.isPlaying) {
      setStatus("ゲーム再生中はプレビューできません。");
      return;
    }

    try {
      if (audioManager.isPlaying) {
        audioManager.pause();
        isPreviewing = false;
        setStatus("プレビューを一時停止しました。");
      } else {
        await audioManager.play(audioManager.getCurrentTimeMs());
        isPreviewing = true;
        setStatus(audioManager.hasVideo() ? "動画プレビュー中です。" : "音源プレビュー中です。");
      }
    } catch (error) {
      setStatus(error.message);
    }
  });

  elements.stopPreviewBtn.addEventListener("click", function () {
    audioManager.stop(true);
    isPreviewing = false;
    setStatus("プレビューを停止しました。");
  });

  elements.startGameBtn.addEventListener("click", async function () {
    if (!audioManager.hasAudio()) {
      setStatus("先に音源または動画を読み込んでください。");
      return;
    }
    if (!chart.notes.length) {
      setStatus("譜面が空です。JSON読込または自動生成してください。");
      return;
    }

    audioManager.stop(true);
    isPreviewing = false;
    chart.offsetMs = Number(elements.chartOffset.value || 0);
    setChart(chart, "ゲーム開始準備中...");

    try {
      await audioManager.primePlayback();
      await game.start();
      setStatus(audioManager.hasVideo() ? "動画背景でゲーム開始。D / F / J / K で入力してください。" : "ゲーム開始。D / F / J / K で入力してください。");
    } catch (error) {
      setStatus(error.message);
    }
  });

  elements.stopGameBtn.addEventListener("click", function () {
    game.stop();
    audioManager.stop(true);
    isPreviewing = false;
    setStatus("ゲームを停止しました。");
  });

  elements.timelineRange.addEventListener("input", async function (event) {
    if (!audioManager.hasAudio() || game.isPlaying) {
      return;
    }
    const duration = audioManager.getDurationMs();
    const nextMs = (Number(event.target.value) / 1000) * duration;
    await audioManager.seek(nextMs);
    elements.editorTime.value = String(Math.round(nextMs));
    editor.refresh();
  });

  elements.chartOffset.addEventListener("change", function () {
    chart.offsetMs = Number(elements.chartOffset.value || 0);
    setChart(chart, "譜面オフセットを更新しました。");
  });

  window.addEventListener("keydown", function (event) {
    const lane = config.keyMap[event.code];
    if (lane == null) {
      return;
    }
    if (event.repeat || isEditingField()) {
      return;
    }
    event.preventDefault();
    game.setLanePressed(lane, true);
    audioManager.playInputSound(lane).catch(function () {
    });
    game.tryHitLane(lane);
  });

  window.addEventListener("keyup", function (event) {
    const lane = config.keyMap[event.code];
    if (lane == null || isEditingField()) {
      return;
    }
    event.preventDefault();
    game.setLanePressed(lane, false);
  });

  window.addEventListener("resize", function () {
    renderer.resize();
  });

  window.addEventListener("blur", function () {
    for (let lane = 0; lane < config.laneCount; lane += 1) {
      game.setLanePressed(lane, false);
    }
  });

  function frame(now) {
    const deltaMs = now - lastFrame;
    lastFrame = now;

    if (!game.isPlaying && isPreviewing && !audioManager.isPlaying) {
      isPreviewing = false;
    }

    game.update(deltaMs);
    syncTimeline();
    refreshHud();
    updateMediaPresentation();

    if (!game.isPlaying && document.activeElement !== elements.editorTime && document.activeElement !== elements.editorEndTime) {
      elements.editorTime.value = String(Math.round(audioManager.getCurrentTimeMs()));
    }

    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
})();
