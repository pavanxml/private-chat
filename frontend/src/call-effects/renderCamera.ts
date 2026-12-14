import { FaceDetector, FilesetResolver, ImageSegmenter, type Detection } from '@mediapipe/tasks-vision';
import faceModel from './models/blazeface.tflite?url';
import selfieModel from './models/selfie-segmenter.tflite?url';
import type { CameraEffects } from './options';

const simdFiles = {
  wasmLoaderPath: new URL('../../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.js', import.meta.url).href,
  wasmBinaryPath: new URL('../../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.wasm', import.meta.url).href,
};
const basicFiles = {
  wasmLoaderPath: new URL('../../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_nosimd_internal.js', import.meta.url).href,
  wasmBinaryPath: new URL('../../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_nosimd_internal.wasm', import.meta.url).href,
};

const colorFilters: Partial<Record<CameraEffects['filter'], string>> = {
  warm: 'sepia(0.35) saturate(1.4) brightness(1.08)',
  cool: 'sepia(0.38) hue-rotate(150deg) saturate(1.25) brightness(1.05)',
  vivid: 'saturate(1.65) contrast(1.1)',
  soft: 'brightness(1.18) contrast(0.86) saturate(0.85)',
  vintage: 'sepia(0.7) contrast(0.83) saturate(0.75)',
  mono: 'grayscale(1) contrast(1.1)',
};
const backgrounds: Partial<Record<CameraEffects['background'], [string, string]>> = {
  studio: ['#226756', '#102720'],
  twilight: ['#593880', '#152443'],
  ocean: ['#258ca4', '#112c52'],
  sunset: ['#e4996d', '#6a2c57'],
};
const faceFilters = new Set<CameraEffects['filter']>(['glasses', 'hearts', 'clown', 'sparkles', 'eyes', 'smile']);

function magnify(context: CanvasRenderingContext2D, video: HTMLVideoElement, x: number, y: number,
  radiusX: number, radiusY: number, scaleX: number, scaleY: number) {
  context.save();
  context.beginPath();
  context.ellipse(x, y, radiusX, radiusY, 0, 0, Math.PI * 2);
  context.clip();
  context.translate(x, y);
  context.scale(scaleX, scaleY);
  context.drawImage(video, -x, -y, context.canvas.width, context.canvas.height);
  context.restore();
}

function makeCanvas() {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Camera effects need canvas support.');
  return { canvas, context };
}

function drawFaceEffect(context: CanvasRenderingContext2D, video: HTMLVideoElement, face: Detection, filter: CameraEffects['filter']) {
  const [rightEye, leftEye, nose, mouth] = face.keypoints;
  if (!rightEye || !leftEye) return;
  const { width, height } = context.canvas;
  const rx = rightEye.x * width;
  const ry = rightEye.y * height;
  const lx = leftEye.x * width;
  const ly = leftEye.y * height;
  const distance = Math.hypot(lx - rx, ly - ry);
  if (distance < 5) return;
  if (filter === 'eyes') {
    for (const [x, y] of [[rx, ry], [lx, ly]]) {
      magnify(context, video, x, y, distance * 0.23, distance * 0.18, 1.42, 1.42);
    }
    return;
  }
  if (filter === 'smile') {
    if (mouth) magnify(context, video, mouth.x * width, mouth.y * height, distance * 0.51, distance * 0.29, 1.42, 1.15);
    return;
  }
  if (filter === 'clown') {
    if (!nose) return;
    const x = nose.x * width;
    const y = nose.y * height;
    const radius = distance * 0.19;
    const paint = context.createRadialGradient(x - radius * 0.3, y - radius * 0.3, 0, x, y, radius);
    paint.addColorStop(0, '#ffb2a9');
    paint.addColorStop(1, '#c82144');
    context.beginPath();
    context.arc(x, y, radius, 0, Math.PI * 2);
    context.fillStyle = paint;
    context.fill();
    return;
  }
  context.save();
  context.translate((rx + lx) / 2, (ry + ly) / 2);
  context.rotate(Math.atan2(ly - ry, lx - rx));
  context.scale(distance, distance);
  if (filter === 'sparkles') {
    context.fillStyle = '#ffdc80';
    for (const x of [-0.71, 0.71]) {
      context.beginPath();
      context.moveTo(x, 0.24);
      context.lineTo(x + 0.045, 0.34);
      context.lineTo(x + 0.15, 0.39);
      context.lineTo(x + 0.045, 0.44);
      context.lineTo(x, 0.55);
      context.lineTo(x - 0.045, 0.44);
      context.lineTo(x - 0.15, 0.39);
      context.lineTo(x - 0.045, 0.34);
      context.closePath();
      context.fill();
    }
    context.restore();
    return;
  }
  context.strokeStyle = '#19352d';
  context.lineWidth = 0.12;
  context.beginPath();
  context.moveTo(-0.28, 0);
  context.quadraticCurveTo(0, -0.23, 0.28, 0);
  context.stroke();
  for (const x of [-0.5, 0.5]) {
    context.beginPath();
    if (filter === 'hearts') {
      context.moveTo(x, 0.26);
      context.bezierCurveTo(x - 0.73, -0.22, x - 0.21, -0.45, x, -0.19);
      context.bezierCurveTo(x + 0.21, -0.45, x + 0.73, -0.22, x, 0.26);
      context.fillStyle = '#b42e57';
    } else {
      context.ellipse(x, 0, 0.36, 0.25, 0, 0, Math.PI * 2);
      context.fillStyle = '#193044';
    }
    context.fill();
    context.stroke();
    context.beginPath();
    context.moveTo(x - 0.23, -0.05);
    context.lineTo(x - 0.04, -0.14);
    context.strokeStyle = '#8bb6b9';
    context.lineWidth = 0.04;
    context.stroke();
    context.strokeStyle = '#19352d';
    context.lineWidth = 0.12;
  }
  context.restore();
}

export async function renderCamera(camera: MediaStreamTrack, settings: CameraEffects, signal: AbortSignal, onError: () => void) {
  const { canvas, context } = makeCanvas();
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  let output: MediaStream | undefined;
  let timer: number | undefined;
  let segmenter: ImageSegmenter | undefined;
  let detector: FaceDetector | undefined;
  let photo: ImageBitmap | undefined;
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    window.clearTimeout(timer);
    output?.getTracks().forEach((track) => track.stop());
    video.pause();
    video.srcObject = null;
    segmenter?.close();
    detector?.close();
    photo?.close();
  };

  try {
    const trackFace = faceFilters.has(settings.filter);
    const separateBackground = settings.background !== 'original';
    if (settings.background === 'photo') {
      if (!settings.photo || !['image/jpeg', 'image/png', 'image/webp'].includes(settings.photo.type)
          || settings.photo.size > 10 * 1024 * 1024) throw new Error('Choose a JPG, PNG, or WebP image up to 10 MB.');
      photo = await createImageBitmap(settings.photo);
      signal.throwIfAborted();
    }
    if (trackFace || separateBackground) {
      const fileset = await FilesetResolver.isSimdSupported() ? simdFiles : basicFiles;
      signal.throwIfAborted();
      if (separateBackground) {
        segmenter = await ImageSegmenter.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: selfieModel, delegate: 'CPU' },
          runningMode: 'VIDEO', outputCategoryMask: false, outputConfidenceMasks: true,
        });
        signal.throwIfAborted();
      }
      if (trackFace) {
        detector = await FaceDetector.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: faceModel, delegate: 'CPU' }, runningMode: 'VIDEO',
        });
        signal.throwIfAborted();
      }
    }
    video.srcObject = new MediaStream([camera]);
    const cancelPlay = () => { video.srcObject = null; };
    signal.addEventListener('abort', cancelPlay, { once: true });
    try { await video.play(); } finally { signal.removeEventListener('abort', cancelPlay); }
    signal.throwIfAborted();
    const scale = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.max(2, Math.floor(video.videoWidth * scale / 2) * 2);
    canvas.height = Math.max(2, Math.floor(video.videoHeight * scale / 2) * 2);
    const { width, height } = canvas;
    const mask = segmenter ? makeCanvas() : undefined;
    const foreground = segmenter ? makeCanvas() : undefined;
    if (foreground) {
      foreground.canvas.width = width;
      foreground.canvas.height = height;
    }
    const colors = backgrounds[settings.background];
    const backdrop = colors ? context.createRadialGradient(width * 0.23, 0, 0, width * 0.45, height * 0.25, width) : undefined;
    if (backdrop && colors) {
      const [light, dark] = colors;
      backdrop.addColorStop(0, light);
      backdrop.addColorStop(1, dark);
    }
    const filter = colorFilters[settings.filter] ?? 'none';
    if (filter !== 'none' && !('filter' in context)) throw new Error('Color filters are unavailable in this browser.');
    if (settings.background === 'blur' && !('filter' in context)) throw new Error('Background blur is unavailable in this browser.');
    let lastFrame = -1;
    let nextDetection = 0;
    let face: Detection | undefined;
    let pixels: ImageData | undefined;

    function draw() {
      const now = performance.now();
      if (video.readyState < 2 || video.currentTime === lastFrame || !camera.enabled) return;
      lastFrame = video.currentTime;
      if (now >= nextDetection) {
        segmenter?.segmentForVideo(video, now, (result) => {
          const confidence = result.confidenceMasks?.[1] ?? result.confidenceMasks?.[0];
          if (!confidence || !mask) return;
          if (!pixels) {
            mask.canvas.width = confidence.width;
            mask.canvas.height = confidence.height;
            pixels = mask.context.createImageData(confidence.width, confidence.height);
          }
          const scores = confidence.getAsFloat32Array();
          for (let i = 0; i < scores.length; i++) {
            pixels.data[i * 4 + 3] = Math.max(0, Math.min(255, (scores[i] - 0.42) * 710));
          }
          mask.context.putImageData(pixels, 0, 0);
        });
        face = detector?.detectForVideo(video, now).detections[0];
        nextDetection = now + Math.max(84, (performance.now() - now) * 3);
      }

      if (mask && foreground) {
        if (photo) {
          const fit = Math.max(width / photo.width, height / photo.height);
          const w = photo.width * fit;
          const h = photo.height * fit;
          context.drawImage(photo, (width - w) / 2, (height - h) / 2, w, h);
        } else if (backdrop) {
          context.fillStyle = backdrop;
          context.fillRect(0, 0, width, height);
        } else {
          context.filter = 'blur(14px)';
          context.drawImage(video, -18, -18, width + 36, height + 36);
          context.filter = 'none';
        }
        if (!pixels) return;
        const subject = foreground.context;
        subject.clearRect(0, 0, width, height);
        subject.filter = filter;
        subject.drawImage(video, 0, 0, width, height);
        subject.filter = 'none';
        if (face) drawFaceEffect(subject, video, face, settings.filter);
        subject.globalCompositeOperation = 'destination-in';
        subject.drawImage(mask.canvas, 0, 0, width, height);
        subject.globalCompositeOperation = 'source-over';
        context.drawImage(foreground.canvas, 0, 0);
      } else {
        context.filter = filter;
        context.drawImage(video, 0, 0, width, height);
        context.filter = 'none';
        if (face) drawFaceEffect(context, video, face, settings.filter);
      }
    }

    function tick() {
      try {
        draw();
        timer = window.setTimeout(tick, 42);
      } catch {
        stop();
        onError();
      }
    }
    draw();
    output = canvas.captureStream(24);
    const [track] = output.getVideoTracks();
    track.enabled = camera.enabled;
    timer = window.setTimeout(tick, 42);
    return { track, stream: output, stop };
  } catch (error) {
    stop();
    throw error;
  }
}
