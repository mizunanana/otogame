(function () {
  "use strict";

  const config = window.OtoGame.config;
  const chartApi = window.OtoGame.chart;

  function GameController(audioManager) {
    this.audioManager = audioManager;
    this.chart = chartApi.createEmptyChart();
    this.runtimeNotes = [];
    this.pressedLanes = [false, false, false, false];
    this.isPlaying = false;
    this.audioStarted = false;
    this.startTimestamp = 0;
    this.currentTimeMs = 0;
    this.score = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.lastJudgeText = "Ready";
    this.judgeFlashMs = 0;
  }

  GameController.prototype.createRuntimeNote = function (note) {
    const offset = Number.isFinite(Number(this.chart.offsetMs)) ? Number(this.chart.offsetMs) : 0;
    return {
      id: note.id,
      time: note.time + offset,
      endTime: note.type === "hold" && Number.isFinite(Number(note.endTime)) ? note.endTime + offset : null,
      lane: note.lane,
      type: note.type || "tap",
      headHit: false,
      holding: false,
      hit: false,
      missed: false,
    };
  };

  GameController.prototype.setChart = function (chart) {
    this.chart = chartApi.normalizeChart(chart);
    this.resetRuntime();
  };

  GameController.prototype.resetRuntime = function () {
    this.runtimeNotes = this.chart.notes.map(
      function (note) {
        return this.createRuntimeNote(note);
      }.bind(this)
    );
    this.score = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.lastJudgeText = "Ready";
    this.judgeFlashMs = 0;
    this.currentTimeMs = 0;
  };

  GameController.prototype.start = async function () {
    if (!this.audioManager.hasAudio()) {
      throw new Error("音源ファイルを先に読み込んでください。");
    }

    this.audioManager.stop(true);
    this.resetRuntime();
    this.isPlaying = true;
    this.audioStarted = false;
    this.startTimestamp = performance.now();
    this.currentTimeMs = -config.leadInMs;
  };

  GameController.prototype.stop = function () {
    this.audioManager.stop(true);
    this.isPlaying = false;
    this.audioStarted = false;
    this.currentTimeMs = 0;
    this.score = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.lastJudgeText = "Stopped";
    this.judgeFlashMs = 500;
    this.runtimeNotes = this.chart.notes.map(
      function (note) {
        return this.createRuntimeNote(note);
      }.bind(this)
    );
  };

  GameController.prototype.update = function (deltaMs) {
    if (!this.isPlaying) {
      this.currentTimeMs = this.audioManager.getCurrentTimeMs();
      this.judgeFlashMs = Math.max(0, this.judgeFlashMs - deltaMs);
      return;
    }

    const elapsed = performance.now() - this.startTimestamp;
    if (!this.audioStarted) {
      this.currentTimeMs = elapsed - config.leadInMs;
      if (this.currentTimeMs >= 0) {
        this.audioStarted = true;
        this.audioManager.play(0).catch(function () {
        });
      }
    } else {
      this.currentTimeMs = this.audioManager.getCurrentTimeMs();
    }

    this.processMisses();
    this.processHolds();
    this.judgeFlashMs = Math.max(0, this.judgeFlashMs - deltaMs);

    const allResolved = this.runtimeNotes.every(function (note) {
      return note.hit || note.missed;
    });
    const durationMs = this.audioManager.getDurationMs();
    if (allResolved && this.currentTimeMs >= durationMs + 250) {
      this.isPlaying = false;
      this.lastJudgeText = "Finished";
      this.judgeFlashMs = 900;
    }
  };

  GameController.prototype.processMisses = function () {
    const missWindow = config.judgmentWindows.miss;
    for (let i = 0; i < this.runtimeNotes.length; i += 1) {
      const note = this.runtimeNotes[i];
      if (note.hit || note.missed || note.headHit) {
        continue;
      }
      if (this.currentTimeMs - note.time > missWindow) {
        note.missed = true;
        this.combo = 0;
        this.lastJudgeText = "Miss";
        this.judgeFlashMs = 400;
      }
    }
  };

  GameController.prototype.processHolds = function () {
    const releaseWindow = config.judgmentWindows.good;
    for (let i = 0; i < this.runtimeNotes.length; i += 1) {
      const note = this.runtimeNotes[i];
      if (note.type !== "hold" || !note.headHit || note.hit || note.missed) {
        continue;
      }

      if (!this.pressedLanes[note.lane] && this.currentTimeMs < note.endTime - releaseWindow) {
        note.holding = false;
        note.missed = true;
        this.combo = 0;
        this.lastJudgeText = "Miss";
        this.judgeFlashMs = 400;
        continue;
      }

      if (this.currentTimeMs >= note.endTime - releaseWindow) {
        note.holding = false;
        note.hit = true;
        this.score += config.holdScoreBonus;
        this.lastJudgeText = "Hold";
        this.judgeFlashMs = 320;
      }
    }
  };

  GameController.prototype.tryHitLane = function (lane) {
    if (!this.isPlaying) {
      return;
    }

    const candidate = this.runtimeNotes.find(function (note) {
      return !note.hit && !note.missed && !note.headHit && note.lane === lane;
    });

    if (!candidate) {
      return;
    }

    const diff = Math.abs(candidate.time - this.currentTimeMs);
    let judge = null;

    if (diff <= config.judgmentWindows.perfect) {
      judge = "Perfect";
    } else if (diff <= config.judgmentWindows.great) {
      judge = "Great";
    } else if (diff <= config.judgmentWindows.good) {
      judge = "Good";
    }

    if (!judge) {
      return;
    }

    candidate.headHit = true;
    if (candidate.type === "hold") {
      candidate.holding = true;
    } else {
      candidate.hit = true;
    }

    const scoreKey = judge.toLowerCase();
    this.score += config.judgeScores[scoreKey] || 0;
    this.combo += 1;
    this.maxCombo = Math.max(this.maxCombo, this.combo);
    this.lastJudgeText = judge;
    this.judgeFlashMs = 650;
  };

  GameController.prototype.setLanePressed = function (lane, pressed) {
    this.pressedLanes[lane] = pressed;
  };

  GameController.prototype.getPublicState = function (selectedNoteId) {
    return {
      chart: this.chart,
      runtimeNotes: this.runtimeNotes,
      pressedLanes: this.pressedLanes,
      isPlaying: this.isPlaying,
      currentTimeMs: this.currentTimeMs,
      score: this.score,
      combo: this.combo,
      maxCombo: this.maxCombo,
      lastJudgeText: this.lastJudgeText,
      judgeFlashMs: this.judgeFlashMs,
      selectedNoteId: selectedNoteId || null,
    };
  };

  window.OtoGame.game = {
    GameController: GameController,
  };
})();
