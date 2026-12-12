
import "./style.css";
import { KokoroTTS } from "kokoro-js";
import * as lamejs from "@breezystack/lamejs";

const $ = (id) => document.getElementById(id);

const ui = {
  text: $("scriptText"),
  charCount: $("charCount"),
  clear: $("clearText"),
  maleTab: $("maleTab"),
  femaleTab: $("femaleTab"),
  voiceGrid: $("voiceGrid"),
  voiceCount: $("voiceCount"),
  voiceDescription: $("voiceDescription"),
  minutes: $("minutes"),
  seconds: $("seconds"),
  durationLabel: $("durationLabel"),
  speed: $("speed"),
  speedValue: $("speedValue"),
  generate: $("generateBtn"),
  generateText: $("generateText"),
  progressWrap: $("progressWrap"),
  status: $("statusText"),
  percent: $("progressPercent"),
  progressBar: $("progressBar"),
  error: $("errorMessage"),
  result: $("resultCard"),
  player: $("audioPlayer"),
  download: $("downloadBtn"),
  newAudio: $("newAudioBtn"),
  audioName: $("audioName"),
  audioDetails: $("audioDetails"),
  durationResult: $("durationResult")
};

let engine = null;
let selectedVoice = "am_michael";
let selectedVideoVoice = "am_michael";
let activeGender = "male";
let audioUrl = null;
let previewUrl = null;
let previewAudio = null;
let previewingVoice = null;

const maleVoices = [
  ["am_adam", "Adam", "American male"],
  ["am_michael", "Michael", "American male"],
  ["am_echo", "Echo", "American male"],
  ["am_eric", "Eric", "American male"],
  ["am_liam", "Liam", "American male"],
  ["am_onyx", "Onyx", "American male"],
  ["am_fenrir", "Fenrir", "American male"],
  ["am_puck", "Puck", "American male"],
  ["bm_george", "George", "British male"],
  ["bm_lewis", "Lewis", "British male"],
  ["bm_daniel", "Daniel", "British male"]
];

const femaleVoices = [
  ["af_heart", "Heart", "American female"],
  ["af_alloy", "Alloy", "American female"],
  ["af_aoede", "Aoede", "American female"],
  ["af_bella", "Bella", "American female"],
  ["af_jessica", "Jessica", "American female"],
  ["af_kore", "Kore", "American female"],
  ["af_nicole", "Nicole", "American female"],
  ["af_sarah", "Sarah", "American female"],
  ["af_sky", "Sky", "American female"],
  ["af_nova", "Nova", "American female"],
  ["bf_emma", "Emma", "British female"],
  ["bf_isabella", "Isabella", "British female"],
  ["bf_alice", "Alice", "British female"],
  ["bf_lily", "Lily", "British female"]
];

function showError(message) {
  if (!ui.error) return;
  ui.error.textContent = message;
  ui.error.classList.remove("hidden");
}

function clearError() {
  if (!ui.error) return;
  ui.error.textContent = "";
  ui.error.classList.add("hidden");
}

async function loadEngine() {
  if (engine) return engine;

  if (ui.status) ui.status.textContent = "Loading AI voice model...";
  if (ui.percent) ui.percent.textContent = "10%";
  if (ui.progressBar) ui.progressBar.style.width = "10%";

  engine = await KokoroTTS.from_pretrained(
    "onnx-community/Kokoro-82M-v1.0-ONNX",
    {
      dtype: "q8",
      device: "wasm"
    }
  );

  return engine;
}

function createMp3(audio) {
  const samples = audio.audio;
  const sampleRate = audio.sampling_rate;

  const encoder = new lamejs.Mp3Encoder(1, sampleRate, 128);
  const mp3Chunks = [];
  const blockSize = 1152;

  for (let i = 0; i < samples.length; i += blockSize) {
    const block = samples.subarray(i, i + blockSize);
    const pcm = new Int16Array(block.length);

    for (let j = 0; j < block.length; j++) {
      const sample = Math.max(-1, Math.min(1, block[j]));
      pcm[j] = sample < 0
        ? sample * 32768
        : sample * 32767;
    }

    const encoded = encoder.encodeBuffer(pcm);

    if (encoded.length > 0) {
      mp3Chunks.push(new Uint8Array(encoded));
    }
  }

  const finalChunk = encoder.flush();

  if (finalChunk.length > 0) {
    mp3Chunks.push(new Uint8Array(finalChunk));
  }

  return new Blob(mp3Chunks, { type: "audio/mpeg" });
}

// Pitch-preserving time stretching using WSOLA.
function stretchAudioToDuration(audio, targetDuration) {
  const input = audio.audio;
  const sampleRate = audio.sampling_rate;

  if (!input?.length || !sampleRate || targetDuration <= 0) {
    return audio;
  }

  const targetLength = Math.round(targetDuration * sampleRate);

  if (Math.abs(targetLength - input.length) < sampleRate * 0.05) {
    return audio;
  }

  const windowSize = Math.max(256, Math.round(sampleRate * 0.04));
  const synthesisHop = Math.max(64, Math.round(sampleRate * 0.01));
  const overlap = windowSize - synthesisHop;
  const searchRange = Math.round(sampleRate * 0.01);
  const rate = input.length / targetLength;

  const output = new Float32Array(targetLength + windowSize);

  const firstLength = Math.min(windowSize, input.length);
  output.set(input.subarray(0, firstLength), 0);

  let previousInputPosition = 0;

  for (
    let outputPosition = synthesisHop;
    outputPosition < targetLength;
    outputPosition += synthesisHop
  ) {
    const expectedInputPosition = Math.round(
      previousInputPosition + synthesisHop * rate
    );

    const minimumPosition = Math.max(
      0,
      expectedInputPosition - searchRange
    );

    const maximumPosition = Math.min(
      input.length - windowSize,
      expectedInputPosition + searchRange
    );

    let bestPosition = Math.max(
      0,
      Math.min(expectedInputPosition, input.length - windowSize)
    );

    let bestScore = -Infinity;

    for (
      let candidate = minimumPosition;
      candidate <= maximumPosition;
      candidate += 32
    ) {
      let correlation = 0;
      let inputEnergy = 0;
      let outputEnergy = 0;

      for (let j = 0; j < overlap; j += 8) {
        const a = output[outputPosition + j];
        const b = input[candidate + j];

        correlation += a * b;
        inputEnergy += b * b;
        outputEnergy += a * a;
      }

      const score = correlation /
        Math.sqrt((inputEnergy + 1e-9) * (outputEnergy + 1e-9));

      if (score > bestScore) {
        bestScore = score;
        bestPosition = candidate;
      }
    }

    const copyLength = Math.min(
      windowSize,
      targetLength - outputPosition
    );

    for (let j = 0; j < copyLength; j++) {
      const sourceIndex = bestPosition + j;

      if (sourceIndex >= input.length) break;

      if (j < overlap) {
        const blend = j / overlap;

        output[outputPosition + j] =
          output[outputPosition + j] * (1 - blend) +
          input[sourceIndex] * blend;
      } else {
        output[outputPosition + j] = input[sourceIndex];
      }
    }

    previousInputPosition = bestPosition;
  }

  return {
    audio: output.subarray(0, targetLength),
    sampling_rate: sampleRate
  };
}

function renderVoices() {
  const voices = activeGender === "male"
    ? maleVoices
    : femaleVoices;

  if (!ui.voiceGrid) return;

  ui.voiceGrid.innerHTML = "";

  if (ui.voiceCount) {
    ui.voiceCount.textContent = `${voices.length} voices`;
  }

  voices.forEach(([id, name, description]) => {
    const card = document.createElement("div");

    card.className =
      `voice-card ${selectedVoice === id ? "selected" : ""}`;

    card.style.cursor = "pointer";

    const avatar = document.createElement("span");
    avatar.className = "voice-avatar";
    avatar.textContent = name.charAt(0);

    const copy = document.createElement("span");
    copy.className = "voice-copy";

    const strong = document.createElement("strong");
    strong.textContent = name;

    const small = document.createElement("small");
    small.textContent = description;

    const check = document.createElement("span");
    check.className = "voice-check";
    check.textContent = selectedVoice === id ? "✓" : "";

    const previewButton = document.createElement("button");
    previewButton.type = "button";
    previewButton.textContent = "Preview";
    previewButton.className = "preview-button";

    previewButton.style.cssText = `
      padding: 7px 12px;
      border: 1px solid #dce2eb;
      border-radius: 8px;
      background: #ffffff;
      color: #202938;
      cursor: pointer;
      font-size: 12px;
      font-weight: 600;
      flex-shrink: 0;
    `;

    const previewContainer = document.createElement("div");
    previewContainer.style.cssText =
      "grid-column: 1 / -1; width: 100%;";

    copy.append(strong, small);
    card.append(avatar, copy, check, previewButton, previewContainer);

    card.addEventListener("click", () => {
      selectedVoice = id;

      if (ui.voiceDescription) {
        ui.voiceDescription.textContent =
          `${name} – ${description} selected.`;
      }

      renderVoices();
    });

    previewButton.addEventListener("click", async (event) => {
      event.stopPropagation();

      if (previewingVoice) {
        showError("Another voice preview is already generating.");
        return;
      }

      clearError();

      previewingVoice = id;
      previewButton.disabled = true;
      previewButton.textContent = "Loading...";

      try {
        const tts = await loadEngine();

        const sampleText =
          "Hello! Welcome to Voice Studio. This is a sample of my voice.";

        const previewResult = await tts.generate(sampleText, {
          voice: id,
          speed: 1
        });

        const blob = createMp3(previewResult);

        if (previewUrl) URL.revokeObjectURL(previewUrl);

        previewUrl = URL.createObjectURL(blob);

        if (previewAudio) previewAudio.pause();

        previewContainer.innerHTML = "";

        const audioPlayer = document.createElement("audio");
        audioPlayer.controls = true;
        audioPlayer.preload = "none";
        audioPlayer.src = previewUrl;
        audioPlayer.style.width = "100%";
        audioPlayer.style.marginTop = "10px";

        previewAudio = audioPlayer;
        previewContainer.appendChild(audioPlayer);

        previewButton.textContent = "Preview ready";

        if (ui.voiceDescription) {
          ui.voiceDescription.textContent =
            `${name} preview is ready. Tap play to listen.`;
        }

      } catch (error) {
        console.error("Voice preview error:", error);

        showError(
          `Preview failed: ${error.message || "Please try again."}`
        );

        previewButton.textContent = "Try again";

      } finally {
        previewingVoice = null;
        previewButton.disabled = false;
      }
    });

    ui.voiceGrid.appendChild(card);
  });
}

if (ui.maleTab) {
  ui.maleTab.addEventListener("click", () => {
    activeGender = "male";
    ui.maleTab.classList.add("active");
    ui.femaleTab?.classList.remove("active");

    if (!maleVoices.some(([id]) => id === selectedVoice)) {
      selectedVoice = maleVoices[0][0];
    }

    renderVoices();
  });
}

if (ui.femaleTab) {
  ui.femaleTab.addEventListener("click", () => {
    activeGender = "female";
    ui.femaleTab.classList.add("active");
    ui.maleTab?.classList.remove("active");

    if (!femaleVoices.some(([id]) => id === selectedVoice)) {
      selectedVoice = femaleVoices[0][0];
    }

    renderVoices();
  });
}

if (ui.text) {
  ui.text.addEventListener("input", () => {
    if (ui.charCount) {
      ui.charCount.textContent =
        `${ui.text.value.length} characters`;
    }
  });
}

if (ui.clear) {
  ui.clear.addEventListener("click", () => {
    ui.text.value = "";
    if (ui.charCount) ui.charCount.textContent = "0 characters";
  });
}

function updateDuration() {
  const minutes = Math.max(0, Number(ui.minutes?.value) || 0);
  const seconds = Math.max(
    0,
    Math.min(59, Number(ui.seconds?.value) || 0)
  );

  const total = minutes * 60 + seconds;
  const mm = Math.floor(total / 60);
  const ss = total % 60;

  if (ui.durationLabel) {
    ui.durationLabel.textContent =
      `${String(mm).padStart(2, "0")}:${String(ss).padStart(2, "0")}`;
  }
}

ui.minutes?.addEventListener("input", updateDuration);
ui.seconds?.addEventListener("input", updateDuration);

ui.speed?.addEventListener("input", () => {
  if (ui.speedValue) {
    ui.speedValue.textContent =
      `${Number(ui.speed.value).toFixed(1)}×`;
  }
});

// Keep selected speech speed. Duration adjustment happens afterwards.
function calculateSpeed() {
  return Number(ui.speed?.value) || 1;
}

function setProgress(message, percent) {
  if (ui.status) ui.status.textContent = message;
  if (ui.percent) ui.percent.textContent = `${percent}%`;
  if (ui.progressBar) ui.progressBar.style.width = `${percent}%`;
}

// Main Text to Speech generation.
ui.generate?.addEventListener("click", async () => {
  clearError();

  const text = ui.text?.value.trim();

  if (!text) {
    showError("Please enter your text first.");
    ui.text?.focus();
    return;
  }

  ui.generate.disabled = true;
  if (ui.generateText) ui.generateText.textContent = "Generating...";
  ui.progressWrap?.classList.remove("hidden");
  ui.result?.classList.add("hidden");

  try {
    setProgress("Preparing AI engine...", 5);

    const tts = await loadEngine();

    setProgress("Generating your voice...", 40);

    const speed = calculateSpeed();

    const generatedAudio = await tts.generate(text, {
      voice: selectedVoice,
      speed
    });

    const targetDuration =
      (Number(ui.minutes?.value) || 0) * 60 +
      (Number(ui.seconds?.value) || 0);

    setProgress("Adjusting audio duration...", 70);

    const audio = targetDuration > 0
      ? stretchAudioToDuration(generatedAudio, targetDuration)
      : generatedAudio;

    setProgress("Converting audio to MP3...", 85);

    const blob = createMp3(audio);

    if (audioUrl) URL.revokeObjectURL(audioUrl);

    audioUrl = URL.createObjectURL(blob);

    if (ui.player) ui.player.src = audioUrl;

    const duration = audio.audio.length / audio.sampling_rate;
    const mins = Math.floor(duration / 60);
    const secs = Math.floor(duration % 60);

    const durationText =
      `${mins}:${String(secs).padStart(2, "0")}`;

    if (ui.audioName) ui.audioName.textContent = "Voice Studio Audio";

    if (ui.audioDetails) {
      ui.audioDetails.textContent =
        `${durationText} • MP3 audio • ${selectedVoice}`;
    }

    if (ui.durationResult) {
      ui.durationResult.textContent =
        `Actual generated audio duration: ${durationText}`;
    }

    ui.result?.classList.remove("hidden");
    setProgress("MP3 generated successfully!", 100);

    ui.result?.scrollIntoView({
      behavior: "smooth",
      block: "start"
    });

  } catch (error) {
    console.error("VOICE STUDIO ERROR:", error);

    showError(
      `Audio generation failed: ${error.message || "Unknown error"}. Please check your internet connection and try again.`
    );

    setProgress("Generation failed.", 0);

  } finally {
    ui.generate.disabled = false;
    if (ui.generateText) ui.generateText.textContent = "Generate voice";
  }
});

// Download main Text to Speech audio.
ui.download?.addEventListener("click", () => {
  if (!audioUrl) {
    showError("Generate audio before downloading.");
    return;
  }

  const link = document.createElement("a");
  link.href = audioUrl;
  link.download = "VOICE-STUDIO-AUDIO.mp3";

  document.body.appendChild(link);
  link.click();
  link.remove();
});

ui.newAudio?.addEventListener("click", () => {
  ui.result?.classList.add("hidden");
  ui.player?.pause();
  ui.text?.focus();

  window.scrollTo({
    top: 0,
    behavior: "smooth"
  });
});

renderVoices();
updateDuration();


// ==========================================
// VIDEO TO VOICE - SEPARATE PAGE
// ==========================================

const textPageBtn = $("textPageBtn");
const videoPageBtn = $("videoPageBtn");

const textToSpeechPage = $("textToSpeechPage");
const videoToVoicePage = $("videoToVoicePage");

const videoFile = $("videoFile");
const videoPreviewArea = $("videoPreviewArea");
const sourceVideo = $("sourceVideo");
const videoFileName = $("videoFileName");
const detectCaptionsBtn = $("detectCaptionsBtn");
const captionStatus = $("captionStatus");

const videoGenerateBtn = $("videoGenerateBtn");
const videoVoiceStatus = $("videoVoiceStatus");

let uploadedVideoUrl = null;
let detectedCaptions = [];
let generatedCaptionVoices = [];
let syncAudioUrl = null;

if (
  textPageBtn &&
  videoPageBtn &&
  textToSpeechPage &&
  videoToVoicePage
) {
  textPageBtn.addEventListener("click", () => {
    textToSpeechPage.hidden = false;
    videoToVoicePage.hidden = true;

    textPageBtn.classList.add("active");
    videoPageBtn.classList.remove("active");
  });

  videoPageBtn.addEventListener("click", () => {
    textToSpeechPage.hidden = true;
    videoToVoicePage.hidden = false;

    videoPageBtn.classList.add("active");
    textPageBtn.classList.remove("active");
  });
}

function createVideoVoiceSelector() {
  if ($("videoVoiceSelector")) return;

  const wrapper = document.createElement("div");
  wrapper.id = "videoVoiceSelector";

  wrapper.style.cssText = `
    margin: 16px 0;
    padding: 16px;
    background: #ffffff;
    border: 1px solid #dce2eb;
    border-radius: 12px;
  `;

  const label = document.createElement("label");
  label.textContent = "Choose English Male AI Voice";

  label.style.cssText = `
    display: block;
    margin-bottom: 9px;
    font-weight: 700;
    color: #172554;
  `;

  const select = document.createElement("select");
  select.id = "videoVoiceSelect";

  select.style.cssText = `
    width: 100%;
    padding: 12px;
    border: 1px solid #cbd5e1;
    border-radius: 8px;
    background: white;
    color: #172554;
    font-size: 14px;
  `;

  maleVoices.forEach(([id, name, description]) => {
    const option = document.createElement("option");
    option.value = id;
    option.textContent = `${name} - ${description}`;
    select.appendChild(option);
  });

  select.value = selectedVideoVoice;

  select.addEventListener("change", () => {
    selectedVideoVoice = select.value;

    const selected = maleVoices.find(
      ([id]) => id === selectedVideoVoice
    );

    if (selected && videoVoiceStatus) {
      videoVoiceStatus.textContent =
        `${selected[1]} voice selected.`;
    }
  });

  label.appendChild(select);
  wrapper.appendChild(label);

  if (videoGenerateBtn) {
    videoGenerateBtn.insertAdjacentElement("beforebegin", wrapper);
  } else if (videoVoiceStatus) {
    videoVoiceStatus.insertAdjacentElement("beforebegin", wrapper);
  } else if (videoToVoicePage) {
    videoToVoicePage.appendChild(wrapper);
  }
}

createVideoVoiceSelector();

function createSyncAudioResult() {
  let container = $("syncAudioResult");

  if (container) return container;

  container = document.createElement("section");
  container.id = "syncAudioResult";

  container.style.cssText = `
    margin-top: 22px;
    padding: 20px;
    background: #ffffff;
    border: 1px solid #dce2eb;
    border-radius: 14px;
  `;

  const heading = document.createElement("h3");
  heading.textContent = "Synchronized MP3";
  heading.style.marginTop = "0";

  const description = document.createElement("p");
  description.textContent =
    "Your narration is arranged according to the detected video caption timings.";

  description.style.cssText =
    "color:#64748b; font-size:14px; line-height:1.6;";

  const player = document.createElement("audio");
  player.id = "syncAudioPlayer";
  player.controls = true;
  player.preload = "none";
  player.style.cssText = "width:100%; margin:12px 0;";

  const download = document.createElement("button");
  download.type = "button";
  download.id = "syncAudioDownload";
  download.textContent = "Download synchronized MP3";

  download.style.cssText = `
    width:100%;
    padding:13px 18px;
    border:0;
    border-radius:9px;
    background:#2563eb;
    color:white;
    font-size:14px;
    font-weight:700;
    cursor:pointer;
  `;

  download.addEventListener("click", () => {
    if (!syncAudioUrl) return;

    const link = document.createElement("a");
    link.href = syncAudioUrl;
    link.download = "VOICE-STUDIO-SYNCHRONIZED.mp3";

    document.body.appendChild(link);
    link.click();
    link.remove();
  });

  container.append(heading, description, player, download);

  const anchor = videoVoiceStatus || videoGenerateBtn;

  if (anchor) {
    anchor.insertAdjacentElement("afterend", container);
  } else if (videoToVoicePage) {
    videoToVoicePage.appendChild(container);
  }

  return container;
}

function clearSyncAudioResult() {
  const container = $("syncAudioResult");

  if (container) container.remove();

  if (syncAudioUrl) {
    URL.revokeObjectURL(syncAudioUrl);
    syncAudioUrl = null;
  }
}

if (videoFile && sourceVideo) {
  videoFile.addEventListener("change", () => {
    const file = videoFile.files[0];

    if (!file) return;

    if (!file.type.startsWith("video/")) {
      alert("Please select a valid video file.");
      videoFile.value = "";
      return;
    }

    if (uploadedVideoUrl) {
      URL.revokeObjectURL(uploadedVideoUrl);
    }

    clearSyncAudioResult();

    detectedCaptions = [];
    generatedCaptionVoices = [];

    if (videoGenerateBtn) {
      videoGenerateBtn.disabled = true;
      videoGenerateBtn.textContent = "Generate synchronized MP3";
    }

    const captionList = $("detectedCaptionsList");
    if (captionList) captionList.remove();

    uploadedVideoUrl = URL.createObjectURL(file);
    sourceVideo.src = uploadedVideoUrl;

    if (videoPreviewArea) videoPreviewArea.hidden = false;
    if (videoFileName) videoFileName.textContent = file.name;

    if (captionStatus) {
      captionStatus.textContent =
        "Video uploaded. Ready to detect English captions.";
    }

    if (detectCaptionsBtn) {
      detectCaptionsBtn.disabled = false;
    }

    if (videoVoiceStatus) {
      videoVoiceStatus.textContent = "";
    }

    sourceVideo.load();
  });
}


// ==========================================
// ENGLISH CAPTION DETECTION - OCR
// ==========================================

function waitForVideoSeek(video, time) {
  return new Promise((resolve, reject) => {
    const onSeeked = () => {
      cleanup();
      resolve();
    };

    const onError = () => {
      cleanup();
      reject(new Error("Unable to read this video frame."));
    };

    const cleanup = () => {
      video.removeEventListener("seeked", onSeeked);
      video.removeEventListener("error", onError);
    };

    video.addEventListener("seeked", onSeeked, { once: true });
    video.addEventListener("error", onError, { once: true });

    video.currentTime = time;

    if (
      Math.abs(video.currentTime - time) < 0.01 &&
      video.readyState >= 2
    ) {
      cleanup();
      resolve();
    }
  });
}

function normalizeCaption(text) {
  return text
    .replace(/\s+/g, " ")
    .replace(/[^\w\s.,!?'-]/g, "")
    .trim()
    .toLowerCase();
}

function extractCaptionFrame(video) {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");

  const width = video.videoWidth;
  const height = video.videoHeight;

  const cropY = Math.floor(height * 0.60);
  const cropHeight = height - cropY;

  canvas.width = width;
  canvas.height = cropHeight;

  ctx.drawImage(
    video,
    0,
    cropY,
    width,
    cropHeight,
    0,
    0,
    width,
    cropHeight
  );

  return canvas;
}

if (detectCaptionsBtn) {
  detectCaptionsBtn.addEventListener("click", async () => {
    if (!sourceVideo || !sourceVideo.src) {
      captionStatus.textContent = "Please upload a video first.";
      return;
    }

    if (!window.Tesseract) {
      captionStatus.textContent =
        "OCR engine not loaded. Refresh the page and try again.";
      return;
    }

    if (
      !Number.isFinite(sourceVideo.duration) ||
      sourceVideo.duration <= 0
    ) {
      captionStatus.textContent = "Video is not ready yet.";
      return;
    }

    detectCaptionsBtn.disabled = true;
    detectCaptionsBtn.textContent = "Scanning captions...";

    if (videoGenerateBtn) videoGenerateBtn.disabled = true;

    clearSyncAudioResult();
    detectedCaptions = [];
    generatedCaptionVoices = [];

    let worker = null;

    try {
      sourceVideo.pause();

      captionStatus.textContent = "Loading English OCR engine...";

      worker = await window.Tesseract.createWorker("eng");

      const duration = sourceVideo.duration;
      const interval = 0.7;
      const samples = [];

      const totalFrames = Math.ceil(duration / interval);

      for (let i = 0; i < totalFrames; i++) {
        const time = Math.min(i * interval, duration - 0.05);

        if (time < 0) break;

        await waitForVideoSeek(sourceVideo, time);

        const canvas = extractCaptionFrame(sourceVideo);
        const result = await worker.recognize(canvas);

        const rawText = result.data.text || "";
        const confidence = result.data.confidence || 0;

        const captionText = rawText
          .replace(/\n+/g, " ")
          .replace(/\s+/g, " ")
          .trim();

        const key = normalizeCaption(captionText);

        if (
          captionText.length >= 3 &&
          confidence >= 35 &&
          /[a-zA-Z]/.test(captionText)
        ) {
          samples.push({
            time,
            text: captionText,
            key
          });
        }

        const progress = Math.min(
          99,
          Math.round(((i + 1) / totalFrames) * 100)
        );

        captionStatus.textContent =
          `Scanning video captions... ${progress}%`;
      }

      const grouped = [];

      for (const sample of samples) {
        const previous = grouped[grouped.length - 1];

        if (
          previous &&
          previous.key === sample.key &&
          sample.time - previous.end <= interval * 2
        ) {
          previous.end = sample.time + interval;
        } else {
          grouped.push({
            text: sample.text,
            key: sample.key,
            start: sample.time,
            end: sample.time + interval
          });
        }
      }

      detectedCaptions = grouped.map((caption, index) => ({
        number: index + 1,
        text: caption.text,
        start: Math.max(0, caption.start),
        end: Math.min(duration, caption.end)
      }));

      displayDetectedCaptions();

      if (videoGenerateBtn) {
        videoGenerateBtn.disabled = detectedCaptions.length === 0;
      }

      captionStatus.textContent =
        detectedCaptions.length > 0
          ? `Detection complete! ${detectedCaptions.length} caption segments found.`
          : "No readable English captions found. Try a clearer video.";

    } catch (error) {
      console.error("Caption detection error:", error);

      captionStatus.textContent =
        `Caption detection failed: ${error.message}`;

    } finally {
      if (worker) await worker.terminate();

      detectCaptionsBtn.disabled = false;
      detectCaptionsBtn.textContent = "Detect captions";
    }
  });
}

function displayDetectedCaptions() {
  let container = $("detectedCaptionsList");

  if (!container) {
    container = document.createElement("div");
    container.id = "detectedCaptionsList";
    captionStatus.insertAdjacentElement("afterend", container);
  }

  container.innerHTML = "";

  if (detectedCaptions.length === 0) return;

  const heading = document.createElement("h3");
  heading.textContent = "Detected English Captions";
  container.appendChild(heading);

  detectedCaptions.forEach((caption) => {
    const item = document.createElement("div");

    item.style.cssText = `
      padding:12px;
      margin:10px 0;
      background:#ffffff;
      border:1px solid #dce2eb;
      border-radius:10px;
    `;

    const text = document.createElement("p");
    text.textContent = caption.text;

    const time = document.createElement("small");
    time.textContent =
      `${caption.start.toFixed(1)}s – ${caption.end.toFixed(1)}s`;

    item.append(text, time);
    container.appendChild(item);
  });
}


// ==========================================
// BUILD NATURAL-SPEED TIMED AUDIO
// ==========================================

function buildSynchronizedAudio(voices, videoDuration) {
  if (!voices.length) {
    throw new Error("No generated caption voices are available.");
  }

  const sampleRate = voices[0].sampleRate;

  if (!sampleRate || !Number.isFinite(sampleRate)) {
    throw new Error("Invalid audio sample rate.");
  }

  if (videoDuration > 20 * 60) {
    throw new Error(
      "This video is longer than 20 minutes. Please use a shorter video."
    );
  }

  const totalSamples = Math.ceil(videoDuration * sampleRate);
  const mixedAudio = new Float32Array(totalSamples);

  for (const item of voices) {
    if (!item.audio || item.audio.length === 0) continue;

    const startSample = Math.max(
      0,
      Math.floor(item.start * sampleRate)
    );

    const availableSamples = totalSamples - startSample;
    const copyLength = Math.min(
      item.audio.length,
      availableSamples
    );

    if (copyLength <= 0) continue;

    const fadeLength = Math.min(
      Math.floor(sampleRate * 0.01),
      Math.floor(copyLength / 2)
    );

    for (let i = 0; i < copyLength; i++) {
      let fade = 1;

      if (fadeLength > 0 && i < fadeLength) {
        fade = i / fadeLength;
      } else if (
        fadeLength > 0 &&
        i >= copyLength - fadeLength
      ) {
        fade = (copyLength - 1 - i) / fadeLength;
      }

      mixedAudio[startSample + i] +=
        item.audio[i] * Math.max(0, fade);
    }
  }

  for (let i = 0; i < mixedAudio.length; i++) {
    mixedAudio[i] = Math.tanh(mixedAudio[i] * 1.05) * 0.95;
  }

  return {
    audio: mixedAudio,
    sampling_rate: sampleRate
  };
}


// ==========================================
// GENERATE SYNCHRONIZED MP3
// ==========================================

if (videoGenerateBtn) {
  videoGenerateBtn.addEventListener("click", async () => {
    if (!detectedCaptions.length) {
      if (videoVoiceStatus) {
        videoVoiceStatus.textContent =
          "Please detect captions first.";
      }
      return;
    }

    if (
      !sourceVideo ||
      !Number.isFinite(sourceVideo.duration) ||
      sourceVideo.duration <= 0
    ) {
      if (videoVoiceStatus) {
        videoVoiceStatus.textContent =
          "Please upload a valid video first.";
      }
      return;
    }

    videoGenerateBtn.disabled = true;
    videoGenerateBtn.textContent = "Generating voices...";

    clearSyncAudioResult();
    generatedCaptionVoices = [];

    try {
      const tts = await loadEngine();

      for (let i = 0; i < detectedCaptions.length; i++) {
        const caption = detectedCaptions[i];

        if (videoVoiceStatus) {
          videoVoiceStatus.textContent =
            `Generating voice ${i + 1} of ${detectedCaptions.length}...`;
        }

        const audio = await tts.generate(caption.text, {
          voice: selectedVideoVoice,
          speed: 1
        });

        generatedCaptionVoices.push({
          number: caption.number,
          text: caption.text,
          start: caption.start,
          end: caption.end,
          voice: selectedVideoVoice,
          audio: audio.audio,
          sampleRate: audio.sampling_rate
        });

        await new Promise(resolve => setTimeout(resolve, 0));
      }

      if (videoVoiceStatus) {
        videoVoiceStatus.textContent =
          "Combining natural-speed voices...";
      }

      const timedAudio = buildSynchronizedAudio(
        generatedCaptionVoices,
        sourceVideo.duration
      );

      if (videoVoiceStatus) {
        videoVoiceStatus.textContent =
          "Converting synchronized audio to MP3...";
      }

      const blob = createMp3(timedAudio);

      if (syncAudioUrl) URL.revokeObjectURL(syncAudioUrl);

      syncAudioUrl = URL.createObjectURL(blob);

      const resultContainer = createSyncAudioResult();
      const player = resultContainer.querySelector("#syncAudioPlayer");

      player.src = syncAudioUrl;

      const mins = Math.floor(sourceVideo.duration / 60);
      const secs = Math.floor(sourceVideo.duration % 60);

      const durationText =
        `${mins}:${String(secs).padStart(2, "0")}`;

      const selectedVoiceInfo = maleVoices.find(
        ([id]) => id === selectedVideoVoice
      );

      const voiceName = selectedVoiceInfo
        ? selectedVoiceInfo[1]
        : selectedVideoVoice;

      if (videoVoiceStatus) {
        videoVoiceStatus.textContent =
          `MP3 created successfully! ${generatedCaptionVoices.length} captions processed. Voice: ${voiceName}. Duration: ${durationText}.`;
      }

      resultContainer.scrollIntoView({
        behavior: "smooth",
        block: "nearest"
      });

      videoGenerateBtn.textContent = "Generate again";

    } catch (error) {
      console.error("Video voice generation error:", error);

      if (videoVoiceStatus) {
        videoVoiceStatus.textContent =
          `Voice generation failed: ${error.message || "Please try again."}`;
      }

      videoGenerateBtn.textContent = "Try again";

    } finally {
      videoGenerateBtn.disabled = false;
    }
  });
}
