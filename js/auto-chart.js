(function () {
  "use strict";

  const chartApi = window.OtoGame.chart;

  const difficultyProfiles = {
    easy: {
      label: "easy",
      thresholdBias: 1.18,
      minGapMs: 280,
      chordChance: 0.03,
      introSilenceMs: 850,
      holdChance: 0.16,
      holdMinMs: 420,
      holdMaxMs: 1100,
      fallbackBeatWeight: 0.34,
      sustainBias: 0.72,
      maximumDensity: 1.0,
    },
    normal: {
      label: "normal",
      thresholdBias: 0.98,
      minGapMs: 190,
      chordChance: 0.08,
      introSilenceMs: 700,
      holdChance: 0.24,
      holdMinMs: 400,
      holdMaxMs: 1200,
      fallbackBeatWeight: 0.46,
      sustainBias: 0.82,
      maximumDensity: 1.18,
    },
    hard: {
      label: "hard",
      thresholdBias: 0.86,
      minGapMs: 145,
      chordChance: 0.14,
      introSilenceMs: 580,
      holdChance: 0.3,
      holdMinMs: 360,
      holdMaxMs: 1280,
      fallbackBeatWeight: 0.62,
      sustainBias: 0.92,
      maximumDensity: 1.35,
    },
    expert: {
      label: "expert",
      thresholdBias: 0.74,
      minGapMs: 110,
      chordChance: 0.22,
      introSilenceMs: 460,
      holdChance: 0.36,
      holdMinMs: 320,
      holdMaxMs: 1360,
      fallbackBeatWeight: 0.78,
      sustainBias: 1.02,
      maximumDensity: 1.62,
    },
  };

  function toMono(buffer) {
    const channelCount = buffer.numberOfChannels;
    const mono = new Float32Array(buffer.length);

    for (let channel = 0; channel < channelCount; channel += 1) {
      const data = buffer.getChannelData(channel);
      for (let i = 0; i < buffer.length; i += 1) {
        mono[i] += data[i] / channelCount;
      }
    }

    return mono;
  }

  function createFrames(mono, sampleRate) {
    const frameSize = 1024;
    const hopSize = 512;
    const frames = [];

    for (let start = 0; start + frameSize < mono.length; start += hopSize) {
      let energySum = 0;
      let brightnessSum = 0;
      let zeroCrossings = 0;

      for (let i = 1; i < frameSize; i += 1) {
        const sample = mono[start + i];
        const previous = mono[start + i - 1];
        energySum += sample * sample;
        brightnessSum += Math.abs(sample - previous);
        if ((sample >= 0 && previous < 0) || (sample < 0 && previous >= 0)) {
          zeroCrossings += 1;
        }
      }

      frames.push({
        timeMs: (start / sampleRate) * 1000,
        energy: Math.sqrt(energySum / frameSize),
        brightness: brightnessSum / frameSize,
        zeroCross: zeroCrossings / frameSize,
        onset: 0,
        sustain: 0,
        localMean: 0,
        localStd: 0,
      });
    }

    return frames;
  }

  function smoothFrames(frames, radius) {
    return frames.map(function (frame, index) {
      let energy = 0;
      let brightness = 0;
      let zeroCross = 0;
      let count = 0;

      for (let i = index - radius; i <= index + radius; i += 1) {
        if (i >= 0 && i < frames.length) {
          energy += frames[i].energy;
          brightness += frames[i].brightness;
          zeroCross += frames[i].zeroCross;
          count += 1;
        }
      }

      return {
        timeMs: frame.timeMs,
        energy: count ? energy / count : frame.energy,
        brightness: count ? brightness / count : frame.brightness,
        zeroCross: count ? zeroCross / count : frame.zeroCross,
        onset: 0,
        sustain: 0,
        localMean: 0,
        localStd: 0,
      };
    });
  }

  function computeGlobalStats(frames) {
    if (!frames.length) {
      return { mean: 0, stdDev: 0 };
    }

    let sum = 0;
    for (let i = 0; i < frames.length; i += 1) {
      sum += frames[i].energy;
    }
    const mean = sum / frames.length;

    let variance = 0;
    for (let j = 0; j < frames.length; j += 1) {
      const diff = frames[j].energy - mean;
      variance += diff * diff;
    }

    return {
      mean: mean,
      stdDev: Math.sqrt(variance / frames.length),
    };
  }

  function enrichFrames(frames) {
    const localRadius = 18;

    for (let i = 0; i < frames.length; i += 1) {
      const current = frames[i];
      const previous = frames[Math.max(0, i - 1)];
      const prev2 = frames[Math.max(0, i - 2)];

      const energyRise = Math.max(0, current.energy - previous.energy);
      const brightRise = Math.max(0, current.brightness - previous.brightness);
      const detailRise = Math.max(0, current.zeroCross - previous.zeroCross);

      current.onset = energyRise * 1.1 + brightRise * 1.8 + detailRise * 0.8;
      current.sustain = Math.max(0, (current.energy + previous.energy + prev2.energy) / 3 - current.onset * 0.42);

      let sum = 0;
      let count = 0;
      for (let j = i - localRadius; j <= i + localRadius; j += 1) {
        if (j >= 0 && j < frames.length) {
          sum += frames[j].energy;
          count += 1;
        }
      }

      const localMean = count ? sum / count : current.energy;
      let variance = 0;
      for (let k = i - localRadius; k <= i + localRadius; k += 1) {
        if (k >= 0 && k < frames.length) {
          const diff = frames[k].energy - localMean;
          variance += diff * diff;
        }
      }

      current.localMean = localMean;
      current.localStd = count ? Math.sqrt(variance / count) : 0;
    }

    return frames;
  }

  function isLocalPeak(frames, index, key) {
    const current = frames[index][key];
    const prev = frames[index - 1][key];
    const next = frames[index + 1][key];
    return current > prev && current >= next;
  }

  function estimateBeatIntervalMs(candidateTimes) {
    const minBpm = 72;
    const maxBpm = 176;
    const minInterval = 60000 / maxBpm;
    const maxInterval = 60000 / minBpm;
    const buckets = {};

    for (let i = 1; i < candidateTimes.length; i += 1) {
      const interval = candidateTimes[i] - candidateTimes[i - 1];
      for (let multiple = 1; multiple <= 2; multiple += 1) {
        const normalized = interval / multiple;
        if (normalized < minInterval || normalized > maxInterval) {
          continue;
        }
        const bucket = Math.round(normalized / 5) * 5;
        buckets[bucket] = (buckets[bucket] || 0) + 1;
      }
    }

    let bestBucket = 500;
    let bestScore = -1;

    Object.keys(buckets).forEach(function (key) {
      const value = buckets[key];
      if (value > bestScore) {
        bestScore = value;
        bestBucket = Number(key);
      }
    });

    return bestBucket;
  }

  function pickLane(index, strength, previousLane, laneAvailableTimes, currentTimeMs) {
    const preferred = Math.floor((strength * 10000 + index) % 4);
    const candidates = [];

    for (let offset = 0; offset < 4; offset += 1) {
      const lane = (preferred + offset) % 4;
      if (laneAvailableTimes[lane] <= currentTimeMs) {
        candidates.push(lane);
      }
    }

    let lane = candidates.length ? candidates[0] : preferred;
    if (lane === previousLane && candidates.length > 1) {
      lane = candidates[1];
    } else if (lane === previousLane) {
      lane = (lane + 1) % 4;
    }
    return lane;
  }

  function estimateHoldDuration(frames, startIndex, profile) {
    const start = frames[startIndex];
    let endTime = start.timeMs + profile.holdMinMs;
    const sustainGate = start.localMean + start.localStd * 0.05;

    for (let i = startIndex + 1; i < frames.length; i += 1) {
      const frame = frames[i];
      const elapsed = frame.timeMs - start.timeMs;

      if (elapsed >= profile.holdMaxMs) {
        endTime = start.timeMs + profile.holdMaxMs;
        break;
      }

      if (elapsed >= profile.holdMinMs && frame.sustain < sustainGate && frame.onset > start.onset * 0.58) {
        endTime = frame.timeMs;
        break;
      }

      endTime = frame.timeMs;
    }

    return Math.max(start.timeMs + profile.holdMinMs, Math.min(endTime, start.timeMs + profile.holdMaxMs));
  }

  function shouldMakeHold(frame, profile, lastAcceptedTime, beatIntervalMs) {
    const sustained = frame.sustain > frame.localMean * profile.sustainBias;
    const spacing = frame.timeMs - lastAcceptedTime > beatIntervalMs * 0.9;
    const probabilistic = Math.random() < profile.holdChance;
    return sustained && spacing && probabilistic;
  }

  function shouldAddChord(profileLabel, intensity) {
    if (profileLabel === "expert") {
      return intensity > 1.9;
    }
    if (profileLabel === "hard") {
      return intensity > 2.25;
    }
    if (profileLabel === "normal") {
      return intensity > 2.8;
    }
    return intensity > 4;
  }

  function generatePrimaryCandidates(frames, profile, stats) {
    const candidates = [];

    for (let i = 1; i < frames.length - 1; i += 1) {
      const frame = frames[i];
      if (frame.timeMs < profile.introSilenceMs) {
        continue;
      }

      const adaptiveThreshold = frame.localMean + frame.localStd * profile.thresholdBias;
      const onsetThreshold = frame.localStd * 0.18 + stats.stdDev * 0.12;
      const onsetPeak = isLocalPeak(frames, i, "onset");
      const energyPeak = isLocalPeak(frames, i, "energy");
      const strongEnergy = frame.energy >= adaptiveThreshold;
      const strongOnset = frame.onset >= onsetThreshold;

      if ((onsetPeak && strongOnset) || (energyPeak && strongEnergy)) {
        candidates.push({
          index: i,
          timeMs: frame.timeMs,
          strength: frame.onset * 1.7 + frame.energy * 2.2 + frame.sustain * 0.6,
          typeHint: frame.onset > frame.sustain ? "tap" : "hold",
        });
      }
    }

    return candidates.sort(function (a, b) {
      return a.timeMs - b.timeMs;
    });
  }

  function addFallbackCandidates(frames, candidates, profile, beatIntervalMs) {
    if (!candidates.length) {
      return candidates;
    }

    const extended = candidates.slice();
    const occupied = candidates.map(function (candidate) {
      return candidate.timeMs;
    });

    for (let i = 0; i < candidates.length - 1; i += 1) {
      const current = candidates[i];
      const next = candidates[i + 1];
      const gap = next.timeMs - current.timeMs;

      if (gap < beatIntervalMs * 1.7) {
        continue;
      }

      for (let probeTime = current.timeMs + beatIntervalMs; probeTime < next.timeMs - beatIntervalMs * 0.35; probeTime += beatIntervalMs) {
        let bestFrame = null;
        let bestScore = 0;

        for (let j = 0; j < frames.length; j += 1) {
          const frame = frames[j];
          if (Math.abs(frame.timeMs - probeTime) > beatIntervalMs * 0.28) {
            continue;
          }
          const score =
            frame.energy * 1.4 +
            frame.sustain * profile.fallbackBeatWeight +
            frame.onset * 0.55;

          if (score > bestScore && frame.timeMs > profile.introSilenceMs) {
            bestScore = score;
            bestFrame = { index: j, timeMs: frame.timeMs, strength: score, typeHint: "hold" };
          }
        }

        if (!bestFrame) {
          continue;
        }

        const tooClose = occupied.some(function (timeMs) {
          return Math.abs(timeMs - bestFrame.timeMs) < profile.minGapMs * 0.82;
        });

        if (!tooClose) {
          occupied.push(bestFrame.timeMs);
          extended.push(bestFrame);
        }
      }
    }

    return extended.sort(function (a, b) {
      return a.timeMs - b.timeMs;
    });
  }

  function enforceDensity(candidates, profile) {
    if (!candidates.length) {
      return candidates;
    }

    const filtered = [];
    let lastTime = -Infinity;
    const minGap = profile.minGapMs / profile.maximumDensity;

    for (let i = 0; i < candidates.length; i += 1) {
      const candidate = candidates[i];
      if (candidate.timeMs - lastTime >= minGap) {
        filtered.push(candidate);
        lastTime = candidate.timeMs;
      } else if (filtered.length) {
        const previous = filtered[filtered.length - 1];
        if (candidate.strength > previous.strength) {
          filtered[filtered.length - 1] = candidate;
          lastTime = candidate.timeMs;
        }
      }
    }

    return filtered;
  }

  function buildNotes(frames, candidates, profile, stats, beatIntervalMs) {
    const notes = [];
    const laneAvailableTimes = [0, 0, 0, 0];
    let previousLane = -1;
    let lastAcceptedTime = -Infinity;

    for (let i = 0; i < candidates.length; i += 1) {
      const candidate = candidates[i];
      if (candidate.timeMs - lastAcceptedTime < profile.minGapMs * 0.7) {
        continue;
      }

      const frame = frames[candidate.index];
      const intensity = stats.stdDev > 0 ? (frame.energy - stats.mean) / stats.stdDev : 0;
      const lane = pickLane(notes.length, candidate.strength, previousLane, laneAvailableTimes, candidate.timeMs);
      const makeHold = candidate.typeHint === "hold" && shouldMakeHold(frame, profile, lastAcceptedTime, beatIntervalMs);

      if (makeHold) {
        const endTime = Math.round(estimateHoldDuration(frames, candidate.index, profile));
        notes.push({
          time: Math.round(candidate.timeMs),
          lane: lane,
          type: "hold",
          endTime: endTime,
        });
        laneAvailableTimes[lane] = endTime + 34;
      } else {
        notes.push({
          time: Math.round(candidate.timeMs),
          lane: lane,
          type: "tap",
        });
        laneAvailableTimes[lane] = candidate.timeMs + Math.max(28, profile.minGapMs * 0.34);
      }

      if (shouldAddChord(profile.label, intensity) && Math.random() < profile.chordChance) {
        const chordLane = (lane + 2) % 4;
        if (laneAvailableTimes[chordLane] <= candidate.timeMs + 20) {
          notes.push({
            time: Math.round(candidate.timeMs),
            lane: chordLane,
            type: "tap",
          });
          laneAvailableTimes[chordLane] = candidate.timeMs + Math.max(28, profile.minGapMs * 0.34);
        }
      }

      previousLane = lane;
      lastAcceptedTime = candidate.timeMs;
    }

    return notes;
  }

  function generateChart(audioBuffer, difficulty, options) {
    const profile = difficultyProfiles[difficulty] || difficultyProfiles.normal;
    const mono = toMono(audioBuffer);
    const frames = enrichFrames(smoothFrames(createFrames(mono, audioBuffer.sampleRate), 2));
    const stats = computeGlobalStats(frames);

    let candidates = generatePrimaryCandidates(frames, profile, stats);
    const candidateTimes = candidates.map(function (candidate) {
      return candidate.timeMs;
    });
    const beatIntervalMs = estimateBeatIntervalMs(candidateTimes);

    candidates = addFallbackCandidates(frames, candidates, profile, beatIntervalMs);
    candidates = enforceDensity(candidates, profile);

    const notes = buildNotes(frames, candidates, profile, stats, beatIntervalMs);

    const chart = chartApi.normalizeChart({
      metadata: {
        title: options.title || "Auto Generated Chart",
        artist: options.artist || "",
        difficulty: profile.label,
        audioFileName: options.audioFileName || "",
        generated: true,
      },
      offsetMs: Number(options.offsetMs) || 0,
      scrollSpeed: 1,
      notes: notes,
    });

    return {
      chart: chart,
      summary: {
        noteCount: chart.notes.length,
        beatIntervalMs: beatIntervalMs,
        difficulty: profile.label,
      },
    };
  }

  window.OtoGame.autoChart = {
    generateChart: generateChart,
  };
})();
