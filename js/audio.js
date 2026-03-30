(function () {
  "use strict";

  const utils = window.OtoGame.utils;

  function AudioManager() {
    this.audioContext = null;
    this.gainNode = null;
    this.sfxGainNode = null;
    this.buffer = null;
    this.analysisBuffer = null;
    this.fileName = "";
    this.source = null;
    this.mediaElement = null;
    this.mediaSourceNode = null;
    this.mediaObjectUrl = null;
    this.mode = "buffer";
    this.startedAtContextTime = 0;
    this.startedOffsetSeconds = 0;
    this.pausedAtSeconds = 0;
    this.isPlaying = false;
  }

  AudioManager.prototype.ensureContext = async function () {
    if (!this.audioContext) {
      const Context = window.AudioContext || window.webkitAudioContext;
      this.audioContext = new Context();

      this.gainNode = this.audioContext.createGain();
      this.gainNode.gain.value = 0.9;
      this.gainNode.connect(this.audioContext.destination);

      this.sfxGainNode = this.audioContext.createGain();
      this.sfxGainNode.gain.value = 0.12;
      this.sfxGainNode.connect(this.audioContext.destination);
    }

    if (this.audioContext.state === "suspended") {
      await this.audioContext.resume();
    }

    this.ensureMediaRouting();
  };

  AudioManager.prototype.attachMediaElement = function (element) {
    if (this.mediaElement === element) {
      return;
    }

    this.mediaElement = element;
    if (this.mediaElement) {
      this.mediaElement.preload = "auto";
      this.mediaElement.playsInline = true;
      this.mediaElement.addEventListener(
        "ended",
        function () {
          this.isPlaying = false;
          this.pausedAtSeconds = this.getCurrentTimeMs() / 1000;
        }.bind(this)
      );
    }

    this.ensureMediaRouting();
  };

  AudioManager.prototype.ensureMediaRouting = function () {
    if (!this.audioContext || !this.mediaElement || this.mediaSourceNode) {
      return;
    }

    this.mediaSourceNode = this.audioContext.createMediaElementSource(this.mediaElement);
    this.mediaSourceNode.connect(this.gainNode);
  };

  AudioManager.prototype.clearMediaElementSource = function () {
    if (!this.mediaElement) {
      return;
    }

    this.mediaElement.pause();
    this.mediaElement.removeAttribute("src");
    this.mediaElement.load();

    if (this.mediaObjectUrl) {
      URL.revokeObjectURL(this.mediaObjectUrl);
      this.mediaObjectUrl = null;
    }
  };

  AudioManager.prototype.loadFile = async function (file) {
    await this.ensureContext();
    const arrayBuffer = await utils.readFileAsArrayBuffer(file);
    const audioBuffer = await this.audioContext.decodeAudioData(arrayBuffer.slice(0));

    this.stop(true);
    this.clearMediaElementSource();

    this.mode = "buffer";
    this.buffer = audioBuffer;
    this.analysisBuffer = audioBuffer;
    this.fileName = file.name || "";
    this.pausedAtSeconds = 0;

    return audioBuffer;
  };

  AudioManager.prototype.loadVideoFile = async function (file) {
    await this.ensureContext();
    if (!this.mediaElement) {
      throw new Error("動画表示用の要素が見つかりません。");
    }

    const arrayBuffer = await utils.readFileAsArrayBuffer(file);
    let audioBuffer;
    try {
      audioBuffer = await this.audioContext.decodeAudioData(arrayBuffer.slice(0));
    } catch (error) {
      throw new Error("この mp4 の音声を解析できませんでした。別の mp4 か mp3 / ogg を試してください。");
    }

    this.stop(true);
    this.buffer = null;
    this.analysisBuffer = audioBuffer;
    this.fileName = file.name || "";
    this.mode = "media";
    this.pausedAtSeconds = 0;

    this.clearMediaElementSource();
    this.mediaObjectUrl = URL.createObjectURL(file);
    this.mediaElement.src = this.mediaObjectUrl;

    await new Promise(
      function (resolve, reject) {
        const onLoaded = function () {
          cleanup();
          resolve();
        };
        const onError = function () {
          cleanup();
          reject(new Error("mp4 の読み込みに失敗しました。"));
        };
        const cleanup = function () {
          this.mediaElement.removeEventListener("loadedmetadata", onLoaded);
          this.mediaElement.removeEventListener("error", onError);
        }.bind(this);

        this.mediaElement.addEventListener("loadedmetadata", onLoaded);
        this.mediaElement.addEventListener("error", onError);
        this.mediaElement.load();
      }.bind(this)
    );

    return audioBuffer;
  };

  AudioManager.prototype.createSource = function () {
    if (!this.audioContext || !this.buffer) {
      return null;
    }
    const source = this.audioContext.createBufferSource();
    source.buffer = this.buffer;
    source.connect(this.gainNode);
    return source;
  };

  AudioManager.prototype.primePlayback = async function () {
    await this.ensureContext();
    if (this.mode !== "media" || !this.mediaElement) {
      return;
    }

    const targetTime = this.mediaElement.currentTime || 0;
    try {
      await this.mediaElement.play();
      this.mediaElement.pause();
      this.mediaElement.currentTime = targetTime;
    } catch (error) {
    }
  };

  AudioManager.prototype.play = async function (offsetMs) {
    if (!this.analysisBuffer && !this.buffer) {
      throw new Error("音源が読み込まれていません。");
    }

    await this.ensureContext();

    if (this.mode === "media") {
      if (!this.mediaElement) {
        throw new Error("動画が読み込まれていません。");
      }

      const durationMs = this.getDurationMs();
      const offsetSeconds = Math.max(0, Math.min(durationMs / 1000, (offsetMs != null ? offsetMs : this.pausedAtSeconds * 1000) / 1000));
      this.mediaElement.currentTime = offsetSeconds;
      this.pausedAtSeconds = offsetSeconds;
      await this.mediaElement.play();
      this.isPlaying = true;
      return offsetSeconds * 1000;
    }

    const offsetSeconds = Math.max(
      0,
      Math.min(this.buffer.duration, (offsetMs != null ? offsetMs : this.pausedAtSeconds * 1000) / 1000)
    );

    this.stop(false);
    this.source = this.createSource();
    this.startedOffsetSeconds = offsetSeconds;
    this.startedAtContextTime = this.audioContext.currentTime;
    this.isPlaying = true;

    const self = this;
    this.source.onended = function () {
      if (!self.isPlaying) {
        return;
      }
      self.pausedAtSeconds = self.getCurrentTimeMs() / 1000;
      self.isPlaying = false;
      self.source = null;
    };

    this.source.start(0, offsetSeconds);
    return offsetSeconds * 1000;
  };

  AudioManager.prototype.pause = function () {
    if (!this.isPlaying) {
      return this.getCurrentTimeMs();
    }

    if (this.mode === "media" && this.mediaElement) {
      this.mediaElement.pause();
      this.pausedAtSeconds = this.mediaElement.currentTime;
      this.isPlaying = false;
      return this.pausedAtSeconds * 1000;
    }

    this.pausedAtSeconds = this.getCurrentTimeMs() / 1000;
    this.stop(false);
    return this.pausedAtSeconds * 1000;
  };

  AudioManager.prototype.stop = function (resetPosition) {
    if (this.source) {
      try {
        this.source.onended = null;
        this.source.stop();
      } catch (error) {
      }
      this.source.disconnect();
      this.source = null;
    }

    if (this.mediaElement) {
      this.mediaElement.pause();
      if (resetPosition) {
        try {
          this.mediaElement.currentTime = 0;
        } catch (error) {
        }
      }
    }

    this.isPlaying = false;
    if (resetPosition) {
      this.pausedAtSeconds = 0;
    }
  };

  AudioManager.prototype.seek = async function (ms) {
    if (!this.analysisBuffer && !this.buffer) {
      return 0;
    }

    const nextMs = Math.max(0, Math.min(this.getDurationMs(), ms));
    this.pausedAtSeconds = nextMs / 1000;

    if (this.mode === "media" && this.mediaElement) {
      this.mediaElement.currentTime = nextMs / 1000;
      return nextMs;
    }

    if (this.isPlaying) {
      await this.play(nextMs);
    }

    return nextMs;
  };

  AudioManager.prototype.getCurrentTimeMs = function () {
    if (!this.analysisBuffer && !this.buffer) {
      return 0;
    }

    if (this.mode === "media" && this.mediaElement) {
      return Math.max(0, Math.min(this.mediaElement.currentTime * 1000, this.getDurationMs()));
    }

    if (this.isPlaying && this.audioContext) {
      const elapsed = this.audioContext.currentTime - this.startedAtContextTime;
      const position = (this.startedOffsetSeconds + elapsed) * 1000;
      return Math.max(0, Math.min(position, this.buffer.duration * 1000));
    }
    return Math.max(0, Math.min(this.pausedAtSeconds * 1000, this.getDurationMs()));
  };

  AudioManager.prototype.getDurationMs = function () {
    if (this.mode === "media" && this.mediaElement && Number.isFinite(this.mediaElement.duration)) {
      return this.mediaElement.duration * 1000;
    }
    if (this.analysisBuffer) {
      return this.analysisBuffer.duration * 1000;
    }
    return this.buffer ? this.buffer.duration * 1000 : 0;
  };

  AudioManager.prototype.getAnalysisBuffer = function () {
    return this.analysisBuffer || this.buffer;
  };

  AudioManager.prototype.hasAudio = function () {
    return Boolean(this.getAnalysisBuffer());
  };

  AudioManager.prototype.hasVideo = function () {
    return this.mode === "media" && this.mediaElement && Boolean(this.mediaElement.currentSrc || this.mediaElement.src);
  };

  AudioManager.prototype.playInputSound = async function (lane) {
    await this.ensureContext();

    const now = this.audioContext.currentTime;
    const osc = this.audioContext.createOscillator();
    const gain = this.audioContext.createGain();
    const filter = this.audioContext.createBiquadFilter();

    const baseFrequencies = [420, 520, 620, 720];
    const frequency = baseFrequencies[lane] || 520;

    osc.type = "triangle";
    osc.frequency.setValueAtTime(frequency, now);
    osc.frequency.exponentialRampToValueAtTime(frequency * 0.72, now + 0.06);

    filter.type = "lowpass";
    filter.frequency.setValueAtTime(1800, now);
    filter.Q.value = 0.8;

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.18, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGainNode);

    osc.start(now);
    osc.stop(now + 0.08);
  };

  window.OtoGame.audio = {
    AudioManager: AudioManager,
  };
})();
