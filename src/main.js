import "./style.css";
import { KokoroTTS } from "kokoro-js";

const $ = (selector) => document.querySelector(selector);

const textInput = $("#textInput");
const voiceGrid = $("#voiceGrid");
const generateButton = $("#generateButton");
const progressWrap = $("#progressWrap");
const progressBar = $("#progressBar");
const progressText = $("#progressText");
const audioPlayer = $("#audioPlayer");
const resultCard = $("#resultCard");
const downloadButton = $("#downloadButton");
const errorMessage = $("#errorMessage");

let tts = null;
let selectedVoice = "af_heart";
let audioUrl = null;

const maleVoices = [
  ["am_adam", "Adam", "American male"],
  ["am_michael", "Michael", "American male"],
  ["am_echo", "Echo", "American male"],
  ["am_eric", "Eric", "American male"],
  ["am_liam", "Liam", "American male"],
  ["am_onyx", "Onyx", "American male"],
  ["bm_george", "George", "British male"],
  ["bm_lewis", "Lewis", "British male"]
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
  ["bf_emma", "Emma", "British female"],
  ["bf_isabella", "Isabella", "British female"]
];

let activeGender = "female";

function showError(message) {
  errorMessage.textContent = message;
  errorMessage.classList.remove("hidden");
}

function clearError() {
  errorMessage.textContent = "";
  errorMessage.classList.add("hidden");
}

function renderVoices() {
  const voices = activeGender === "male" ? maleVoices : femaleVoices;

  voiceGrid.innerHTML = "";

  voices.forEach(([id, name, description]) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `voice-card ${selectedVoice === id ? "selected" : ""}`;
    button.innerHTML = `
      <span class="voice-avatar">${name.charAt(0)}</span>
      <span class="voice-copy">
        <strong>${name}</strong>
        <small>${description}</small>
      </span>
      <span class="voice-check">${selectedVoice === id ? "✓" : ""}</span>
    `;

    button.addEventListener("click", () => {
      selectedVoice = id;
      renderVoices();
    });

    voiceGrid.appendChild(button);
  });
}

$("#maleTab").addEventListener("click", () => {
  activeGender = "male";
  $("#maleTab").classList.add("active");
  $("#femaleTab").classList.remove("active");
  renderVoices();
});

$("#femaleTab").addEventListener("click", () => {
  activeGender = "female";
  $("#femaleTab").classList.add("active");
  $("#maleTab").classList.remove("active");
  renderVoices();
});

$("#clearText").addEventListener("click", () => {
  textInput.value = "";
  updateCount();
});

function updateCount() {
  $("#charCount").textContent = `${textInput.value.length} characters`;
}

textInput.addEventListener("input", updateCount);

async function loadModel() {
  if (tts) return tts;

  progressText.textContent = "Loading voice engine for first use...";
  progressBar.style.width = "10%";

  tts = await KokoroTTS.from_pretrained(
    "onnx-community/Kokoro-82M-v1.0-ONNX",
    {
      dtype: "q8",
      device: "wasm"
    }
  );

  return tts;
}

function wavFromAudio(audio) {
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
    view.setInt16(44 + i * 2, sample < 0 ? sample * 32768 : sample * 32767, true);
  }

  return new Blob([buffer], { type: "audio/wav" });
}

function estimateWords(text) {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

function getTargetSpeed(text) {
  const minutes = Math.max(0, Number($("#durationMinutes").value) || 0);
  const seconds = Math.max(0, Number($("#durationSeconds").value) || 0);
  const targetSeconds = minutes * 60 + seconds;

  if (targetSeconds <= 0) return 1;

  const words = estimateWords(text);
  const normalSeconds = words / 2.5;
  if (!normalSeconds) return 1;

  return Math.max(0.7, Math.min(1.2, normalSeconds / targetSeconds));
}

generateButton.addEventListener("click", async () => {
  clearError();

  const text = textInput.value.trim();

  if (!text) {
    showError("Please enter some text before generating audio.");
    return;
  }

  generateButton.disabled = true;
  progressWrap.classList.remove("hidden");
  resultCard.classList.add("hidden");

  try {
    progressText.textContent = "Loading AI voice model...";
    progressBar.style.width = "15%";

    const engine = await loadModel();

    progressText.textContent = "Generating your voice...";
    progressBar.style.width = "45%";

    const speed = getTargetSpeed(text);

    const audio = await engine.generate(text, {
      voice: selectedVoice,
      speed
    });

    progressText.textContent = "Preparing WAV audio...";
    progressBar.style.width = "85%";

    const blob = wavFromAudio(audio);

    if (audioUrl) URL.revokeObjectURL(audioUrl);
    audioUrl = URL.createObjectURL(blob);

    audioPlayer.src = audioUrl;

    const duration = audio.audio.length / audio.sampling_rate;
    const mins = Math.floor(duration / 60);
    const secs = Math.floor(duration % 60);

    $("#audioDuration").textContent =
      `${mins}:${String(secs).padStart(2, "0")}`;

    $("#audioFilename").textContent = "voice-studio-audio.wav";

    resultCard.classList.remove("hidden");
    progressBar.style.width = "100%";
    progressText.textContent = "Audio generated successfully.";

    resultCard.scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (error) {
    console.error(error);
    showError(
      "Audio generation failed. Check your internet connection and try again. First model download may take time."
    );
    progressText.textContent = "Generation failed.";
  } finally {
    generateButton.disabled = false;
  }
});

downloadButton.addEventListener("click", () => {
  if (!audioUrl) return;

  const link = document.createElement("a");
  link.href = audioUrl;
  link.download = "voice-studio-audio.wav";
  document.body.appendChild(link);
  link.click();
  link.remove();
});

renderVoices();
updateCount();
