/**
 * YIN pitch detection algorithm.
 * Drop-in replacement for pitchfinder's YIN export.
 *
 * Reference: https://audioshake.ai/blog/the-yin-algorithm
 */

export function YIN({ sampleRate, threshold = 0.1, probabilityThreshold = 0.95 }) {
  return function detect(buffer) {
    const halfLen = Math.floor(buffer.length / 2);
    const diff = new Float32Array(halfLen);
    const cumMean = new Float32Array(halfLen);

    // Step 1: Difference function
    for (let tau = 0; tau < halfLen; tau++) {
      let sum = 0;
      for (let j = 0; j < halfLen; j++) {
        const delta = buffer[j] - buffer[j + tau];
        sum += delta * delta;
      }
      diff[tau] = sum;
    }

    // Step 2: Cumulative mean normalized difference
    cumMean[0] = 1;
    let runningSum = 0;
    for (let tau = 1; tau < halfLen; tau++) {
      runningSum += diff[tau];
      cumMean[tau] = (diff[tau] * tau) / runningSum;
    }

    // Step 3: Absolute threshold - find first dip below threshold
    let tauEstimate = -1;
    for (let tau = 1; tau < halfLen; tau++) {
      if (cumMean[tau] < threshold) {
        while (tau + 1 < halfLen && cumMean[tau + 1] < cumMean[tau]) {
          tau++;
        }
        tauEstimate = tau;
        break;
      }
    }

    if (tauEstimate === -1) return null;

    // Step 4: Parabolic interpolation
    const s0 = cumMean[tauEstimate - 1] ?? cumMean[tauEstimate];
    const s1 = cumMean[tauEstimate];
    const s2 = cumMean[tauEstimate + 1] ?? cumMean[tauEstimate];
    const shift = (s0 - s2) / (2 * (s0 - 2 * s1 + s2));
    const refinedTau = tauEstimate + (isNaN(shift) ? 0 : shift);

    const freq = sampleRate / refinedTau;

    // Probability estimate (how confident we are)
    const probability = 1 - s1;

    if (probability < probabilityThreshold) return null;

    return freq;
  };
}
