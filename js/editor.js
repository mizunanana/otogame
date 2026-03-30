(function () {
  "use strict";

  const chartApi = window.OtoGame.chart;

  function ChartEditor(elements, hooks) {
    this.elements = elements;
    this.hooks = hooks;
    this.selectedNoteId = null;
    this.bind();
  }

  ChartEditor.prototype.bind = function () {
    const self = this;

    this.elements.addNoteBtn.addEventListener("click", function () {
      const currentTime = self.hooks.getCurrentTime();
      const lane = Number(self.elements.editorLane.value);
      const type = self.elements.editorType.value;
      const startTime = Math.round(currentTime);
      const endTime = type === "hold"
        ? Math.max(startTime + 120, Number(self.elements.editorEndTime.value || startTime + 400))
        : null;
      const newId = window.OtoGame.utils.createId();
      const chart = chartApi.addNote(self.hooks.getChart(), {
        id: newId,
        time: startTime,
        lane: lane,
        type: type,
        endTime: endTime,
      });
      self.hooks.setChart(chart, "ノートを追加しました。");
      self.selectedNoteId = newId;
      self.refresh();
    });

    this.elements.updateNoteBtn.addEventListener("click", function () {
      if (!self.selectedNoteId) {
        self.hooks.setStatus("更新するノートを選択してください。");
        return;
      }
      const time = Number(self.elements.editorTime.value);
      const type = self.elements.editorType.value;
      const chart = chartApi.updateNote(self.hooks.getChart(), self.selectedNoteId, {
        time: time,
        lane: Number(self.elements.editorLane.value),
        type: type,
        endTime: type === "hold"
          ? Math.max(time + 1, Number(self.elements.editorEndTime.value || time + 400))
          : null,
      });
      self.hooks.setChart(chart, "ノートを更新しました。");
      self.refresh();
    });

    this.elements.deleteNoteBtn.addEventListener("click", function () {
      if (!self.selectedNoteId) {
        self.hooks.setStatus("削除するノートを選択してください。");
        return;
      }
      const chart = chartApi.removeNote(self.hooks.getChart(), self.selectedNoteId);
      self.selectedNoteId = null;
      self.hooks.setChart(chart, "ノートを削除しました。");
      self.refresh();
    });

    this.elements.sortNotesBtn.addEventListener("click", function () {
      self.hooks.setChart(chartApi.normalizeChart(self.hooks.getChart()), "ノートを整列しました。");
      self.refresh();
    });

    this.elements.nudgeBackBtn.addEventListener("click", function () {
      self.nudgeSelected(-10);
    });

    this.elements.nudgeForwardBtn.addEventListener("click", function () {
      self.nudgeSelected(10);
    });

    this.elements.duplicateNoteBtn.addEventListener("click", function () {
      if (!self.selectedNoteId) {
        self.hooks.setStatus("複製するノートを選択してください。");
        return;
      }
      const note = self.findSelectedNote();
      if (!note) {
        return;
      }
      const newId = window.OtoGame.utils.createId();
      const chart = chartApi.addNote(self.hooks.getChart(), {
        id: newId,
        time: note.time + 20,
        lane: note.lane,
        type: note.type || "tap",
        endTime: note.type === "hold" ? note.endTime + 20 : null,
      });
      self.hooks.setChart(chart, "ノートを複製しました。");
      self.selectedNoteId = newId;
      self.refresh();
    });

    this.elements.refreshJsonBtn.addEventListener("click", function () {
      self.syncJsonArea();
      self.hooks.setStatus("JSON表示を更新しました。");
    });

    this.elements.applyJsonBtn.addEventListener("click", function () {
      try {
        const chart = chartApi.parseChartText(self.elements.chartJson.value);
        self.selectedNoteId = chart.notes[0] ? chart.notes[0].id : null;
        self.hooks.setChart(chart, "JSONから譜面を反映しました。");
        self.refresh();
      } catch (error) {
        self.hooks.setStatus(error.message);
      }
    });

    this.elements.editorType.addEventListener("change", function () {
      self.updateEndTimeEnabled();
    });
  };

  ChartEditor.prototype.findSelectedNote = function () {
    const chart = this.hooks.getChart();
    return chart.notes.find(
      function (note) {
        return note.id === this.selectedNoteId;
      }.bind(this)
    );
  };

  ChartEditor.prototype.updateEndTimeEnabled = function () {
    const isHold = this.elements.editorType.value === "hold";
    this.elements.editorEndTime.disabled = !isHold;
  };

  ChartEditor.prototype.nudgeSelected = function (deltaMs) {
    if (!this.selectedNoteId) {
      this.hooks.setStatus("移動するノートを選択してください。");
      return;
    }
    const note = this.findSelectedNote();
    if (!note) {
      return;
    }
    const nextTime = Math.max(0, note.time + deltaMs);
    const nextEndTime =
      note.type === "hold" && Number.isFinite(Number(note.endTime))
        ? Math.max(nextTime + 1, note.endTime + deltaMs)
        : null;
    const chart = chartApi.updateNote(this.hooks.getChart(), this.selectedNoteId, {
      time: nextTime,
      lane: note.lane,
      type: note.type,
      endTime: nextEndTime,
    });
    this.hooks.setChart(chart, "ノートを移動しました。");
    this.refresh();
  };

  ChartEditor.prototype.selectNote = function (noteId) {
    this.selectedNoteId = noteId;
    this.refresh();
  };

  ChartEditor.prototype.syncJsonArea = function () {
    this.elements.chartJson.value = chartApi.serializeChart(this.hooks.getChart());
  };

  ChartEditor.prototype.refresh = function () {
    const chart = this.hooks.getChart();
    const currentTime = this.hooks.getCurrentTime();
    const self = this;

    if (!this.selectedNoteId && chart.notes[0]) {
      this.selectedNoteId = chart.notes[0].id;
    }

    const selected = this.findSelectedNote();
    if (selected) {
      this.elements.editorTime.value = String(selected.time);
      this.elements.editorLane.value = String(selected.lane);
      this.elements.editorType.value = selected.type || "tap";
      this.elements.editorEndTime.value = String(selected.endTime || selected.time + 400);
    } else {
      this.elements.editorTime.value = String(Math.round(currentTime));
      this.elements.editorLane.value = "0";
      this.elements.editorType.value = "tap";
      this.elements.editorEndTime.value = String(Math.round(currentTime + 400));
    }

    this.updateEndTimeEnabled();
    this.elements.noteList.innerHTML = "";

    const sorted = chart.notes.slice().sort(function (a, b) {
      return Math.abs(a.time - currentTime) - Math.abs(b.time - currentTime);
    });

    sorted.slice(0, 120).forEach(function (note) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "note-row" + (note.id === self.selectedNoteId ? " is-selected" : "");
      button.innerHTML =
        "<div>" +
        (note.type === "hold" ? "Hold" : "Tap") +
        " / Lane " +
        (note.lane + 1) +
        " / " +
        note.time +
        " ms</div><div class=\"note-row-meta\"><span>" +
        (note.type === "hold" ? "end: " + note.endTime + " ms" : "single") +
        "</span><span>diff: " +
        Math.round(note.time - currentTime) +
        " ms</span></div>";
      button.addEventListener("click", function () {
        self.selectNote(note.id);
      });
      self.elements.noteList.appendChild(button);
    });

    this.syncJsonArea();
  };

  window.OtoGame.editor = {
    ChartEditor: ChartEditor,
  };
})();
