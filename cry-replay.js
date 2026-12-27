(function (globalScope) {
  "use strict";

  // Plays a clip back with what was measured drawn on top: face lines, sound picture, pitch and moments.
  // Every caption is a measurement. Nothing here turns a cry into words or a reason.

  const { t } = globalScope.CryPatternI18n;
  const Face = globalScope.CryPatternFace;

  const GRID_SECONDS = 0.25;
  const BREATH_SECONDS = 1;
  const CHUNK_SECONDS = 3;
  const FRAME_MATCH_SECONDS = 0.25;
  const CHANGE_RATIO = 1.4;
  const COLORS = { face: "#ffd166", eyes: "#8ecbff", mouth: "#5fe3a1", pitch: "#ff8a3d" };

  function median(values) {
    const sorted = values.slice().sort((a, b) => a - b);
    return sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
  }

  // Splits a clip into quiet and sounding stretches; long stretches become pieces of about 3 seconds.
  function findStretches(isLoud, seconds) {
    const stretches = [];
    for (let at = 0; at < seconds; at += GRID_SECONDS) {
      let loudSteps = 0;
      for (let k = 0; k < 5; k += 1) {
        loudSteps += isLoud(at + k * 0.05) ? 1 : 0;
      }
      const loud = loudSteps >= 2;
      const end = Math.min(seconds, at + GRID_SECONDS);
      const last = stretches[stretches.length - 1];
      if (last && last.loud === loud) {
        last.end = end;
      } else {
        stretches.push({ loud, start: at, end });
      }
    }
    // Short gaps are breaths and short blips are noise, so they join the stretch before them.
    const merged = [];
    for (const item of stretches) {
      const last = merged[merged.length - 1];
      const isShort = item.end - item.start < (item.loud ? 0.5 : BREATH_SECONDS);
      if (last && (isShort || last.loud === item.loud)) {
        last.end = item.end;
      } else {
        merged.push(item);
      }
    }
    if (merged.length > 1 && merged[0].end - merged[0].start < 0.5) {
      merged[1].start = merged.shift().start;
    }
    return merged.flatMap((item) => {
      const pieces = item.loud ? Math.max(1, Math.round((item.end - item.start) / CHUNK_SECONDS)) : 1;
      const size = (item.end - item.start) / pieces;
      return Array.from({ length: pieces }, (_, i) => ({
        loud: item.loud,
        start: item.start + i * size,
        end: item.start + (i + 1) * size
      }));
    });
  }

  // Pure function: measured facts for each stretch of the clip.
  function findMoments(sound, envelope, frames) {
    const isLoud = Face.createLoudnessTest(envelope);
    if (!isLoud || !sound) {
      return [];
    }
    let previousLevel = 0;
    return findStretches(isLoud, sound.seconds).map((part) => {
      const inside = (time) => time >= part.start && time < part.end;
      const levels = envelope.values.filter((_, i) => inside(i * envelope.stepSeconds));
      const level = levels.reduce((sum, v) => sum + v, 0) / Math.max(1, levels.length);
      const pitches = sound.pitch.filter((hz, i) => hz > 0 && inside(i * sound.stepSeconds));
      const looks = (frames || []).filter((f) => inside(f.t));
      const seen = looks.filter((f) => f.m);

      const moment = { start: part.start, end: part.end, loud: part.loud, pitchHz: 0, change: null, mouth: null, faceHidden: false };
      if (part.loud) {
        moment.pitchHz = pitches.length >= 5 ? Math.round(median(pitches) / 10) * 10 : 0;
        if (previousLevel) {
          moment.change =
            level > previousLevel * CHANGE_RATIO ? "louder" : level * CHANGE_RATIO < previousLevel ? "softer" : null;
        }
        previousLevel = level;
      }
      if (looks.length) {
        moment.faceHidden = seen.length < looks.length * 0.4;
        if (!moment.faceHidden) {
          moment.mouth = Face.mouthState(median(seen.map((f) => f.m.mouthOpen)));
        }
      }
      return moment;
    });
  }

  const MOUTH_TEXT = { wide: "Mouth wide open", open: "Mouth open", closed: "Mouth nearly closed" };
  const EYES_TEXT = { shut: "Eyes shut", narrow: "Eyes narrow or shut", open: "Eyes open" };

  function describeMoment(moment, isCry) {
    const parts = [];
    if (moment.loud) {
      parts.push(t(isCry ? "Crying" : "Sound"));
      if (moment.change) {
        parts.push(t(moment.change));
      }
      if (moment.pitchHz) {
        parts.push(t("pitch about {hz} Hz", { hz: moment.pitchHz }));
      }
    } else {
      parts.push(t("Quiet for {n} seconds", { n: (moment.end - moment.start).toFixed(1) }));
    }
    if (moment.faceHidden) {
      parts.push(t("face or mouth hidden"));
    } else if (moment.mouth) {
      parts.push(t(MOUTH_TEXT[moment.mouth]));
    }
    return parts.join(" • ");
  }

  function drawFace(canvas, frame) {
    const ctx = canvas.getContext("2d");
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    const shape = frame && frame.shape;
    const labels = [];
    ctx.lineWidth = Math.max(2, w / 220);
    if (shape) {
      const px = (p) => [p[0] * w, p[1] * h];
      ctx.strokeStyle = COLORS.face;
      ctx.beginPath();
      ctx.arc(...px(shape.center), shape.radius * w, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = COLORS.eyes;
      for (const [from, to] of shape.eyes) {
        ctx.beginPath();
        ctx.moveTo(...px(from));
        ctx.lineTo(...px(to));
        ctx.stroke();
      }

      ctx.strokeStyle = COLORS.mouth;
      ctx.beginPath();
      ctx.ellipse(
        ...px(shape.mouth.center),
        shape.mouth.halfWidth * w,
        Math.max(1, shape.mouth.halfHeight * w),
        shape.mouth.angle,
        0,
        Math.PI * 2
      );
      ctx.stroke();
      labels.push([t(EYES_TEXT[Face.eyesState(frame.m.eyeOpen)]), COLORS.eyes]);
      labels.push([t(MOUTH_TEXT[Face.mouthState(frame.m.mouthOpen)]), COLORS.mouth]);
    } else {
      labels.push([t("Face not visible"), COLORS.face]);
    }

    const size = Math.max(12, Math.round(w / 32));
    ctx.font = "600 " + size + "px system-ui, sans-serif";
    ctx.textBaseline = "middle";
    labels.forEach(([text, color], i) => {
      const y = size * (1.2 + i * 1.9);
      ctx.fillStyle = "rgba(8, 14, 24, 0.78)";
      ctx.fillRect(size * 0.5, y - size * 0.8, ctx.measureText(text).width + size, size * 1.6);
      ctx.fillStyle = color;
      ctx.fillText(text, size, y);
    });
  }

  // Dark-to-bright picture of the sound, low notes at the bottom, with the pitch line on top.
  function paintSound(sound) {
    const canvas = document.createElement("canvas");
    canvas.width = sound.columns;
    canvas.height = sound.rows;
    const ctx = canvas.getContext("2d");
    const image = ctx.createImageData(sound.columns, sound.rows);
    for (let c = 0; c < sound.columns; c += 1) {
      for (let r = 0; r < sound.rows; r += 1) {
        const v = sound.levels[c * sound.rows + r];
        const at = ((sound.rows - 1 - r) * sound.columns + c) * 4;
        image.data[at] = 12 + v * 0.45;
        image.data[at + 1] = 20 + v * 0.75;
        image.data[at + 2] = 38 + v * 0.85;
        image.data[at + 3] = 255;
      }
    }
    ctx.putImageData(image, 0, 0);
    return canvas;
  }

  function drawSound(canvas, picture, sound, time) {
    const ctx = canvas.getContext("2d");
    const w = canvas.width;
    const h = canvas.height;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(picture, 0, 0, w, h);
    ctx.strokeStyle = COLORS.pitch;
    ctx.lineWidth = 3;
    ctx.beginPath();
    let drawing = false;
    sound.pitch.forEach((hz, i) => {
      if (!hz) {
        drawing = false;
        return;
      }
      const x = ((i + 0.5) / sound.columns) * w;
      const y = h - (hz / sound.maxHz) * h;
      if (drawing) {
        ctx.lineTo(x, y);
      } else {
        ctx.moveTo(x, y);
      }
      drawing = true;
    });
    ctx.stroke();
    ctx.fillStyle = "#ffffff";
    ctx.fillRect((Math.min(time, sound.seconds) / sound.seconds) * w - 1, 0, 3, h);
  }

  function frameAt(frames, time) {
    let best = null;
    for (const frame of frames) {
      if (!best || Math.abs(frame.t - time) < Math.abs(best.t - time)) {
        best = frame;
      }
    }
    return best && Math.abs(best.t - time) <= FRAME_MATCH_SECONDS ? best : null;
  }

  // ui: { box, stage, video, audio, overlay, sound, caption, pitch, list }
  function createPlayer(ui) {
    let clip = null;
    let media = null;
    let rafId = null;

    function draw() {
      if (!clip) {
        return;
      }
      const time = media.currentTime || 0;
      if (clip.frames) {
        drawFace(ui.overlay, frameAt(clip.frames, time));
      }
      drawSound(ui.sound, clip.picture, clip.sound, time);
      const hz = clip.sound.pitch[Math.floor(time / clip.sound.stepSeconds)];
      ui.pitch.textContent = hz ? t("Pitch {hz} Hz", { hz: Math.round(hz) }) : "—";
      let active = clip.moments.findIndex((m) => time < m.end);
      active = active < 0 ? clip.moments.length - 1 : active;
      ui.caption.textContent = active < 0 ? "" : describeMoment(clip.moments[active], clip.isCry);
      Array.from(ui.list.children).forEach((item, i) => item.classList.toggle("active", i === active));
    }

    function loop() {
      draw();
      rafId = media && !media.paused && !media.ended ? requestAnimationFrame(loop) : null;
    }

    function start() {
      if (rafId === null) {
        loop();
      }
    }

    for (const element of [ui.video, ui.audio]) {
      element.addEventListener("play", start);
      for (const name of ["pause", "seeked", "timeupdate", "loadeddata"]) {
        element.addEventListener(name, draw);
      }
    }
    ui.sound.addEventListener("click", (event) => {
      if (clip) {
        const box = ui.sound.getBoundingClientRect();
        media.currentTime = ((event.clientX - box.left) / box.width) * clip.sound.seconds;
      }
    });

    function clear() {
      clip = null;
      ui.box.hidden = true;
      for (const element of [ui.video, ui.audio]) {
        element.pause();
        element.removeAttribute("src");
        element.load();
      }
    }

    function renderList() {
      ui.list.innerHTML = "";
      for (const moment of clip.moments) {
        const item = document.createElement("li");
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = moment.start.toFixed(1) + "s  " + describeMoment(moment, clip.isCry);
        button.addEventListener("click", () => {
          media.currentTime = moment.start + 0.01;
          media.play().catch(() => {});
        });
        item.appendChild(button);
        ui.list.appendChild(item);
      }
    }

    return {
      clear,
      // Redraws the words after a language change.
      refresh() {
        if (clip) {
          renderList();
          draw();
        }
      },
      show({ url, isVideo, frames, sound, envelope, isCry }) {
        clear();
        if (!sound) {
          return;
        }
        clip = { frames, sound, isCry, picture: paintSound(sound), moments: findMoments(sound, envelope, frames) };
        media = isVideo ? ui.video : ui.audio;
        ui.video.hidden = !isVideo;
        ui.audio.hidden = isVideo;
        ui.stage.hidden = !isVideo && !frames;
        ui.stage.classList.toggle("sketch", !isVideo);
        ui.overlay.hidden = !frames;
        const known = (frames || []).find((f) => f.shape);
        const ratio = known ? known.shape.ratio : 0.75;
        ui.overlay.width = 640;
        ui.overlay.height = Math.round(640 * ratio);
        media.src = url;
        ui.box.hidden = false;
        renderList();
        draw();
      }
    };
  }

  globalScope.CryPatternReplay = { findMoments, describeMoment, drawFace, createPlayer };
})(typeof window !== "undefined" ? window : globalThis);
