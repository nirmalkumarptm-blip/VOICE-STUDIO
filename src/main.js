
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
  ui.error.textContent = message;
  ui.error.classList.remove("hidden");
}

function clearError() {
  ui.error.textContent = "";
  ui.error.classList.add("hidden");
}

async function loadEngine() {
  if (engine) return engine;

  ui.status.textContent = "Loading AI voice model...";
  ui.percent.textContent = "10%";
  ui.progressBar.style.width = "10%";

  engine = await KokoroTTS.from_pretrained(
    "onnx-community/Kokoro-82M-v1.0-ONNX",
    {
      dtype: "q8",
      device: "wasm"
    }
  );

  return engine;
}

// Convert Kokoro audio samples into MP3.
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

function renderVoices() {
  const voices = activeGender === "male"
    ? maleVoices
    : femaleVoices;

  ui.voiceGrid.innerHTML = "";
  ui.voiceCount.textContent = `${voices.length} voices`;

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
      ui.voiceDescription.textContent =
        `${name} – ${description} selected.`;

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

        if (previewUrl) {
          URL.revokeObjectURL(previewUrl);
        }

        previewUrl = URL.createObjectURL(blob);

        if (previewAudio) {
          previewAudio.pause();
        }

        previewContainer.innerHTML = "";

        const audioPlayer = document.createElement("audio");
        audioPlayer.controls = true;
        audioPlayer.preload = "none";
        audioPlayer.src = previewUrl;
        audioPlayer.style.width = "100%";
        audioPlayer.style.marginTop = "10px";

        previewContainer.appendChild(audioPlayer);

        previewButton.textContent = "Preview ready";
        ui.voiceDescription.textContent =
          `${name} preview is ready. Tap play to listen.`;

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

ui.maleTab.addEventListener("click", () => {
  activeGender = "male";
  ui.maleTab.classList.add("active");
  ui.femaleTab.classList.remove("active");

  if (!maleVoices.some(([id]) => id === selectedVoice)) {
    selectedVoice = maleVoices[0][0];
  }

  renderVoices();
});

ui.femaleTab.addEventListener("click", () => {
  activeGender = "female";
  ui.femaleTab.classList.add("active");
  ui.maleTab.classList.remove("active");

  if (!femaleVoices.some(([id]) => id === selectedVoice)) {
    selectedVoice = femaleVoices[0][0];
  }

  renderVoices();
});

ui.text.addEventListener("input", () => {
  ui.charCount.textContent =
    `${ui.text.value.length} characters`;
});

ui.clear.addEventListener("click", () => {
  ui.text.value = "";
  ui.charCount.textContent = "0 characters";
});

function updateDuration() {
  const minutes = Math.max(0, Number(ui.minutes.value) || 0);
  const seconds = Math.max(
    0,
    Math.min(59, Number(ui.seconds.value) || 0)
  );

  const total = minutes * 60 + seconds;
  const mm = Math.floor(total / 60);
  const ss = total % 60;

  ui.durationLabel.textContent =
    `${String(mm).padStart(2, "0")}:${String(ss).padStart(2, "0")}`;
}

ui.minutes.addEventListener("input", updateDuration);
ui.seconds.addEventListener("input", updateDuration);

ui.speed.addEventListener("input", () => {
  ui.speedValue.textContent =
    `${Number(ui.speed.value).toFixed(1)}×`;
});

function calculateSpeed(text) {
  const words = text.trim().split(/\s+/).filter(Boolean).length;

  const target =
    (Number(ui.minutes.value) || 0) * 60 +
    (Number(ui.seconds.value) || 0);

  const chosenSpeed = Number(ui.speed.value) || 1;

  if (target <= 0 || words === 0) {
    return chosenSpeed;
  }

  const estimatedNormalDuration = words / 2.5;
  const durationSpeed = estimatedNormalDuration / target;

  return Math.max(0.5, Math.min(2, durationSpeed));
}

function setProgress(message, percent) {
  ui.status.textContent = message;
  ui.percent.textContent = `${percent}%`;
  ui.progressBar.style.width = `${percent}%`;
}

// Main voice generation.
ui.generate.addEventListener("click", async () => {
  clearError();

  const text = ui.text.value.trim();

  if (!text) {
    showError("Please enter your text first.");
    ui.text.focus();
    return;
  }

  ui.generate.disabled = true;
  ui.generateText.textContent = "Generating...";
  ui.progressWrap.classList.remove("hidden");
  ui.result.classList.add("hidden");

  try {
    setProgress("Preparing AI engine...", 5);

    const tts = await loadEngine();

    setProgress("Generating your voice...", 40);

    const speed = calculateSpeed(text);

    const audio = await tts.generate(text, {
      voice: selectedVoice,
      speed
    });

    setProgress("Converting audio to MP3...", 85);

    const blob = createMp3(audio);

    if (audioUrl) {
      URL.revokeObjectURL(audioUrl);
    }

    audioUrl = URL.createObjectURL(blob);
    ui.player.src = audioUrl;

    const duration = audio.audio.length / audio.sampling_rate;
    const mins = Math.floor(duration / 60);
    const secs = Math.floor(duration % 60);

    const durationText =
      `${mins}:${String(secs).padStart(2, "0")}`;

    ui.audioName.textContent = "Voice Studio Audio";
    ui.audioDetails.textContent =
      `${durationText} • MP3 audio • ${selectedVoice}`;

    ui.durationResult.textContent =
      `Actual generated audio duration: ${durationText}`;

    ui.result.classList.remove("hidden");

    setProgress("MP3 generated successfully!", 100);

    ui.result.scrollIntoView({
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
    ui.generateText.textContent = "Generate voice";
  }
});

// Download main audio as MP3.
ui.download.addEventListener("click", () => {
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

ui.newAudio.addEventListener("click", () => {
  ui.result.classList.add("hidden");
  ui.player.pause();
  ui.text.focus();

  window.scrollTo({
    top: 0,
    behavior: "smooth"
  });
});

renderVoices();
updateDuration();


// ==========================================
// VIDEO TO VOICE - SEPARATE PAGE
// Existing Text to Speech code remains intact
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

let uploadedVideoUrl = null;

// Switch between Text to Speech and Video to Voice.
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

// Upload and preview video.
if (videoFile && sourceVideo) {
  videoFile.addEventListener("change", () => {
    const file = videoFile.files[0];

    if (!file) return;

    if (!file.type.startsWith("video/")) {
      alert("Please select a valid video file.");
      videoFile.value = "";
      return;
    }

    // Remove previous video URL.
    if (uploadedVideoUrl) {
      URL.revokeObjectURL(uploadedVideoUrl);
    }

    uploadedVideoUrl = URL.createObjectURL(file);

    // Show uploaded video.
    sourceVideo.src = uploadedVideoUrl;

    if (videoPreviewArea) {
      videoPreviewArea.hidden = false;
    }

    if (videoFileName) {
      videoFileName.textContent = file.name;
    }

    if (captionStatus) {
      captionStatus.textContent =
        "Video uploaded successfully. Caption detection will be added next.";
    }

    // Keep detection disabled until OCR is implemented.
    if (detectCaptionsBtn) {
      detectCaptionsBtn.disabled = true;
    }

    sourceVideo.load();
  });
}
