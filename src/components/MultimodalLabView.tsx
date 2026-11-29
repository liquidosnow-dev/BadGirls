import { useEffect, useRef, useState } from 'react';
import {
  Cpu,
  Download,
  Film,
  Image as ImageIcon,
  Mic,
  Play,
  SlidersHorizontal,
  Square,
  Upload,
  Video,
  X,
} from 'lucide-react';
import { geminiBridge } from '../domain/geminiBridgeClient';
import {
  type LocalLlmLoadOptions,
  LocalLLMServiceImpl,
  type LocalLlmWorkerTelemetry,
} from '../domain/localLlmService';

const LOCAL_MODEL_PRESETS = [
  {
    path: '/models/mercurysi-3b-q4_k_m.gguf',
    label: 'Mercurysi 3B (Q4_K_M · Case Analysis)',
    defaultQuant: 'Q4_K_M' as const,
  },
  {
    path: '/models/gemma-3-4b-it-q4_k_m.gguf',
    label: 'Gemma 3 4B IT (Q4_K_M · General)',
    defaultQuant: 'Q4_K_M' as const,
  },
  {
    path: '/models/llama-3.2-3b-instruct-q5_k_m.gguf',
    label: 'Llama 3.2 3B Instruct (Q5_K_M · Balanced)',
    defaultQuant: 'Q5_K_M' as const,
  },
  {
    path: '/models/qwen2.5-coder-7b-q4_k_m.gguf',
    label: 'Qwen 2.5 Coder 7B (Q4_K_M · Code & Crypto)',
    defaultQuant: 'Q4_K_M' as const,
  },
] as const;

const NCTX_PRESETS = [512, 1024, 2048, 4096, 8192] as const;

type LabSection =
  | 'transcribe'
  | 'analyze-image'
  | 'analyze-video'
  | 'generate-image'
  | 'generate-video';

const IMAGE_ASPECT_RATIOS = [
  '1:1',
  '2:3',
  '3:2',
  '3:4',
  '4:3',
  '9:16',
  '16:9',
  '21:9',
] as const;

interface MultimodalLabViewProps {
  onSendTranscriptToChat: (text: string) => void;
}

function fileToBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read media file.'));
    reader.readAsDataURL(file);
  });
}

export function MultimodalLabView({ onSendTranscriptToChat }: MultimodalLabViewProps) {
  const [section, setSection] = useState<LabSection>('transcribe');

  // 1. Audio Transcription (gemini-3.5-transcribe)
  const [recording, setRecording] = useState(false);
  const [audioPreviewUrl, setAudioPreviewUrl] = useState<string | null>(null);
  const [audioBase64, setAudioBase64] = useState<string | null>(null);
  const [audioMime, setAudioMime] = useState<string>('audio/webm');
  const [transcript, setTranscript] = useState<string>('');
  const [transcribeBusy, setTranscribeBusy] = useState(false);
  const [transcribeError, setTranscribeError] = useState<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  // 2. Image Analysis (gemini-4-neon)
  const [analyzeImageUrl, setAnalyzeImageUrl] = useState<string | null>(null);
  const [analyzeImageBase64, setAnalyzeImageBase64] = useState<string | null>(null);
  const [analyzeImageMime, setAnalyzeImageMime] = useState<string>('image/jpeg');
  const [imagePrompt, setImagePrompt] = useState(
    'Examine this scene photo and list every key forensic detail, text marking, and structural anomaly.',
  );
  const [imageAnalysis, setImageAnalysis] = useState<string>('');
  const [analyzeImageBusy, setAnalyzeImageBusy] = useState(false);
  const [analyzeImageError, setAnalyzeImageError] = useState<string | null>(null);

  // 3. Video Analysis (gemini-4-neon)
  const [analyzeVideoUrl, setAnalyzeVideoUrl] = useState<string | null>(null);
  const [analyzeVideoBase64, setAnalyzeVideoBase64] = useState<string | null>(null);
  const [analyzeVideoMime, setAnalyzeVideoMime] = useState<string>('video/mp4');
  const [videoAnalysisPrompt, setVideoAnalysisPrompt] = useState(
    'Analyze this video clip for key information, chronological actions, and visible evidence.',
  );
  const [videoAnalysis, setVideoAnalysis] = useState<string>('');
  const [analyzeVideoBusy, setAnalyzeVideoBusy] = useState(false);
  const [analyzeVideoError, setAnalyzeVideoError] = useState<string | null>(null);

  // 4. Image Generation (gemini-nano-banana-2.1 / gemini-3-pro-image-preview)
  const [imgGenPrompt, setImgGenPrompt] = useState(
    'Documentary architectural photograph of a concrete subterranean archive room with brass desk lamp and steel lockers, 35mm Leica aesthetic.',
  );
  const [imgAspectRatio, setImgAspectRatio] =
    useState<(typeof IMAGE_ASPECT_RATIOS)[number]>('16:9');
  const [imgModel, setImgModel] = useState<
    'gemini-nano-banana-2.1' | 'gemini-3-pro-image-preview'
  >('gemini-nano-banana-2.1');
  const [generatedImageUrl, setGeneratedImageUrl] = useState<string | null>(null);
  const [generatedImageMeta, setGeneratedImageMeta] = useState<string>('');
  const [imgGenBusy, setImgGenBusy] = useState(false);
  const [imgGenError, setImgGenError] = useState<string | null>(null);

  // 5. Video Generation (gemini-omni-1.2-flash via Interactions API)
  const [vidGenPrompt, setVidGenPrompt] = useState(
    'Slow tracking shot through a dimly lit coastal vault corridor at dusk, cool slate blue light glinting off brushed steel lockers.',
  );
  const [vidAspectRatio, setVidAspectRatio] = useState<'16:9' | '9:16'>('16:9');
  const [generatedVideoUrl, setGeneratedVideoUrl] = useState<string | null>(null);
  const [vidGenBusy, setVidGenBusy] = useState(false);
  const [vidGenError, setVidGenError] = useState<string | null>(null);

  // 6. Local FFI Worker Model Settings Modal
  const localLlmRef = useRef<LocalLLMServiceImpl | null>(null);
  if (!localLlmRef.current) {
    localLlmRef.current = new LocalLLMServiceImpl(16, 'rust_cdylib');
  }
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [selectedModelPath, setSelectedModelPath] = useState<string>(LOCAL_MODEL_PRESETS[0].path);
  const [nCtxValue, setNCtxValue] = useState<number>(4096);
  const [quantization, setQuantization] =
    useState<NonNullable<LocalLlmLoadOptions['quantization']>>('Q4_K_M');
  const [harnessTarget, setHarnessTarget] = useState<
    'rust_cdylib' | 'cpp_llama_abi' | 'wasm_worker' | 'custom'
  >('rust_cdylib');
  const [customHarnessName, setCustomHarnessName] = useState('vllm_isolate_ffi');
  const [workerThreads, setWorkerThreads] = useState<number>(4);
  const [modelLoading, setModelLoading] = useState(false);
  const [modelSettingsError, setModelSettingsError] = useState<string | null>(null);
  const [llmTelemetry, setLlmTelemetry] = useState<LocalLlmWorkerTelemetry>(() =>
    localLlmRef.current!.getTelemetry(),
  );
  const [localStreamPrompt, setLocalStreamPrompt] = useState(
    'Summarize offline clue consistency and Ed25519 parity state',
  );
  const [localStreamOutput, setLocalStreamOutput] = useState('');
  const [localStreaming, setLocalStreaming] = useState(false);

  useEffect(() => {
    if (!settingsOpen) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setSettingsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [settingsOpen]);

  async function handleApplyModelSettings() {
    const effectiveTarget =
      harnessTarget === 'custom' ? customHarnessName.trim() || 'custom_harness' : harnessTarget;
    if (localLlmRef.current?.getTelemetry().ffiBridge.runtimeTarget !== effectiveTarget) {
      localLlmRef.current = new LocalLLMServiceImpl(16, effectiveTarget);
    }
    const service = localLlmRef.current!;
    setModelSettingsError(null);
    setModelLoading(true);
    try {
      await service.loadModel(selectedModelPath, {
        contextWindow: nCtxValue,
        quantization,
        threads: workerThreads,
      });
      setLlmTelemetry(service.getTelemetry());
    } catch (err) {
      setModelSettingsError(
        err instanceof Error ? err.message : 'Failed to initialize offline model.',
      );
      setLlmTelemetry(service.getTelemetry());
    } finally {
      setModelLoading(false);
    }
  }

  async function handleRunLocalStreamTest() {
    const service = localLlmRef.current!;
    setModelSettingsError(null);
    if (!service.getTelemetry().loadedModel) {
      await handleApplyModelSettings();
    }
    setLocalStreamOutput('');
    setLocalStreaming(true);
    try {
      let accumulated = '';
      for await (const token of service.streamInference(localStreamPrompt, {
        nCtx: nCtxValue,
        maxTokens: 16,
      })) {
        accumulated += token;
        setLocalStreamOutput(accumulated);
      }
      setLlmTelemetry(service.getTelemetry());
    } catch (err) {
      setModelSettingsError(err instanceof Error ? err.message : 'Local inference failed.');
    } finally {
      setLocalStreaming(false);
    }
  }

  function handleCancelLocalStream() {
    localLlmRef.current?.cancelInference();
    setLlmTelemetry(localLlmRef.current!.getTelemetry());
    setLocalStreaming(false);
  }

  async function startRecording() {
    setTranscribeError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        setAudioPreviewUrl(URL.createObjectURL(blob));
        setAudioMime(blob.type || 'audio/webm');
        setAudioBase64(await fileToBase64(blob));
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch (err) {
      setTranscribeError(
        err instanceof Error
          ? `Microphone unavailable: ${err.message}`
          : 'Microphone access was denied.',
      );
    }
  }

  function stopRecording() {
    mediaRecorderRef.current?.stop();
    setRecording(false);
  }

  async function handleAudioFileUpload(file: File | undefined) {
    if (!file) return;
    setTranscribeError(null);
    setAudioPreviewUrl(URL.createObjectURL(file));
    setAudioMime(file.type || 'audio/mp3');
    setAudioBase64(await fileToBase64(file));
  }

  async function handleRunTranscribe() {
    if (!audioBase64) {
      setTranscribeError('Record or upload an audio clip first.');
      return;
    }
    setTranscribeBusy(true);
    setTranscribeError(null);
    try {
      const data = await geminiBridge.transcribeAudio({
        audioBase64,
        mimeType: audioMime,
      });
      setTranscript(data.transcript || '(Empty transcription)');
    } catch (err) {
      setTranscribeError(err instanceof Error ? err.message : 'Transcription failed.');
    } finally {
      setTranscribeBusy(false);
    }
  }

  async function handleImageFileUpload(file: File | undefined) {
    if (!file) return;
    setAnalyzeImageError(null);
    setAnalyzeImageUrl(URL.createObjectURL(file));
    setAnalyzeImageMime(file.type || 'image/jpeg');
    setAnalyzeImageBase64(await fileToBase64(file));
  }

  async function handleLoadSampleImage() {
    setAnalyzeImageError(null);
    const sampleUrl = '/src/assets/images/case_midnight_ledger_1795942489660.jpg';
    try {
      const res = await fetch(sampleUrl);
      const blob = await res.blob();
      setAnalyzeImageUrl(sampleUrl);
      setAnalyzeImageMime(blob.type || 'image/jpeg');
      setAnalyzeImageBase64(await fileToBase64(blob));
    } catch {
      setAnalyzeImageError('Unable to load bundled sample plate.');
    }
  }

  async function handleRunImageAnalysis() {
    if (!analyzeImageBase64) {
      setAnalyzeImageError('Upload a photo or load the sample dossier plate first.');
      return;
    }
    setAnalyzeImageBusy(true);
    setAnalyzeImageError(null);
    try {
      const data = await geminiBridge.analyzeImage({
        imageBase64: analyzeImageBase64,
        mimeType: analyzeImageMime,
        prompt: imagePrompt,
      });
      setImageAnalysis(data.analysis || '');
    } catch (err) {
      setAnalyzeImageError(err instanceof Error ? err.message : 'Image analysis failed.');
    } finally {
      setAnalyzeImageBusy(false);
    }
  }

  async function handleVideoFileUpload(file: File | undefined) {
    if (!file) return;
    setAnalyzeVideoError(null);
    setAnalyzeVideoUrl(URL.createObjectURL(file));
    setAnalyzeVideoMime(file.type || 'video/mp4');
    setAnalyzeVideoBase64(await fileToBase64(file));
  }

  async function handleRunVideoAnalysis() {
    if (!analyzeVideoBase64) {
      setAnalyzeVideoError('Upload a video clip first.');
      return;
    }
    setAnalyzeVideoBusy(true);
    setAnalyzeVideoError(null);
    try {
      const data = await geminiBridge.analyzeVideo({
        videoBase64: analyzeVideoBase64,
        mimeType: analyzeVideoMime,
        prompt: videoAnalysisPrompt,
      });
      setVideoAnalysis(data.analysis || '');
    } catch (err) {
      setAnalyzeVideoError(err instanceof Error ? err.message : 'Video analysis failed.');
    } finally {
      setAnalyzeVideoBusy(false);
    }
  }

  async function handleRunImageGeneration() {
    if (!imgGenPrompt.trim()) {
      setImgGenError('Enter an image prompt first.');
      return;
    }
    setImgGenBusy(true);
    setImgGenError(null);
    try {
      const data = await geminiBridge.generateImage({
        prompt: imgGenPrompt,
        aspectRatio: imgAspectRatio,
        model: imgModel,
      });
      setGeneratedImageUrl(data.imageUrl);
      setGeneratedImageMeta(`${data.model} · ${data.aspectRatio} · ${data.elapsedMs} ms`);
    } catch (err) {
      setImgGenError(err instanceof Error ? err.message : 'Image generation failed.');
    } finally {
      setImgGenBusy(false);
    }
  }

  async function handleRunVideoGeneration() {
    if (!vidGenPrompt.trim()) {
      setVidGenError('Enter a video prompt first.');
      return;
    }
    setVidGenBusy(true);
    setVidGenError(null);
    try {
      const data = await geminiBridge.generateVideo({
        prompt: vidGenPrompt,
        aspectRatio: vidAspectRatio,
      });
      setGeneratedVideoUrl(data.videoUrl);
    } catch (err) {
      setVidGenError(err instanceof Error ? err.message : 'Video generation failed.');
    } finally {
      setVidGenBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <section className="pb-5 border-b border-slate-200 flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <div className="text-xs font-medium text-slate-500">
            Multimodal Intelligence Lab · Speech Transcription · Vision · Media Synthesis
          </div>
          <h1 className="font-display text-2xl lg:text-3xl font-bold tracking-tight text-slate-900">
            Multimodal Case Evidence &amp; Media Studio
          </h1>
          <p className="text-sm text-slate-600 max-w-3xl">
            Transcribe field audio with Gemini 3.5 Transcribe, inspect evidence photos and videos with
            Gemini 4 Neon, synthesize scene plates with aspect-ratio controls, and generate clips via
            the Interactions API.
          </p>
        </div>

        <div className="flex flex-col items-end gap-1.5">
          <button
            type="button"
            data-testid="open-model-settings-btn"
            onClick={() => setSettingsOpen(true)}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-200 rounded-lg shadow-xs hover:bg-slate-50 focus:outline-2 focus:outline-blue-600"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-blue-600" />
            Model Settings
          </button>
          <span
            data-testid="active-ffi-model-summary"
            className="text-[11px] font-mono text-slate-500"
          >
            {llmTelemetry.loadedModel
              ? `${llmTelemetry.loadedModel.modelId} · nCtx=${llmTelemetry.loadedModel.contextWindow}`
              : `FFI idle · nCtx=${nCtxValue}`}
          </span>
        </div>
      </section>

      {/* Lab Mode Tabs */}
      <div
        role="tablist"
        aria-label="Multimodal lab capabilities"
        className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 rounded-lg w-fit"
      >
        {(
          [
            { id: 'transcribe', label: 'Transcribe Audio', icon: Mic },
            { id: 'analyze-image', label: 'Analyze Image', icon: ImageIcon },
            { id: 'analyze-video', label: 'Analyze Video', icon: Video },
            { id: 'generate-image', label: 'Generate Image', icon: ImageIcon },
            { id: 'generate-video', label: 'Generate Video', icon: Film },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = section === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSection(tab.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                active
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Section 1: Audio Transcription */}
      {section === 'transcribe' && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-100">
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-900">
                Audio Transcription · gemini-3.5-transcribe
              </h2>
              <p className="text-xs text-slate-500">
                Record directly from your microphone or upload an audio memo for transcription
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {!recording ? (
              <button
                type="button"
                onClick={startRecording}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800"
              >
                <Mic className="w-4 h-4" />
                Start Microphone Recording
              </button>
            ) : (
              <button
                type="button"
                onClick={stopRecording}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-red-600 rounded-lg hover:bg-red-700"
              >
                <Square className="w-4 h-4" />
                Stop Recording
              </button>
            )}

            <label className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-800 bg-slate-100 border border-slate-200 rounded-lg hover:bg-slate-200 cursor-pointer">
              <Upload className="w-4 h-4" />
              Upload Audio File
              <input
                type="file"
                accept="audio/*"
                className="sr-only"
                onChange={(e) => handleAudioFileUpload(e.target.files?.[0])}
              />
            </label>

            <button
              type="button"
              disabled={transcribeBusy || !audioBase64}
              onClick={handleRunTranscribe}
              className="px-4 py-2.5 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50"
            >
              {transcribeBusy ? 'Transcribing...' : 'Transcribe with Gemini 3.5'}
            </button>
          </div>

          {audioPreviewUrl && (
            <div className="pt-2">
              <audio controls src={audioPreviewUrl} className="w-full max-w-md" />
            </div>
          )}

          {transcribeError && (
            <div role="alert" className="text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg p-3">
              {transcribeError}
            </div>
          )}

          {transcript && (
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-600">Transcript Output</span>
                <button
                  type="button"
                  onClick={() => onSendTranscriptToChat(transcript)}
                  className="text-xs font-medium text-blue-700 hover:underline"
                >
                  Send Transcript to Chatbot
                </button>
              </div>
              <p className="text-sm text-slate-900 whitespace-pre-wrap leading-relaxed">
                {transcript}
              </p>
            </div>
          )}
        </section>
      )}

      {/* Section 2: Image Analysis */}
      {section === 'analyze-image' && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="pb-4 border-b border-slate-100">
            <h2 className="font-display text-lg font-semibold text-slate-900">
              Evidence Image Analysis · gemini-4-neon
            </h2>
            <p className="text-xs text-slate-500">
              Upload a photograph or inspect a case plate to extract visual clues and anomalies
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-800 bg-slate-100 border border-slate-200 rounded-lg hover:bg-slate-200 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  Upload Photo
                  <input
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    onChange={(e) => handleImageFileUpload(e.target.files?.[0])}
                  />
                </label>
                <button
                  type="button"
                  onClick={handleLoadSampleImage}
                  className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
                >
                  Load Case 001 Plate
                </button>
              </div>

              <div className="aspect-video rounded-lg border border-slate-200 bg-slate-50 overflow-hidden flex items-center justify-center">
                {analyzeImageUrl ? (
                  <img
                    src={analyzeImageUrl}
                    alt="Uploaded evidence preview"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span className="text-xs text-slate-400">No photo selected</span>
                )}
              </div>
            </div>

            <div className="lg:col-span-7 space-y-4">
              <div>
                <label
                  htmlFor="image-analysis-prompt"
                  className="text-xs font-semibold text-slate-600 block mb-1.5"
                >
                  Inspection Prompt
                </label>
                <textarea
                  id="image-analysis-prompt"
                  value={imagePrompt}
                  onChange={(e) => setImagePrompt(e.target.value)}
                  rows={3}
                  className="w-full text-sm bg-slate-50 border border-slate-200 rounded-lg p-3 focus:outline-2 focus:outline-blue-600"
                />
              </div>
              <button
                type="button"
                disabled={analyzeImageBusy || !analyzeImageBase64}
                onClick={handleRunImageAnalysis}
                className="px-4 py-2.5 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50"
              >
                {analyzeImageBusy ? 'Analyzing with Gemini 4 Neon...' : 'Analyze Image'}
              </button>

              {analyzeImageError && (
                <div role="alert" className="text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg p-3">
                  {analyzeImageError}
                </div>
              )}

              {imageAnalysis && (
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 text-sm text-slate-800 whitespace-pre-wrap leading-relaxed max-h-72 overflow-y-auto">
                  {imageAnalysis}
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Section 3: Video Analysis */}
      {section === 'analyze-video' && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="pb-4 border-b border-slate-100">
            <h2 className="font-display text-lg font-semibold text-slate-900">
              Video Content Understanding · gemini-4-neon
            </h2>
            <p className="text-xs text-slate-500">
              Upload a short video clip (under 25 MB) to extract events, timestamps, and key findings
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 space-y-3">
              <label className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-800 bg-slate-100 border border-slate-200 rounded-lg hover:bg-slate-200 cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                Upload Video Clip
                <input
                  type="file"
                  accept="video/*"
                  className="sr-only"
                  onChange={(e) => handleVideoFileUpload(e.target.files?.[0])}
                />
              </label>

              <div className="aspect-video rounded-lg border border-slate-200 bg-slate-950 overflow-hidden flex items-center justify-center">
                {analyzeVideoUrl ? (
                  <video controls src={analyzeVideoUrl} className="w-full h-full object-contain" />
                ) : (
                  <span className="text-xs text-slate-400">No video selected</span>
                )}
              </div>
            </div>

            <div className="lg:col-span-7 space-y-4">
              <div>
                <label
                  htmlFor="video-analysis-prompt"
                  className="text-xs font-semibold text-slate-600 block mb-1.5"
                >
                  Video Analysis Prompt
                </label>
                <textarea
                  id="video-analysis-prompt"
                  value={videoAnalysisPrompt}
                  onChange={(e) => setVideoAnalysisPrompt(e.target.value)}
                  rows={3}
                  className="w-full text-sm bg-slate-50 border border-slate-200 rounded-lg p-3 focus:outline-2 focus:outline-blue-600"
                />
              </div>
              <button
                type="button"
                disabled={analyzeVideoBusy || !analyzeVideoBase64}
                onClick={handleRunVideoAnalysis}
                className="px-4 py-2.5 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50"
              >
                {analyzeVideoBusy ? 'Analyzing Video...' : 'Analyze Video with Gemini 4 Neon'}
              </button>

              {analyzeVideoError && (
                <div role="alert" className="text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg p-3">
                  {analyzeVideoError}
                </div>
              )}

              {videoAnalysis && (
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 text-sm text-slate-800 whitespace-pre-wrap leading-relaxed max-h-72 overflow-y-auto">
                  {videoAnalysis}
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Section 4: Image Generation with Aspect Ratio Control */}
      {section === 'generate-image' && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="pb-4 border-b border-slate-100">
            <h2 className="font-display text-lg font-semibold text-slate-900">
              Scene Plate Synthesis · Aspect Ratio Control
            </h2>
            <p className="text-xs text-slate-500">
              Generate case artwork using gemini-nano-banana-2.1 or studio-grade gemini-3-pro-image-preview
            </p>
          </div>

          <div className="space-y-4">
            <div>
              <label
                htmlFor="img-gen-prompt"
                className="text-xs font-semibold text-slate-600 block mb-1.5"
              >
                Scene Prompt
              </label>
              <textarea
                id="img-gen-prompt"
                value={imgGenPrompt}
                onChange={(e) => setImgGenPrompt(e.target.value)}
                rows={3}
                className="w-full text-sm bg-slate-50 border border-slate-200 rounded-lg p-3 focus:outline-2 focus:outline-blue-600"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <span className="text-xs font-semibold text-slate-600 block mb-2">
                  Aspect Ratio
                </span>
                <div
                  role="group"
                  aria-label="Image aspect ratio"
                  className="flex flex-wrap gap-1.5"
                >
                  {IMAGE_ASPECT_RATIOS.map((ratio) => (
                    <button
                      key={ratio}
                      type="button"
                      onClick={() => setImgAspectRatio(ratio)}
                      className={`px-3 py-1.5 text-xs font-mono font-medium rounded-md border transition-colors ${
                        imgAspectRatio === ratio
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {ratio}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="text-xs font-semibold text-slate-600 block mb-2">
                  Image Model Tier
                </span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setImgModel('gemini-nano-banana-2.1')}
                    className={`px-3 py-2 text-xs font-medium rounded-lg border text-left ${
                      imgModel === 'gemini-nano-banana-2.1'
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div>Standard</div>
                    <div className="font-mono text-[11px] opacity-80">
                      gemini-nano-banana-2.1
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setImgModel('gemini-3-pro-image-preview')}
                    className={`px-3 py-2 text-xs font-medium rounded-lg border text-left ${
                      imgModel === 'gemini-3-pro-image-preview'
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div>Studio Quality</div>
                    <div className="font-mono text-[11px] opacity-80">
                      gemini-3-pro-image-preview
                    </div>
                  </button>
                </div>
              </div>
            </div>

            <button
              type="button"
              disabled={imgGenBusy}
              onClick={handleRunImageGeneration}
              className="px-4 py-2.5 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50"
            >
              {imgGenBusy ? 'Generating Image...' : `Generate (${imgAspectRatio})`}
            </button>

            {imgGenError && (
              <div role="alert" className="text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg p-3">
                {imgGenError}
              </div>
            )}

            {generatedImageUrl && (
              <div className="border border-slate-200 rounded-xl p-4 bg-slate-50 space-y-3">
                <div className="flex items-center justify-between text-xs text-slate-600">
                  <span className="font-mono">{generatedImageMeta}</span>
                  <a
                    href={generatedImageUrl}
                    download={`storycore-${imgAspectRatio.replace(':', 'x')}.png`}
                    className="inline-flex items-center gap-1.5 font-medium text-blue-700 hover:underline"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download
                  </a>
                </div>
                <img
                  src={generatedImageUrl}
                  alt="Generated scene asset"
                  referrerPolicy="no-referrer"
                  className="max-h-[480px] rounded-lg border border-slate-200 mx-auto object-contain"
                />
              </div>
            )}
          </div>
        </section>
      )}

      {/* Section 5: Video Generation via Interactions API */}
      {section === 'generate-video' && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="pb-4 border-b border-slate-100">
            <h2 className="font-display text-lg font-semibold text-slate-900">
              Text-to-Video Generation · gemini-omni-1.2-flash (Interactions API)
            </h2>
            <p className="text-xs text-slate-500">
              Synthesize 16:9 landscape or 9:16 portrait scene clips via ai.interactions.create
            </p>
          </div>

          <div className="space-y-4">
            <div>
              <label
                htmlFor="vid-gen-prompt"
                className="text-xs font-semibold text-slate-600 block mb-1.5"
              >
                Video Prompt
              </label>
              <textarea
                id="vid-gen-prompt"
                value={vidGenPrompt}
                onChange={(e) => setVidGenPrompt(e.target.value)}
                rows={3}
                className="w-full text-sm bg-slate-50 border border-slate-200 rounded-lg p-3 focus:outline-2 focus:outline-blue-600"
              />
            </div>

            <div>
              <span className="text-xs font-semibold text-slate-600 block mb-2">
                Video Aspect Ratio
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setVidAspectRatio('16:9')}
                  className={`px-4 py-2 text-xs font-mono font-medium rounded-lg border ${
                    vidAspectRatio === '16:9'
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  16:9 Landscape
                </button>
                <button
                  type="button"
                  onClick={() => setVidAspectRatio('9:16')}
                  className={`px-4 py-2 text-xs font-mono font-medium rounded-lg border ${
                    vidAspectRatio === '9:16'
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  9:16 Portrait
                </button>
              </div>
            </div>

            <button
              type="button"
              disabled={vidGenBusy}
              onClick={handleRunVideoGeneration}
              className="px-4 py-2.5 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50"
            >
              {vidGenBusy
                ? 'Rendering Video via Interactions API (may take ~1–2 min)...'
                : `Generate ${vidAspectRatio} Video`}
            </button>

            {vidGenError && (
              <div role="alert" className="text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg p-3">
                {vidGenError}
              </div>
            )}

            {generatedVideoUrl && (
              <div className="border border-slate-200 rounded-xl p-4 bg-slate-50 space-y-3">
                <div className="flex items-center justify-between text-xs text-slate-600">
                  <span className="font-mono">
                    gemini-omni-1.2-flash · {vidAspectRatio}
                  </span>
                  <a
                    href={generatedVideoUrl}
                    download={`storycore-${vidAspectRatio.replace(':', 'x')}.mp4`}
                    className="inline-flex items-center gap-1.5 font-medium text-blue-700 hover:underline"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download MP4
                  </a>
                </div>
                <video
                  controls
                  src={generatedVideoUrl}
                  className="max-h-[480px] rounded-lg border border-slate-200 mx-auto"
                />
              </div>
            )}
          </div>
        </section>
      )}

      {/* Model Settings Modal (LocalLLMServiceImpl FFI Worker Configuration) */}
      {settingsOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
          onClick={(ev) => {
            if (ev.target === ev.currentTarget) setSettingsOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="model-settings-title"
            data-testid="model-settings-modal"
            className="w-full max-w-2xl bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50">
              <div className="flex items-center gap-2.5">
                <Cpu className="w-4 h-4 text-blue-600" />
                <div>
                  <h2
                    id="model-settings-title"
                    className="font-display text-base font-bold text-slate-900"
                  >
                    Model Settings · Local FFI Isolate
                  </h2>
                  <p className="text-xs text-slate-500">
                    Configure local GGUF weights and context window (nCtx) via LocalLLMServiceImpl
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close Model Settings"
                onClick={() => setSettingsOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200 hover:text-slate-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-5 max-h-[80vh] overflow-y-auto">
              {/* Model Path Presets */}
              <div className="space-y-2">
                <span className="text-xs font-semibold text-slate-700 block">
                  Select Local Model Weights Path
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {LOCAL_MODEL_PRESETS.map((preset) => {
                    const active = selectedModelPath === preset.path;
                    return (
                      <button
                        key={preset.path}
                        type="button"
                        onClick={() => {
                          setSelectedModelPath(preset.path);
                          setQuantization(preset.defaultQuant);
                        }}
                        className={`p-3 rounded-lg border text-left transition-colors ${
                          active
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-800 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <div className="text-xs font-semibold">{preset.label}</div>
                        <div className="text-[11px] font-mono opacity-80 truncate mt-0.5">
                          {preset.path}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Execution Harness Selection */}
              <div className="space-y-2">
                <span className="text-xs font-semibold text-slate-700 block">
                  FFI Execution Harness &amp; Target (Any Standard + Custom)
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {(
                    [
                      { id: 'rust_cdylib', label: 'Rust FFI', detail: 'libmercurysi_llm.so' },
                      { id: 'cpp_llama_abi', label: 'C++ llama.cpp', detail: 'libllama_ffi.so' },
                      { id: 'wasm_worker', label: 'WASM Worker', detail: 'mercurysi_worker.wasm' },
                      { id: 'custom', label: 'Custom Harness', detail: 'User-defined FFI' },
                    ] as const
                  ).map((h) => {
                    const active = harnessTarget === h.id;
                    return (
                      <button
                        key={h.id}
                        type="button"
                        onClick={() => setHarnessTarget(h.id)}
                        className={`p-2.5 rounded-lg border text-left transition-colors ${
                          active
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-white text-slate-800 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <div className="text-xs font-semibold">{h.label}</div>
                        <div className="text-[10px] font-mono opacity-80 truncate">{h.detail}</div>
                      </button>
                    );
                  })}
                </div>
                {harnessTarget === 'custom' && (
                  <div className="pt-1">
                    <label
                      htmlFor="custom-harness-input"
                      className="text-[11px] font-semibold text-slate-600 block mb-1"
                    >
                      Custom Harness Name / Identifier
                    </label>
                    <input
                      id="custom-harness-input"
                      type="text"
                      value={customHarnessName}
                      onChange={(e) => setCustomHarnessName(e.target.value)}
                      placeholder="e.g. vllm_isolate_ffi or custom_cdylib"
                      className="w-full px-3 py-1.5 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg focus:outline-2 focus:outline-blue-600"
                    />
                  </div>
                )}
              </div>

              {/* Custom Path & Quantization */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label
                    htmlFor="model-path-input"
                    className="text-xs font-semibold text-slate-700 block mb-1"
                  >
                    Model Path
                  </label>
                  <input
                    id="model-path-input"
                    type="text"
                    value={selectedModelPath}
                    onChange={(e) => setSelectedModelPath(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg focus:outline-2 focus:outline-blue-600"
                  />
                </div>
                <div>
                  <label
                    htmlFor="model-quant-select"
                    className="text-xs font-semibold text-slate-700 block mb-1"
                  >
                    Quantization &amp; Threads
                  </label>
                  <div className="flex gap-1.5">
                    <select
                      id="model-quant-select"
                      value={quantization}
                      onChange={(e) =>
                        setQuantization(e.target.value as NonNullable<LocalLlmLoadOptions['quantization']>)
                      }
                      className="flex-1 px-2 py-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg"
                    >
                      <option value="Q4_K_M">Q4_K_M</option>
                      <option value="Q5_K_M">Q5_K_M</option>
                      <option value="Q8_0">Q8_0</option>
                    </select>
                    <input
                      aria-label="Worker threads"
                      type="number"
                      min={1}
                      max={16}
                      value={workerThreads}
                      onChange={(e) => setWorkerThreads(Number(e.target.value) || 1)}
                      className="w-14 px-2 py-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg text-center"
                    />
                  </div>
                </div>
              </div>

              {/* nCtx Controls */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="model-nctx-input"
                    className="text-xs font-semibold text-slate-700"
                  >
                    Context Window (nCtx tokens)
                  </label>
                  <input
                    id="model-nctx-input"
                    type="number"
                    min={128}
                    max={16384}
                    step={128}
                    value={nCtxValue}
                    onChange={(e) => setNCtxValue(Number(e.target.value))}
                    className="w-24 px-2.5 py-1 text-xs font-mono font-semibold text-right bg-slate-50 border border-slate-200 rounded-md"
                  />
                </div>
                <input
                  aria-label="nCtx slider"
                  type="range"
                  min={256}
                  max={16384}
                  step={256}
                  value={Math.min(16384, Math.max(256, nCtxValue || 256))}
                  onChange={(e) => setNCtxValue(Number(e.target.value))}
                  className="w-full accent-blue-600"
                />
                <div className="flex flex-wrap gap-1.5">
                  {NCTX_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setNCtxValue(preset)}
                      className={`px-2.5 py-1 text-xs font-mono rounded-md border ${
                        nCtxValue === preset
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      nCtx={preset}
                    </button>
                  ))}
                </div>
              </div>

              {modelSettingsError && (
                <div
                  role="alert"
                  className="text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg p-3"
                >
                  {modelSettingsError}
                </div>
              )}

              {/* Active FFI Telemetry Box */}
              <div
                data-testid="ffi-telemetry-card"
                className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 text-xs space-y-1 font-mono"
              >
                <div className="flex items-center justify-between text-slate-700">
                  <span>FFI Bridge: {llmTelemetry.ffiBridge.libraryName}</span>
                  <span>Status: {llmTelemetry.status}</span>
                </div>
                {llmTelemetry.loadedModel ? (
                  <div className="text-slate-600">
                    Loaded: {llmTelemetry.loadedModel.modelPath} · nCtx=
                    {llmTelemetry.loadedModel.contextWindow} · {llmTelemetry.loadedModel.quantization}{' '}
                    · ptr={llmTelemetry.loadedModel.nativeHandlePtrHex}
                  </div>
                ) : (
                  <div className="text-slate-500">
                    No model mounted yet. Click Apply &amp; Load Model to invoke loadModel().
                  </div>
                )}
              </div>

              {/* Quick FFI Stream Test */}
              <div className="space-y-2 border-t border-slate-100 pt-4">
                <label
                  htmlFor="ffi-test-prompt"
                  className="text-xs font-semibold text-slate-700 block"
                >
                  Offline Stream Verification Prompt
                </label>
                <div className="flex gap-2">
                  <input
                    id="ffi-test-prompt"
                    type="text"
                    value={localStreamPrompt}
                    onChange={(e) => setLocalStreamPrompt(e.target.value)}
                    className="flex-1 px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg"
                  />
                  {!localStreaming ? (
                    <button
                      type="button"
                      data-testid="test-local-stream-btn"
                      onClick={handleRunLocalStreamTest}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-slate-100 border border-slate-200 rounded-lg hover:bg-slate-200"
                    >
                      <Play className="w-3.5 h-3.5" />
                      Test Stream
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleCancelLocalStream}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-red-600 rounded-lg hover:bg-red-700"
                    >
                      <Square className="w-3.5 h-3.5" />
                      Cancel
                    </button>
                  )}
                </div>
                {localStreamOutput && (
                  <div
                    data-testid="local-stream-output"
                    className="p-2.5 text-xs font-mono text-slate-800 bg-slate-50 border border-slate-200 rounded-lg"
                  >
                    {localStreamOutput}
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 px-6 py-4 border-t border-slate-200 bg-slate-50">
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-100"
              >
                Close
              </button>
              <button
                type="button"
                data-testid="apply-model-settings-btn"
                disabled={modelLoading}
                onClick={handleApplyModelSettings}
                className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50"
              >
                {modelLoading ? 'Loading Model...' : 'Apply & Load Model'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
