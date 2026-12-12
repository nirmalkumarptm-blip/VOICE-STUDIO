import "./style.css";

const $ = (id) => document.getElementById(id);

// ==========================================
// LAZY LOADING - AI, MP3, OCR
// ==========================================

let KokoroTTSClass = null;
let engine = null;
let engineLoadingPromise = null;

async function loadEngine() {
  if (engine) return engine;

  if (!engineLoadingPromise) {
    engineLoadingPromise = (async () => {
      if (!KokoroTTSClass) {
        const module = await import("kokoro-js");
        KokoroTTSClass = module.KokoroTTS;
      }

      engine = await KokoroTTSClass.from_pretrained(
        "onnx-community/Kokoro-82M-v1.0-ONNX",
        {
          dtype: "q8",
          device: "wasm"
        }
      );

      return engine;
    })();
  }

  try {
    return await engineLoadingPromise;
  } catch (error) {
    engine = null;
    engineLoadingPromise = null;
    throw error;
  }
}

let lamejsModule = null;
let lameLoadingPromise = null;

async function loadLameJS() {
  if (lamejsModule) return lamejsModule;

  if (!lameLoadingPromise) {
    lameLoadingPromise = import("@breezystack/lamejs").then(module => {
      lamejsModule =
        module.Mp3Encoder
          ? module
          : module.default;

      if (!lamejsModule?.Mp3Encoder) {
        throw new Error("MP3 encoder could not be initialized.");
      }

      return lamejsModule;
    });
  }

  try {
    return await lameLoadingPromise;
  } catch (error) {
    lameLoadingPromise = null;
    throw error;
  }
}

let tesseractLoadingPromise = null;

async function loadTesseract() {
  if (window.Tesseract) return window.Tesseract;

  if (!tesseractLoadingPromise) {
    tesseractLoadingPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");

      script.src =
        "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js";

      script.async = true;

      script.onload = () => {
        if (window.Tesseract) {
          resolve(window.Tesseract);
        } else {
          reject(new Error("OCR engine failed to initialize."));
        }
      };

      script.onerror = () => {
        reject(
          new Error(
            "Could not load OCR engine. Check your internet connection."
          )
        );
      };

      document.head.appendChild(script);
    });
  }

  try {
    return await tesseractLoadingPromise;
  } catch (error) {
    tesseractLoadingPromise = null;
    throw error;
  }
}

// ==========================================
// HTML ELEMENTS
// ==========================================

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

// ==========================================
// ERROR HANDLING
// ==========================================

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

// ==========================================
// MP3 CONVERSION
// ==========================================

async function createMp3(audio) {
  const lamejs = await loadLameJS();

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

  return new Blob(mp3Chunks, {
    type: "audio/mpeg"
  });
}

// ==========================================
// VOICE SELECTION
// ==========================================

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

    card.append(
      avatar,
      copy,
      check,
      previewButton,
      previewContainer
    );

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

        const blob = await createMp3(previewResult);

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

ui.maleTab?.addEventListener("click", () => {
  activeGender = "male";

  ui.maleTab.classList.add("active");
  ui.femaleTab?.classList.remove("active");

  if (!maleVoices.some(([id]) => id === selectedVoice)) {
    selectedVoice = maleVoices[0][0];
  }

  renderVoices();
});

ui.femaleTab?.addEventListener("click", () => {
  activeGender = "female";

  ui.femaleTab.classList.add("active");
  ui.maleTab?.classList.remove("active");

  if (!femaleVoices.some(([id]) => id === selectedVoice)) {
    selectedVoice = femaleVoices[0][0];
  }

  renderVoices();
});

// ==========================================
// TEXT INPUT
// ==========================================

ui.text?.addEventListener("input", () => {
  if (ui.charCount) {
    ui.charCount.textContent =
      `${ui.text.value.length} characters`;
  }
});

ui.clear?.addEventListener("click", () => {
  if (ui.text) ui.text.value = "";

  if (ui.charCount) {
    ui.charCount.textContent = "0 characters";
  }
});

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

function calculateSpeed() {
  const speed = Number(ui.speed?.value) || 1;

  return Math.max(0.5, Math.min(2, speed));
}

function getTargetDuration() {
  const minutes = Math.max(0, Number(ui.minutes?.value) || 0);
  const seconds = Math.max(0, Number(ui.seconds?.value) || 0);

  return minutes * 60 + seconds;
}

function getAudioDuration(audio) {
  if (!audio?.audio?.length || !audio?.sampling_rate) {
    return 0;
  }

  return audio.audio.length / audio.sampling_rate;
}

function formatDuration(duration) {
  const mins = Math.floor(duration / 60);
  const secs = Math.floor(duration % 60);

  return `${mins}:${String(secs).padStart(2, "0")}`;
}

// ==========================================
// TARGET DURATION GENERATION
// ==========================================

async function generateAudioForTarget(
  tts,
  text,
  voice,
  selectedSpeed,
  targetDuration
) {
  let audio = await tts.generate(text, {
    voice,
    speed: selectedSpeed
  });

  const firstDuration = getAudioDuration(audio);

  if (!targetDuration || firstDuration <= 0) {
    return {
      audio,
      actualSpeed: selectedSpeed,
      adjusted: false
    };
  }

  const suggestedSpeed =
    selectedSpeed * (firstDuration / targetDuration);

  const adjustedSpeed = Math.max(
    0.5,
    Math.min(2, suggestedSpeed)
  );

  const speedDifference =
    Math.abs(adjustedSpeed - selectedSpeed);

  if (speedDifference < 0.05) {
    return {
      audio,
      actualSpeed: selectedSpeed,
      adjusted: false
    };
  }

  const secondAudio = await tts.generate(text, {
    voice,
    speed: adjustedSpeed
  });

  return {
    audio: secondAudio,
    actualSpeed: adjustedSpeed,
    adjusted: true
  };
}

function setProgress(message, percent) {
  if (ui.status) ui.status.textContent = message;
  if (ui.percent) ui.percent.textContent = `${percent}%`;
  if (ui.progressBar) {
    ui.progressBar.style.width = `${percent}%`;
  }
}

// ==========================================
// MAIN TEXT TO SPEECH GENERATION
// ==========================================

ui.generate?.addEventListener("click", async () => {
  clearError();

  const text = ui.text?.value.trim();

  if (!text) {
    showError("Please enter your text first.");
    ui.text?.focus();
    return;
  }

  ui.generate.disabled = true;

  if (ui.generateText) {
    ui.generateText.textContent = "Generating...";
  }

  ui.progressWrap?.classList.remove("hidden");
  ui.result?.classList.add("hidden");

  try {
    setProgress("Preparing AI engine...", 5);

    const tts = await loadEngine();

    const selectedSpeed = calculateSpeed();
    const targetDuration = getTargetDuration();

    setProgress("Generating your original AI voice...", 35);

    const result = await generateAudioForTarget(
      tts,
      text,
      selectedVoice,
      selectedSpeed,
      targetDuration
    );

    const audio = result.audio;

    setProgress("Converting original voice to MP3...", 80);

    const blob = await createMp3(audio);

    if (audioUrl) {
      URL.revokeObjectURL(audioUrl);
    }

    audioUrl = URL.createObjectURL(blob);

    if (ui.player) {
      ui.player.src = audioUrl;
    }

    const duration = getAudioDuration(audio);
    const durationText = formatDuration(duration);

    if (ui.audioName) {
      ui.audioName.textContent = "Voice Studio Audio";
    }

    if (ui.audioDetails) {
      ui.audioDetails.textContent =
        `${durationText} • MP3 audio • ${selectedVoice}`;
    }

    if (ui.durationResult) {
      if (targetDuration > 0) {
        const targetText = formatDuration(targetDuration);

        ui.durationResult.textContent =
          `Target: ${targetText} • Actual: ${durationText} • AI speed: ${result.actualSpeed.toFixed(2)}×`;
      } else {
        ui.durationResult.textContent =
          `Actual generated audio duration: ${durationText}`;
      }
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

    if (ui.generateText) {
      ui.generateText.textContent = "Generate voice";
    }
  }
});

// ==========================================
// DOWNLOAD MAIN AUDIO
// ==========================================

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

// ==========================================
// VIDEO VOICE SELECTOR
// ==========================================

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

createVideoVoic
