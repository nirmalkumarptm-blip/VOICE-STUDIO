
import "./style.css";
import { KokoroTTS } from "kokoro-js";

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

function renderVoices() {
  const voices = activeGender === "male" ? maleVoices : femaleVoices;

  ui.voiceGrid.innerHTML = "";
  ui.voiceCount.textContent = `${voices.length} voices`;

  voices.forEach(([id, name, description]) => {
    const button = document.createElement("button");

    button.type = "button";
    button.className =
      `voice-card ${selectedVoice === id ? "selected" : ""}`;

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

    copy.append(strong, small);
    button.append(avatar, copy, check);

    button.addEventListener("click", () => {
      selectedVoice = id;
      ui.voiceDescription.textContent =
        `${name} – ${description} selected.`;

      renderVoices();
    });

    ui.voiceGrid.appendChild(button);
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
  ui.charCount.textContent = `${ui.text.value.length} characters`;
});

ui.clear.addEventListener("click", () => {
  ui.text.value = "";
  ui.charCount.textContent = "0 characters";
});

function updateDuration() {
  const minutes = Math.max(0, Number(ui.minutes.value) || 0);
  const seconds = Math.max(0, Math.min(59, Number(ui.seconds.value) || 0));

  const total = minutes * 60 + seconds;
  const mm = Math.floor(total / 60);
  const ss = total % 60;

  ui.durationLabel.textContent =
    `${String(mm).padStart(2, "0")}:${String(ss).padStart(2, "0")}`;
}

ui.minutes.addEventListener("input", updateDuration);
ui.seconds.addEventListener("input", updateDuration);

ui.speed.addEventListener("input", () => {
  ui.speedValue.textContent = `${Number(ui.speed.value).toFixed(1)}×`;
});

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

function createWav(audio) {
  const samples = audio.audio;
  const sampleRate = audio.sampling_rate;

  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);

  function writeString(offset, value) {
    for (let i = 0; i < value.length; i++) {
      view.setUint8(offset + i, value.charCodeAt(i));
    }
  }

  writeString(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, "data");
  view.setUint32(40, samples.length * 2, true);

  for (let i = 0; i < samples.length; i++) {
    const sample = Math.max(-1, Math.min(1, samples[i]));

    view.setInt16(
      44 + i * 2,
      sample < 0 ? sample * 32768 : sample * 32767,
      true
    );
  }

  return new Blob([buffer], { type: "audio/wav" });
}

function calculateSpeed(text) {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  const target = (Number(ui.minutes.value) || 0) * 60 +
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

    setProgress("Preparing downloadable audio...", 85);

    const blob = createWav(audio);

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
      `${durationText} • WAV audio • ${selectedVoice}`;

    ui.durationResult.textContent =
      `Actual generated audio duration: ${durationText}`;

    ui.result.classList.remove("hidden");

    setProgress("Audio generated successfully!", 100);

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

ui.download.addEventListener("click", () => {
  if (!audioUrl) {
    showError("Generate audio before downloading.");
    return;
  }

  const link = document.createElement("a");
  link.href = audioUrl;
  link.download = "VOICE-STUDIO-AUDIO.wav";

  document.body.appendChild(link);
  link.click();
  link.remove();
});

ui.newAudio.addEventListener("click", () => {
  ui.result.classList.add("hidden");
  ui.player.pause();
  ui.text.focus();
  window.scrollTo({ top: 0, behavior: "smooth" });
});

renderVoices();
updateDuration();
