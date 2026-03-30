(function () {
  "use strict";

  const config = window.OtoGame.config;
  const utils = window.OtoGame.utils;

  function Renderer(canvas) {
    this.canvas = canvas;
    this.context = canvas.getContext("2d");
    this.dpr = Math.max(1, window.devicePixelRatio || 1);
    this.resize();
  }

  Renderer.prototype.resize = function () {
    const rect = this.canvas.getBoundingClientRect();
    const width = Math.max(320, Math.round(rect.width * this.dpr));
    const height = Math.max(360, Math.round(rect.height * this.dpr));
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
  };

  Renderer.prototype.draw = function (state) {
    this.resize();

    const ctx = this.context;
    const width = this.canvas.width;
    const height = this.canvas.height;
    const sidePadding = width * 0.12;
    const trackWidth = width - sidePadding * 2;
    const laneWidth = trackWidth / config.laneCount;
    const hitLineY = height * 0.84;
    const noteHeight = Math.max(18, height * 0.03);
    const scrollWindow = config.scrollWindowMs / (state.chart.scrollSpeed || 1);

    ctx.clearRect(0, 0, width, height);

    const bg = ctx.createLinearGradient(0, 0, 0, height);
    if (state.hasVideoBackground) {
      bg.addColorStop(0, "rgba(8, 22, 36, 0.08)");
      bg.addColorStop(0.45, "rgba(4, 12, 22, 0.16)");
      bg.addColorStop(1, "rgba(2, 7, 14, 0.34)");
    } else {
      bg.addColorStop(0, "#0f2234");
      bg.addColorStop(1, "#040a10");
    }
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    ctx.fillStyle = state.hasVideoBackground ? "rgba(6, 18, 30, 0.2)" : "rgba(255,255,255,0.03)";
    ctx.fillRect(sidePadding, 0, trackWidth, height);

    for (let lane = 0; lane < config.laneCount; lane += 1) {
      const laneX = sidePadding + laneWidth * lane;
      const pressed = state.pressedLanes[lane];

      ctx.fillStyle = pressed
        ? "rgba(0, 240, 164, 0.22)"
        : state.hasVideoBackground
        ? "rgba(255, 255, 255, 0.035)"
        : "rgba(255, 255, 255, 0.015)";
      ctx.fillRect(laneX, 0, laneWidth, height);

      ctx.strokeStyle = "rgba(255,255,255,0.08)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(laneX, 0);
      ctx.lineTo(laneX, height);
      ctx.stroke();

      ctx.fillStyle = pressed ? "#00f0a4" : "#94acc6";
      ctx.font = "bold 24px Segoe UI";
      ctx.textAlign = "center";
      ctx.fillText(config.laneLabels[lane], laneX + laneWidth / 2, height - 20 * this.dpr);
    }

    ctx.beginPath();
    ctx.moveTo(sidePadding + trackWidth, 0);
    ctx.lineTo(sidePadding + trackWidth, height);
    ctx.strokeStyle = "rgba(255,255,255,0.08)";
    ctx.stroke();

    const hitGradient = ctx.createLinearGradient(0, hitLineY - 8, 0, hitLineY + 8);
    hitGradient.addColorStop(0, "rgba(255, 209, 102, 0.18)");
    hitGradient.addColorStop(0.5, "#ffd166");
    hitGradient.addColorStop(1, "rgba(255, 209, 102, 0.18)");
    ctx.fillStyle = hitGradient;
    ctx.fillRect(sidePadding, hitLineY - 4, trackWidth, 8);

    const notes = state.runtimeNotes || [];
    for (let i = 0; i < notes.length; i += 1) {
      const note = notes[i];
      if (note.hit || note.missed) {
        continue;
      }
      const headReferenceTime = note.headHit ? state.currentTimeMs : note.time;
      const delta = headReferenceTime - state.currentTimeMs;
      const tailDelta = note.type === "hold" ? note.endTime - state.currentTimeMs : delta;
      if (tailDelta < -config.judgmentWindows.miss || delta > scrollWindow) {
        continue;
      }

      const laneX = sidePadding + laneWidth * note.lane;
      const ratio = 1 - delta / scrollWindow;
      const y = utils.clamp(ratio, -0.2, 1.15) * hitLineY;
      const tailRatio = 1 - tailDelta / scrollWindow;
      const tailY = utils.clamp(tailRatio, -0.2, 1.2) * hitLineY;

      const fill = state.selectedNoteId === note.id ? "#ffd166" : ["#46d4ff", "#00f0a4", "#ff7aa2", "#a78bfa"][note.lane];
      if (note.type === "hold") {
        const bodyTop = Math.min(y, tailY);
        const bodyHeight = Math.max(12, Math.abs(tailY - y));
        ctx.fillStyle = note.holding ? "rgba(255, 209, 102, 0.78)" : "rgba(255, 255, 255, 0.24)";
        ctx.fillRect(laneX + laneWidth * 0.35, bodyTop, laneWidth * 0.3, bodyHeight);

        ctx.fillStyle = fill;
        ctx.fillRect(laneX + 14, tailY - noteHeight * 0.4, laneWidth - 28, noteHeight * 0.8);
      }

      ctx.fillStyle = fill;
      ctx.shadowColor = fill;
      ctx.shadowBlur = 18;
      ctx.fillRect(laneX + 10, y - noteHeight / 2, laneWidth - 20, noteHeight);
      ctx.shadowBlur = 0;
    }

    ctx.fillStyle = "#e8f3ff";
    ctx.textAlign = "left";
    ctx.font = "bold 22px Segoe UI";
    ctx.fillText(state.chart.metadata.title || "Untitled Chart", 18, 32);
    ctx.font = "16px Segoe UI";
    ctx.fillStyle = "rgba(232,243,255,0.74)";
    ctx.fillText("Difficulty: " + (state.chart.metadata.difficulty || "custom"), 18, 60);

    if (state.judgeFlashMs > 0) {
      ctx.textAlign = "center";
      ctx.font = "bold 42px Segoe UI";
      const alpha = utils.clamp(state.judgeFlashMs / 600, 0, 1);
      ctx.fillStyle = "rgba(255, 255, 255, " + alpha.toFixed(3) + ")";
      ctx.fillText(state.lastJudgeText || "Ready", width / 2, height * 0.2);
    }

    if (!state.isPlaying) {
      ctx.textAlign = "center";
      ctx.font = "bold 28px Segoe UI";
      ctx.fillStyle = "rgba(232,243,255,0.75)";
      ctx.fillText("Press Start Game when audio and chart are ready", width / 2, height * 0.12);
    }
  };

  window.OtoGame.renderer = {
    Renderer: Renderer,
  };
})();
