(function (globalScope) {
  "use strict";

  const TARGET_SAMPLE_RATE = 16000;
  const FRAME_SIZE = 512;
  const HOP_SIZE = 256;
  const NUM_MEL_BANDS = 26;
  const NUM_MFCC = 13;
  const MEL_MIN_HZ = 100;
  const MEL_MAX_HZ = 7600;
  const CRY_F0_MIN_HZ = 220;
  // Very high-pitched cries pass 1000 Hz, so search well above the usual 400-600 Hz.
  const CRY_F0_MAX_HZ = 2000;
  // Raise whenever the measurements change: fingerprints of different versions must not be compared.
  const FEATURE_VERSION = 2;
  const MAX_ANALYZED_SECONDS = 30;
  const MIN_RECORDING_SECONDS = 0.4;

  const FEATURE_NAMES = [];
  for (let i = 0; i < NUM_MFCC; i += 1) {
    FEATURE_NAMES.push("mfcc_" + i + "_mean");
  }
  for (let i = 0; i < NUM_MFCC; i += 1) {
    FEATURE_NAMES.push("mfcc_" + i + "_std");
  }
  FEATURE_NAMES.push(
    "f0_median_hz",
    "f0_std_hz",
    "voiced_ratio",
    "spectral_centroid_hz",
    "spectral_bandwidth_hz",
    "spectral_rolloff_hz",
    "spectral_flatness",
    "zcr_mean",
    "energy_modulation"
  );

  function hzToMel(hz) {
    return 2595 * Math.log10(1 + hz / 700);
  }

  function melToHz(mel) {
    return 700 * (Math.pow(10, mel / 2595) - 1);
  }

  function createHannWindow(size) {
    const windowArr = new Float32Array(size);
    for (let i = 0; i < size; i += 1) {
      windowArr[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (size - 1)));
    }
    return windowArr;
  }

  function createMelFilterbank(fftSize, sampleRate, numBands, minHz, maxHz) {
    const numBins = fftSize / 2 + 1;
    const minMel = hzToMel(minHz);
    const maxMel = hzToMel(Math.min(maxHz, sampleRate / 2));
    const binPoints = new Int32Array(numBands + 2);

    for (let i = 0; i < numBands + 2; i += 1) {
      const mel = minMel + ((maxMel - minMel) * i) / (numBands + 1);
      const hz = melToHz(mel);
      binPoints[i] = Math.min(numBins - 1, Math.max(0, Math.floor(((fftSize + 1) * hz) / sampleRate)));
    }

    const bank = [];
    for (let band = 1; band <= numBands; band += 1) {
      const weights = new Float32Array(numBins);
      const left = binPoints[band - 1];
      const center = binPoints[band];
      const right = binPoints[band + 1];

      if (center > left) {
        for (let k = left; k < center; k += 1) {
          weights[k] = (k - left) / (center - left);
        }
      }
      if (right > center) {
        for (let k = center; k <= right; k += 1) {
          weights[k] = (right - k) / (right - center);
        }
      }
      bank.push(weights);
    }
    return bank;
  }

  function createDctMatrix(numCepstra, numBands) {
    const matrix = [];
    for (let c = 0; c < numCepstra; c += 1) {
      const row = new Float32Array(numBands);
      for (let b = 0; b < numBands; b += 1) {
        row[b] = Math.cos((Math.PI * c * (b + 0.5)) / numBands);
      }
      matrix.push(row);
    }
    return matrix;
  }

  const HANN_WINDOW = createHannWindow(FRAME_SIZE);
  const MEL_BANK = createMelFilterbank(FRAME_SIZE, TARGET_SAMPLE_RATE, NUM_MEL_BANDS, MEL_MIN_HZ, MEL_MAX_HZ);
  const DCT_MATRIX = createDctMatrix(NUM_MFCC, NUM_MEL_BANDS);

  // In-place iterative radix-2 Cooley-Tukey FFT. Length must be a power of two.
  function computeFft(real, imag) {
    const n = real.length;
    let j = 0;
    for (let i = 1; i < n; i += 1) {
      let bit = n >> 1;
      while (j & bit) {
        j ^= bit;
        bit >>= 1;
      }
      j ^= bit;
      if (i < j) {
        const tmpR = real[i];
        real[i] = real[j];
        real[j] = tmpR;
        const tmpI = imag[i];
        imag[i] = imag[j];
        imag[j] = tmpI;
      }
    }

    for (let len = 2; len <= n; len <<= 1) {
      const halfLen = len >> 1;
      const angle = (-2 * Math.PI) / len;
      const wStepR = Math.cos(angle);
      const wStepI = Math.sin(angle);

      for (let start = 0; start < n; start += len) {
        let wR = 1;
        let wI = 0;
        for (let k = 0; k < halfLen; k += 1) {
          const evenIdx = start + k;
          const oddIdx = evenIdx + halfLen;
          const tR = wR * real[oddIdx] - wI * imag[oddIdx];
          const tI = wR * imag[oddIdx] + wI * real[oddIdx];
          real[oddIdx] = real[evenIdx] - tR;
          imag[oddIdx] = imag[evenIdx] - tI;
          real[evenIdx] += tR;
          imag[evenIdx] += tI;

          const nextWR = wR * wStepR - wI * wStepI;
          wI = wR * wStepI + wI * wStepR;
          wR = nextWR;
        }
      }
    }
  }

  const SINC_ZEROS = 16;
  const SINC_STEPS = 256;
  const SINC_TABLE = (() => {
    const table = new Float32Array(SINC_ZEROS * SINC_STEPS + 2);
    table[0] = 1;
    for (let i = 1; i <= SINC_ZEROS * SINC_STEPS; i += 1) {
      const x = i / SINC_STEPS;
      const hann = 0.5 * (1 + Math.cos((Math.PI * x) / SINC_ZEROS));
      table[i] = (Math.sin(Math.PI * x) / (Math.PI * x)) * hann;
    }
    return table;
  })();

  // Windowed-sinc resampling. Removes sound above the new limit, which would otherwise fold
  // back into the cry band as tones the baby never made.
  function resampleMono(samples, sourceRate, targetRate) {
    if (sourceRate === targetRate) {
      return samples;
    }
    const ratio = sourceRate / targetRate;
    const cutoff = Math.min(1, 0.95 / ratio);
    const reach = SINC_ZEROS / cutoff;
    const outLength = Math.max(1, Math.floor(samples.length / ratio));
    const output = new Float32Array(outLength);

    for (let i = 0; i < outLength; i += 1) {
      const center = i * ratio;
      const first = Math.max(0, Math.ceil(center - reach));
      const last = Math.min(samples.length - 1, Math.floor(center + reach));
      let sum = 0;
      for (let k = first; k <= last; k += 1) {
        sum += samples[k] * SINC_TABLE[(Math.abs(k - center) * cutoff * SINC_STEPS + 0.5) | 0];
      }
      output[i] = sum * cutoff;
    }
    return output;
  }

  function normalizeSignal(samples) {
    let mean = 0;
    for (let i = 0; i < samples.length; i += 1) {
      mean += samples[i];
    }
    mean /= Math.max(1, samples.length);

    let peak = 0;
    const centered = new Float32Array(samples.length);
    for (let i = 0; i < samples.length; i += 1) {
      const val = samples[i] - mean;
      centered[i] = val;
      const absVal = Math.abs(val);
      if (absVal > peak) {
        peak = absVal;
      }
    }

    if (peak < 1e-4) {
      return { signal: centered, rawPeak: peak };
    }

    const scale = 0.9 / peak;
    for (let i = 0; i < centered.length; i += 1) {
      centered[i] *= scale;
    }
    return { signal: centered, rawPeak: peak };
  }

  function estimatePitchAutocorr(frame, sampleRate, minHz, maxHz) {
    const minLag = Math.max(2, Math.floor(sampleRate / maxHz));
    const maxLag = Math.min(frame.length - 2, Math.ceil(sampleRate / minHz));

    let energy0 = 0;
    for (let i = 0; i < frame.length; i += 1) {
      energy0 += frame[i] * frame[i];
    }
    if (energy0 < 1e-6) {
      return { f0: 0, periodicity: 0 };
    }

    // Each overlap is divided by its own energy, so long and short lags compete fairly.
    const corr = new Float32Array(maxLag + 2);
    for (let lag = minLag - 1; lag <= maxLag + 1; lag += 1) {
      let sum = 0;
      let energyA = 0;
      let energyB = 0;
      const limit = frame.length - lag;
      for (let i = 0; i < limit; i += 1) {
        sum += frame[i] * frame[i + lag];
        energyA += frame[i] * frame[i];
        energyB += frame[i + lag] * frame[i + lag];
      }
      corr[lag] = sum / Math.sqrt(energyA * energyB + 1e-12);
    }

    // Interpolate each peak: at high pitch the true period falls between whole samples.
    const peaks = [];
    let best = 0;
    for (let lag = minLag; lag <= maxLag; lag += 1) {
      const left = corr[lag - 1];
      const mid = corr[lag];
      const right = corr[lag + 1];
      if (mid <= 0 || mid < left || mid < right) {
        continue;
      }
      const curve = left - 2 * mid + right;
      const shift = curve < 0 ? (0.5 * (left - right)) / curve : 0;
      const height = Math.min(1, mid - 0.25 * (left - right) * shift);
      peaks.push({ lag: lag + shift, height });
      best = Math.max(best, height);
    }

    // Every multiple of the period also peaks; the shortest strong one is the real pitch.
    const peak = peaks.find((p) => p.height >= best * 0.88);
    if (!peak) {
      return { f0: 0, periodicity: 0 };
    }
    return { f0: sampleRate / peak.lag, periodicity: Math.max(0, peak.height) };
  }

  function meanAndStd(values) {
    if (!values.length) {
      return { mean: 0, std: 0 };
    }
    let sum = 0;
    for (let i = 0; i < values.length; i += 1) {
      sum += values[i];
    }
    const mean = sum / values.length;
    let sqDiff = 0;
    for (let i = 0; i < values.length; i += 1) {
      const diff = values[i] - mean;
      sqDiff += diff * diff;
    }
    return { mean, std: Math.sqrt(sqDiff / values.length) };
  }

  function median(values) {
    if (!values.length) {
      return 0;
    }
    const sorted = values.slice().sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    if (sorted.length % 2 === 0) {
      return (sorted[mid - 1] + sorted[mid]) / 2;
    }
    return sorted[mid];
  }

  // Analyzes a mono Float32Array at the specified sampleRate (exported directly for unit testing).
  function analyzePcmSignal(rawMonoSamples, sourceSampleRate, sensitivity) {
    const sens = typeof sensitivity === "number" ? Math.min(0.95, Math.max(0.05, sensitivity)) : 0.5;
    const maxSamples = Math.round(sourceSampleRate * MAX_ANALYZED_SECONDS);
    const trimmed = resampleMono(rawMonoSamples.subarray(0, maxSamples), sourceSampleRate, TARGET_SAMPLE_RATE);
    const durationSeconds = trimmed.length / TARGET_SAMPLE_RATE;

    if (durationSeconds < MIN_RECORDING_SECONDS) {
      return {
        isCryLikely: false,
        cryScore: 0,
        durationSeconds,
        voicedSeconds: 0,
        reason: "Recording is too short. Capture at least 1–3 seconds of crying.",
        detectorMode: "Local Acoustic DSP Gate (Offline)",
        diagnostics: { rawPeak: 0, cryBandRatio: 0, avgPeriodicity: 0, voicedRatio: 0 },
        features: new Array(FEATURE_NAMES.length).fill(0)
      };
    }

    const { signal, rawPeak } = normalizeSignal(trimmed);
    if (rawPeak < 0.008) {
      return {
        isCryLikely: false,
        cryScore: 0,
        durationSeconds,
        voicedSeconds: 0,
        reason: "Audio is nearly silent. Move the phone closer to the baby and try again.",
        detectorMode: "Local Acoustic DSP Gate (Offline)",
        diagnostics: { rawPeak, cryBandRatio: 0, avgPeriodicity: 0, voicedRatio: 0 },
        features: new Array(FEATURE_NAMES.length).fill(0)
      };
    }

    const numBins = FRAME_SIZE / 2 + 1;
    const binHz = TARGET_SAMPLE_RATE / FRAME_SIZE;
    const cryLowBin = Math.floor(300 / binHz);
    const cryHighBin = Math.min(numBins - 1, Math.ceil(3200 / binHz));

    const real = new Float32Array(FRAME_SIZE);
    const imag = new Float32Array(FRAME_SIZE);
    const powerSpec = new Float32Array(numBins);
    const magSpec = new Float32Array(numBins);
    const frameBuf = new Float32Array(FRAME_SIZE);
    const logMel = new Float32Array(NUM_MEL_BANDS);

    const frameRmsAll = [];
    const activeFrames = [];
    const f0Values = [];
    const periodValues = [];
    const cryBandRatios = [];
    const centroids = [];
    const bandwidths = [];
    const rolloffs = [];
    const flatnesses = [];
    const zcrs = [];
    const mfccFrames = [];

    for (let start = 0; start + FRAME_SIZE <= signal.length; start += HOP_SIZE) {
      let sumSq = 0;
      let zeroCross = 0;
      for (let i = 0; i < FRAME_SIZE; i += 1) {
        const sample = signal[start + i];
        frameBuf[i] = sample;
        sumSq += sample * sample;
        if (i > 0 && ((sample >= 0) !== (signal[start + i - 1] >= 0))) {
          zeroCross += 1;
        }
        real[i] = sample * HANN_WINDOW[i];
        imag[i] = 0;
      }

      const rms = Math.sqrt(sumSq / FRAME_SIZE);
      frameRmsAll.push(rms);

      // Ignore silent background frames when computing timbre and cry statistics.
      const isActive = rms >= 0.045;
      if (!isActive) {
        continue;
      }

      computeFft(real, imag);

      let totalPower = 0;
      let cryPower = 0;
      let totalMag = 0;
      let weightedFreqSum = 0;
      let logMagSum = 0;

      for (let k = 0; k < numBins; k += 1) {
        const p = real[k] * real[k] + imag[k] * imag[k];
        const m = Math.sqrt(p);
        powerSpec[k] = p;
        magSpec[k] = m;
        totalPower += p;
        totalMag += m;
        weightedFreqSum += k * binHz * m;
        logMagSum += Math.log(m + 1e-10);
        if (k >= cryLowBin && k <= cryHighBin) {
          cryPower += p;
        }
      }

      const centroid = totalMag > 1e-9 ? weightedFreqSum / totalMag : 0;
      let varSum = 0;
      let cumMag = 0;
      const rolloffTarget = totalMag * 0.85;
      let rolloff = 0;
      let rolloffFound = false;
      for (let k = 0; k < numBins; k += 1) {
        const diff = k * binHz - centroid;
        varSum += diff * diff * magSpec[k];
        cumMag += magSpec[k];
        if (!rolloffFound && cumMag >= rolloffTarget) {
          rolloff = k * binHz;
          rolloffFound = true;
        }
      }
      const bandwidth = totalMag > 1e-9 ? Math.sqrt(varSum / totalMag) : 0;
      const geomMean = Math.exp(logMagSum / numBins);
      const arithMean = Math.max(1e-10, totalMag / numBins);
      const flatness = Math.min(1, geomMean / arithMean);
      const cryBandRatio = totalPower > 1e-10 ? cryPower / totalPower : 0;

      const pitch = estimatePitchAutocorr(frameBuf, TARGET_SAMPLE_RATE, CRY_F0_MIN_HZ, CRY_F0_MAX_HZ);
      if (pitch.periodicity >= 0.35 && pitch.f0 >= CRY_F0_MIN_HZ && pitch.f0 <= CRY_F0_MAX_HZ) {
        f0Values.push(pitch.f0);
      }
      periodValues.push(pitch.periodicity);
      cryBandRatios.push(cryBandRatio);
      centroids.push(centroid);
      bandwidths.push(bandwidth);
      rolloffs.push(rolloff);
      flatnesses.push(flatness);
      zcrs.push(zeroCross / FRAME_SIZE);

      for (let b = 0; b < NUM_MEL_BANDS; b += 1) {
        const weights = MEL_BANK[b];
        let bandEnergy = 0;
        for (let k = 0; k < numBins; k += 1) {
          bandEnergy += weights[k] * powerSpec[k];
        }
        logMel[b] = Math.log(bandEnergy + 1e-8);
      }

      const mfcc = new Array(NUM_MFCC);
      for (let c = 0; c < NUM_MFCC; c += 1) {
        const dctRow = DCT_MATRIX[c];
        let val = 0;
        for (let b = 0; b < NUM_MEL_BANDS; b += 1) {
          val += dctRow[b] * logMel[b];
        }
        mfcc[c] = val;
      }
      mfccFrames.push(mfcc);
      activeFrames.push(1);
    }

    if (activeFrames.length === 0) {
      return {
        isCryLikely: false,
        cryScore: 0,
        gateThreshold: Number((0.62 - sens * 0.36).toFixed(3)),
        durationSeconds: Number(durationSeconds.toFixed(2)),
        voicedSeconds: 0,
        reason: "No sustained sound detected. Record 2–5 seconds closer to the baby.",
        detectorMode: "Local Acoustic DSP Gate (Offline)",
        diagnostics: { rawPeak: Number(rawPeak.toFixed(3)), cryBandRatio: 0, avgPeriodicity: 0, voicedRatio: 0, f0MedianHz: 0 },
        features: new Array(FEATURE_NAMES.length).fill(0)
      };
    }

    const totalFrames = Math.max(1, frameRmsAll.length);
    const activeRatio = activeFrames.length / totalFrames;
    const voicedSeconds = (f0Values.length * HOP_SIZE) / TARGET_SAMPLE_RATE;
    const voicedRatio = activeFrames.length > 0 ? f0Values.length / activeFrames.length : 0;
    const avgCryBandRatio = meanAndStd(cryBandRatios).mean;
    const avgPeriodicity = meanAndStd(periodValues).mean;
    const energyStats = meanAndStd(frameRmsAll);
    const energyModulation = energyStats.mean > 1e-6 ? energyStats.std / energyStats.mean : 0;

    // Combine newborn cry acoustic indicators into a transparent 0..1 score.
    const bandScore = Math.min(1, avgCryBandRatio / 0.72);
    const periodScore = Math.min(1, avgPeriodicity / 0.65);
    const voicedScore = Math.min(1, voicedRatio / 0.55);
    const activityScore = Math.min(1, activeRatio / 0.35);
    const cryScore = Number(
      (0.32 * bandScore + 0.30 * periodScore + 0.24 * voicedScore + 0.14 * activityScore).toFixed(3)
    );

    // Higher sensitivity lowers the gate threshold so softer newborn cries still pass.
    const gateThreshold = 0.62 - sens * 0.36;
    const minVoicedNeeded = sens >= 0.7 ? 0.12 : 0.22;
    const isCryLikely = cryScore >= gateThreshold && voicedSeconds >= minVoicedNeeded;

    let reason = "Newborn cry-range harmonics and pitch detected.";
    if (!isCryLikely) {
      if (voicedSeconds < minVoicedNeeded) {
        reason = "Very little pitched infant cry sound detected (likely room noise, silence, or adult speech).";
      } else if (avgCryBandRatio < 0.35) {
        reason = "Energy falls mostly outside the newborn cry band (300–3200 Hz).";
      } else {
        reason = "Cry confidence is below your sensitivity gate. Lower the gate or record closer.";
      }
    }

    const features = [];
    for (let c = 0; c < NUM_MFCC; c += 1) {
      const col = mfccFrames.map((frame) => frame[c]);
      const stats = meanAndStd(col);
      features.push(Number(stats.mean.toFixed(5)));
    }
    for (let c = 0; c < NUM_MFCC; c += 1) {
      const col = mfccFrames.map((frame) => frame[c]);
      const stats = meanAndStd(col);
      features.push(Number(stats.std.toFixed(5)));
    }

    const f0Stats = meanAndStd(f0Values);
    features.push(
      Number(median(f0Values).toFixed(3)),
      Number(f0Stats.std.toFixed(3)),
      Number(voicedRatio.toFixed(4)),
      Number(meanAndStd(centroids).mean.toFixed(3)),
      Number(meanAndStd(bandwidths).mean.toFixed(3)),
      Number(meanAndStd(rolloffs).mean.toFixed(3)),
      Number(meanAndStd(flatnesses).mean.toFixed(4)),
      Number(meanAndStd(zcrs).mean.toFixed(4)),
      Number(energyModulation.toFixed(4))
    );

    return {
      isCryLikely,
      cryScore,
      gateThreshold: Number(gateThreshold.toFixed(3)),
      durationSeconds: Number(durationSeconds.toFixed(2)),
      voicedSeconds: Number(voicedSeconds.toFixed(2)),
      reason,
      detectorMode: "Local Acoustic DSP Gate (Offline)",
      diagnostics: {
        rawPeak: Number(rawPeak.toFixed(3)),
        cryBandRatio: Number(avgCryBandRatio.toFixed(3)),
        avgPeriodicity: Number(avgPeriodicity.toFixed(3)),
        voicedRatio: Number(voicedRatio.toFixed(3)),
        f0MedianHz: Number(median(f0Values).toFixed(1))
      },
      features
    };
  }

  // Loudness every 50 ms, used to tell silent lip movement from crying.
  function computeEnvelope(samples, sampleRate) {
    const stepSeconds = 0.05;
    const step = Math.max(1, Math.round(sampleRate * stepSeconds));
    const values = [];
    for (let start = 0; start < samples.length; start += step) {
      const end = Math.min(samples.length, start + step);
      let sumSq = 0;
      for (let i = start; i < end; i += 1) {
        sumSq += samples[i] * samples[i];
      }
      values.push(Math.sqrt(sumSq / (end - start)));
    }
    return { stepSeconds, values };
  }

  const PICTURE_MAX_HZ = 4000;
  const PICTURE_MAX_COLUMNS = 600;

  // Loudness of each note over time (0-255) plus the pitch line, for showing the sound on screen.
  function computeSoundPicture(mono16k) {
    const seconds = mono16k.length / TARGET_SAMPLE_RATE;
    const { signal, rawPeak } = normalizeSignal(mono16k);
    if (seconds < MIN_RECORDING_SECONDS || rawPeak < 0.008) {
      return null;
    }
    const columns = Math.min(PICTURE_MAX_COLUMNS, Math.floor(mono16k.length / HOP_SIZE));
    const rows = Math.round((PICTURE_MAX_HZ * FRAME_SIZE) / TARGET_SAMPLE_RATE);
    const levels = new Uint8Array(columns * rows);
    const pitch = new Array(columns).fill(0);
    const real = new Float32Array(FRAME_SIZE);
    const imag = new Float32Array(FRAME_SIZE);
    const frame = new Float32Array(FRAME_SIZE);
    for (let c = 0; c < columns; c += 1) {
      const start = Math.min(signal.length - FRAME_SIZE, Math.round((c * signal.length) / columns));
      let sumSq = 0;
      for (let i = 0; i < FRAME_SIZE; i += 1) {
        frame[i] = signal[start + i];
        sumSq += frame[i] * frame[i];
        real[i] = frame[i] * HANN_WINDOW[i];
        imag[i] = 0;
      }
      if (Math.sqrt(sumSq / FRAME_SIZE) >= 0.045) {
        const found = estimatePitchAutocorr(frame, TARGET_SAMPLE_RATE, CRY_F0_MIN_HZ, CRY_F0_MAX_HZ);
        pitch[c] = found.periodicity >= 0.6 ? found.f0 : 0;
      }
      computeFft(real, imag);
      for (let r = 0; r < rows; r += 1) {
        const decibels = 10 * Math.log10(real[r] * real[r] + imag[r] * imag[r] + 1e-6);
        levels[c * rows + r] = Math.max(0, Math.min(255, (decibels + 15) * 5));
      }
    }
    return { seconds, stepSeconds: seconds / columns, columns, rows, maxHz: PICTURE_MAX_HZ, levels, pitch };
  }

  async function analyzeAudioBlob(blob, sensitivity) {
    const AudioCtx = globalScope.AudioContext || globalScope.webkitAudioContext;
    if (!AudioCtx) {
      throw new Error("Web Audio API is not supported in this browser.");
    }

    const arrayBuffer = await blob.arrayBuffer();
    const audioCtx = new AudioCtx();
    try {
      const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer.slice(0));
      const length = audioBuffer.length;
      const numChannels = audioBuffer.numberOfChannels;
      const mono = new Float32Array(length);

      for (let ch = 0; ch < numChannels; ch += 1) {
        const channelData = audioBuffer.getChannelData(ch);
        for (let i = 0; i < length; i += 1) {
          mono[i] += channelData[i] / numChannels;
        }
      }

      const firstPart = mono.subarray(0, Math.round(audioBuffer.sampleRate * MAX_ANALYZED_SECONDS));
      const mono16k = resampleMono(firstPart, audioBuffer.sampleRate, TARGET_SAMPLE_RATE);
      const analysis = analyzePcmSignal(mono16k, TARGET_SAMPLE_RATE, sensitivity);
      analysis.envelope = computeEnvelope(mono, audioBuffer.sampleRate);
      analysis.picture = computeSoundPicture(mono16k);
      analysis.mono16k = mono16k;
      return analysis;
    } finally {
      if (typeof audioCtx.close === "function") {
        audioCtx.close().catch(() => {});
      }
    }
  }

  globalScope.CryPatternAudio = {
    FEATURE_NAMES,
    FEATURE_VERSION,
    TARGET_SAMPLE_RATE,
    analyzePcmSignal,
    resampleMono,
    computeEnvelope,
    computeSoundPicture,
    analyzeAudioBlob
  };
})(typeof window !== "undefined" ? window : globalThis);
