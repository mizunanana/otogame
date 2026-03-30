(function () {
  "use strict";

  const utils = window.OtoGame.utils;
  const config = window.OtoGame.config;

  function normalizeNote(note) {
    const lane = Math.trunc(Number(note.lane));
    const time = Math.round(Number(note.time));
    if (!Number.isFinite(lane) || !Number.isFinite(time)) {
      return null;
    }

    const wantsHold =
      String(note.type || "").toLowerCase() === "hold" || Number(note.endTime) > time;
    const parsedEndTime = Math.round(Number(note.endTime));
    const safeEndTime = Number.isFinite(parsedEndTime) ? parsedEndTime : time + 240;

    return {
      id: String(note.id || utils.createId()),
      lane: utils.clamp(lane, 0, config.laneCount - 1),
      time: Math.max(0, time),
      type: wantsHold ? "hold" : "tap",
      endTime: wantsHold ? Math.max(time + 1, safeEndTime) : null,
    };
  }

  function normalizeChart(chartLike) {
    const source = chartLike || {};
    const metadata = source.metadata || {};
    const notes = Array.isArray(source.notes) ? source.notes : [];

    const normalized = {
      version: 1,
      metadata: {
        title: String(metadata.title || source.title || "Untitled Chart"),
        artist: String(metadata.artist || source.artist || ""),
        difficulty: String(metadata.difficulty || source.difficulty || "custom"),
        audioFileName: String(metadata.audioFileName || source.audioFileName || ""),
        generated: Boolean(metadata.generated || source.generated),
      },
      offsetMs: Number.isFinite(Number(source.offsetMs)) ? Number(source.offsetMs) : 0,
      scrollSpeed: Number.isFinite(Number(source.scrollSpeed)) ? Number(source.scrollSpeed) : 1,
      notes: notes
        .map(normalizeNote)
        .filter(Boolean)
        .sort(function (a, b) {
          if (a.time !== b.time) {
            return a.time - b.time;
          }
          return a.lane - b.lane;
        }),
    };

    return normalized;
  }

  function createEmptyChart() {
    return normalizeChart({
      metadata: {
        title: "Untitled Chart",
        artist: "",
        difficulty: "custom",
        audioFileName: "",
        generated: false,
      },
      offsetMs: 0,
      scrollSpeed: 1,
      notes: [],
    });
  }

  function serializeChart(chart) {
    return JSON.stringify(normalizeChart(chart), null, 2);
  }

  function parseChartText(text) {
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch (error) {
      throw new Error("譜面JSONの解析に失敗しました。JSON形式を確認してください。");
    }
    return normalizeChart(parsed);
  }

  function cloneChart(chart) {
    return normalizeChart(JSON.parse(JSON.stringify(normalizeChart(chart))));
  }

  function updateNote(chart, noteId, nextValues) {
    const target = normalizeChart(chart);
    target.notes = target.notes.map(function (note) {
      if (note.id !== noteId) {
        return note;
      }
      return normalizeNote({
        id: note.id,
        lane: Number(nextValues.lane),
        time: Number(nextValues.time),
        type: nextValues.type || note.type,
        endTime: nextValues.endTime,
      });
    });
    return normalizeChart(target);
  }

  function addNote(chart, values) {
    const target = normalizeChart(chart);
    target.notes.push(
      normalizeNote({
        id: String(values.id || utils.createId()),
        lane: Number(values.lane),
        time: Number(values.time),
        type: values.type || "tap",
        endTime: values.endTime,
      })
    );
    return normalizeChart(target);
  }

  function removeNote(chart, noteId) {
    const target = normalizeChart(chart);
    target.notes = target.notes.filter(function (note) {
      return note.id !== noteId;
    });
    return normalizeChart(target);
  }

  window.OtoGame.chart = {
    normalizeChart: normalizeChart,
    createEmptyChart: createEmptyChart,
    serializeChart: serializeChart,
    parseChartText: parseChartText,
    cloneChart: cloneChart,
    updateNote: updateNote,
    addNote: addNote,
    removeNote: removeNote,
  };
})();
