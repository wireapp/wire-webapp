/*
 * Wire
 * Copyright (C) 2025 Wire Swiss GmbH
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program. If not, see http://www.gnu.org/licenses/.
 *
 */

import type {FireAndForgetInvoker} from '@enormora/fire-and-forget';
import {isNan, isNullOrUndefined} from '@sindresorhus/is';

import {type CapabilityInfo, type EffectMode, type Metrics, Mode} from './backgroundEffectsWorkerTypes';
import {detectCapabilities} from './helper/capability';
import {PerformanceSample} from './helper/samples';
import {
  defaultOpts,
  ProcessVideoTrackOptions,
  SELFIE_MULTICLASS_MODEL_PATH,
  SELFIE_SEGMENTER_MODEL_PATH,
  WorkerBackgroundSource,
  WorkerProcessVideoTrackOptions,
} from './pipe/options';
import {TrackProcessor} from './pipe/processor';
import {runSegmenter, updateSegmenterOptions} from './pipe/segmenter';
import {
  getBestMatchingQualityTier,
  QualityMode,
  QualityTier,
  Resolution,
  resolutionIsGreaterThanOrEqualTo,
  TIER_DEFINITIONS,
} from './quality/definitions';
import {QUALITY_TIERS, QualityController} from './quality/qualityController';
import {qualityTierFromModel} from './qualityTierMapping';

import type {Logger} from '../../../logger/logger';
import {getLogger} from '../../../util/logger';
import {backgroundEffectsStore} from '../useBackgroundEffectsStore';
import {BackgroundSource} from '../videoBackgroundEffects';

// Blur strength (0–1) maps to Gaussian sigma in pixel units for the shader.
// The shader's blur radius is 30 px, so a sigma in the ~10–20 px range gives
// visually useful blur.  Multiply by this factor to get from the 0–1 range.
const BLUR_SIGMA_SCALE = 15;
const DEFAULT_FRAME_RATE = 15;
const MAX_WIDTH = 256;
const MAX_HEIGHT = 144;

export class BackgroundEffectsController {
  private readonly logger: Logger;

  private inputTrack: MediaStreamTrack | null = null;

  private worker: Worker | null = null;
  private options: ProcessVideoTrackOptions = defaultOpts;

  private onMetrics: ((metrics: Metrics) => void) | null = null;

  private readonly capabilityInfo: CapabilityInfo = {
    offscreenCanvas: false,
    worker: false,
    webgl2: false,
    requestVideoFrameCallback: false,
  };

  // adaptive quality mode settings:
  private qualityController: QualityController | null = null;
  private qualitySampleQueue = Promise.resolve();
  private maxResolution: Resolution = TIER_DEFINITIONS.fhd.resolution;
  private maxQualityTier: QualityTier = 'fhd';
  // the manually set mode. if set to auto, then adaptive quality mode is activated
  private qualityMode: QualityMode = 'auto';
  private activeQualityTier: QualityTier = 'fhd';
  private requestedModelPath: string = SELFIE_MULTICLASS_MODEL_PATH;
  private refcount = 0;

  /**
   * Creates a new background effects controller.
   *
   * Initializes the logger. All other components are initialized when start() is called.
   */
  constructor(private readonly fireAndForgetInvoker: FireAndForgetInvoker) {
    this.logger = getLogger('BackgroundEffectsController');
    this.capabilityInfo = detectCapabilities();
  }

  public async start(inputTrack: MediaStreamTrack, options: ProcessVideoTrackOptions): Promise<MediaStreamTrack> {
    this.refcount++;
    const resolved = await resolveOptions(options);

    this.options = withoutBitmap(resolved);
    this.requestedModelPath = resolved.modelPath;
    backgroundEffectsStore.getState().setModel(this.requestedModelPath);
    backgroundEffectsStore
      .getState()
      .setEffectiveQualityTier(qualityTierFromModel(this.requestedModelPath, this.options.enhancePerformance));
    this.onMetrics = options.onMetrics;

    const trackCapabilities = inputTrack.getCapabilities();
    const trackSettings = inputTrack.getSettings();
    const trackConstraints = inputTrack.getConstraints();
    let {width, height, frameRate} = trackSettings;
    if (isNullOrUndefined(width) || width === 0 || isNan(width)) {
      width = TIER_DEFINITIONS[QUALITY_TIERS.HD].resolution.width;
    }
    if (isNullOrUndefined(height) || height === 0 || isNan(height)) {
      height = TIER_DEFINITIONS[QUALITY_TIERS.HD].resolution.height;
    }
    if (isNullOrUndefined(frameRate) || frameRate === 0 || isNan(frameRate)) {
      frameRate = DEFAULT_FRAME_RATE;
    }
    this.maxResolution = {width, height};
    this.maxQualityTier = getBestMatchingQualityTier(this.maxResolution).tier;
    this.qualityController = new QualityController(frameRate, this.maxQualityTier);

    this.inputTrack = inputTrack;
    this.logger.info(`start: ${width}x${height} ${frameRate}fps`, {
      trackCapabilities,
      trackSettings,
      trackConstraints,
    });

    const {readable} = new TrackProcessor({track: inputTrack});

    const canvas = document.createElement('canvas');
    canvas.width = MAX_WIDTH;
    canvas.height = MAX_HEIGHT;
    const outputTrack = canvas.captureStream(frameRate).getVideoTracks()[0];
    const offscreen = canvas.transferControlToOffscreen();

    const outputTrackStop = outputTrack.stop.bind(outputTrack);
    let onWorkerMessage: ({data}: MessageEvent) => void = () => {
      return null;
    };

    if (resolved.useWorker) {
      if (this.worker === null) {
        this.worker = new Worker(/* webpackChunkName: "worker" */ new URL('./pipe/worker', import.meta.url));
      }
      const {options: workerOptions, transferables} = getWorkerOptions(resolved);

      transferables.push(offscreen, readable);

      this.worker.postMessage(
        {name: 'runSegmenter', canvas: offscreen, readable, options: workerOptions},
        transferables,
      );
      onWorkerMessage = ({data}: MessageEvent) => {
        const {name} = data as {name: string};
        if (name === 'stats' && !isNullOrUndefined(this.onMetrics)) {
          const {stats} = data as {stats: Metrics};
          this.onMetrics(stats);
        }

        if (name === 'performanceSample' && this.qualityController !== null) {
          const {sample, mode} = data as {sample: PerformanceSample; mode: Mode};
          this.enqueuePerformanceSample(sample, mode);
        }

        if (name === 'error' && this.qualityController !== null) {
          const {reason, message} = data as {reason: string; message: string};
          this.logger.error(`error received, reason: ${reason}, message: ${message}`);
        }
      };

      this.worker.addEventListener('message', onWorkerMessage);
    } else {
      const {options: workerOptions} = getWorkerOptions(resolved);
      await runSegmenter({
        canvas: offscreen,
        readable,
        workerOptions,
        fireAndForgetInvoker: this.fireAndForgetInvoker,
        onMetrics: stats => {
          return this.onMetrics?.(stats);
        },
        onPerformanceSample: (sample: PerformanceSample, mode: Mode) => {
          this.enqueuePerformanceSample(sample, mode);
        },
      });
    }

    outputTrack.stop = () => {
      this.logger.info('start: outputTrack stop');
      outputTrackStop();

      this.worker?.removeEventListener('message', onWorkerMessage);

      this.refcount--;
      if (this.refcount === 0 || isNan(this.refcount)) {
        if (this.worker !== null) {
          this.worker.terminate();
          this.worker = null;
        }
      }
    };

    outputTrack.getCapabilities = () => {
      return trackCapabilities;
    };
    outputTrack.getSettings = () => {
      return trackSettings;
    };
    outputTrack.getConstraints = () => {
      return trackConstraints;
    };
    inputTrack.addEventListener('ended', () => {
      return outputTrack.stop();
    });

    return outputTrack;
  }

  public setMode(mode: EffectMode): void {
    this.logger.info('Background effects mode', {mode});
    const renderFlags = modeToRenderFlags(mode, this.options.blurStrength, this.options.bgBlurRadius);
    this.options = {...this.options, mode, ...renderFlags};
    this.pushOptionsUpdate();
  }

  public setBlurStrength(value: number): void {
    this.options = {
      ...this.options,
      blurStrength: value,
      // Only raise bgBlur when in blur mode; virtual/passthrough use bgBlur=0.
      bgBlur: this.options.mode === 'blur' ? blurStrengthToBgBlur(value) : this.options.bgBlur,
    };
    this.pushOptionsUpdate();
  }

  public async setBackgroundSource(source: BackgroundSource): Promise<void> {
    const {media, url} = source;

    if (media instanceof HTMLImageElement) {
      await createImageBitmap(media)
        .then(bitmap => {
          return this.applyImageBitmap(bitmap, url);
        })
        .catch((error: unknown) => {
          return this.logger.warn('Failed to set background image', {error});
        });
      return;
    }

    if (media instanceof ImageBitmap) {
      this.applyImageBitmap(media, url);
    }
  }

  public async setQuality(quality: QualityMode): Promise<void> {
    this.logger.info('setQuality', {quality});

    this.qualityMode = quality;

    if (quality === 'auto') {
      const tier = this.qualityController?.getCurrentTier() ?? this.maxQualityTier;
      await this.applyQualityTier(tier);
      return;
    }

    this.qualityController?.setTier(quality);
    await this.applyQualityTier(quality);
  }

  private async applyQualityTier(quality: QualityTier): Promise<void> {
    const appliedTier = await this.changeResolution(quality);

    this.activeQualityTier = appliedTier;

    this.options = {...this.options, quality: appliedTier};

    this.pushOptionsUpdate();
  }

  public getQuality(): QualityMode {
    return this.options.quality;
  }

  public isProcessing(): boolean {
    return this.refcount > 0;
  }

  public getCapabilityInfo(): CapabilityInfo {
    return this.capabilityInfo;
  }

  public setMaxQualityTier(quality: QualityTier): void {
    this.maxQualityTier = quality;
  }

  public getMaxQualityTier(): QualityTier {
    return this.maxQualityTier;
  }

  public setModelPath(path: string): void {
    this.requestedModelPath = path;
    this.options = {...this.options, modelPath: path};
    this.pushOptionsUpdate();
  }

  public setEnhancePerformance(enable: boolean): void {
    this.options = {...this.options, enhancePerformance: enable};
    this.pushOptionsUpdate();
  }

  private applyImageBitmap(bitmap: ImageBitmap, url: string): void {
    const workerSource: WorkerBackgroundSource = {type: 'image', media: bitmap, url};
    // Record the url without the bitmap so the options object remains serialisable.
    this.options = {...this.options, backgroundSource: {type: 'image', url}};
    this.pushOptionsUpdate(workerSource, [bitmap]);
  }

  /**
   * Sends the current options to the worker (or updates globalOptions directly
   * for the non-worker path).  An optional pre-built WorkerBackgroundSource with
   * its transferable ImageBitmap can be supplied for setBackgroundSource calls.
   */
  private pushOptionsUpdate(workerSource?: WorkerBackgroundSource, transferables: Transferable[] = []): void {
    if (this.refcount === 0 || isNan(this.refcount)) {
      return;
    }

    const isLowQualityTier = !TIER_DEFINITIONS[this.activeQualityTier].isHighQuality;

    const effectiveModelPath =
      isLowQualityTier && this.requestedModelPath === SELFIE_MULTICLASS_MODEL_PATH
        ? SELFIE_SEGMENTER_MODEL_PATH
        : this.requestedModelPath;

    this.options.modelPath = effectiveModelPath;

    backgroundEffectsStore.getState().setModel(effectiveModelPath);
    backgroundEffectsStore
      .getState()
      .setEffectiveQualityTier(qualityTierFromModel(effectiveModelPath, this.options.enhancePerformance));

    const {options: workerOptions} = getWorkerOptions(this.options);
    const finalOptions: WorkerProcessVideoTrackOptions = !isNullOrUndefined(workerSource)
      ? {...workerOptions, backgroundSource: workerSource}
      : workerOptions;

    if (this.options.useWorker && !isNullOrUndefined(this.worker)) {
      this.worker.postMessage({name: 'options', options: finalOptions}, transferables);
    } else {
      updateSegmenterOptions(finalOptions);
    }
  }

  private async changeResolution(quality: QualityTier): Promise<QualityTier> {
    if (isNullOrUndefined(this.inputTrack)) {
      return quality;
    }

    const mediaConstraints = this.inputTrack.getConstraints();

    let newResolution: Resolution;
    let newQualityTier: QualityTier;

    if (quality === 'bypass') {
      newResolution = this.maxResolution;
      newQualityTier = quality;
    } else {
      const requestedResolution = TIER_DEFINITIONS[quality].resolution;

      if (this.maxResolution === null || resolutionIsGreaterThanOrEqualTo(this.maxResolution, requestedResolution)) {
        newResolution = requestedResolution;
        newQualityTier = quality;
      } else {
        newResolution = this.maxResolution;
        newQualityTier = this.maxQualityTier;
      }
    }

    mediaConstraints.width = {ideal: newResolution.width};
    mediaConstraints.height = {ideal: newResolution.height};

    try {
      await this.inputTrack.applyConstraints(mediaConstraints);
      return newQualityTier;
    } catch (error: unknown) {
      this.logger.warn('Failed to change resolution', {error});
      return this.maxQualityTier;
    }
  }

  private enqueuePerformanceSample(sample: PerformanceSample, mode: Mode): void {
    this.qualitySampleQueue = this.qualitySampleQueue
      .then(() => {
        return this.onPerformanceSample(sample, mode);
      })
      .catch((error: unknown) => {
        this.logger?.error?.('onPerformanceSample failed', {error});
      });
  }

  private async onPerformanceSample(sample: PerformanceSample, mode: Mode): Promise<void> {
    if (this.qualityController === null) {
      this.logger.warn('onPerformanceSample: qualityController is null');
      return;
    }

    if (this.qualityMode !== 'auto') {
      return;
    }

    const currentQualityTier = this.qualityController.getCurrentTier();
    const tier = this.qualityController.update(sample, mode);

    if (tier.tier === currentQualityTier) {
      return;
    }

    this.logger.info(`onPerformanceSample: qualityController.update from: ${currentQualityTier} to ${tier.tier}`);
    await this.applyQualityTier(tier.tier);
  }
}

// ---------------------------------------------------------------------------
// Module-level pure helpers
// ---------------------------------------------------------------------------

const blurStrengthToBgBlur = (strength: number): number => {
  return Math.max(strength * BLUR_SIGMA_SCALE, 1);
};

const modeToRenderFlags = (
  mode: EffectMode,
  blurStrength: number,
  bgBlurRadius: number,
): Pick<ProcessVideoTrackOptions, 'enabled' | 'bgBlur' | 'bgBlurRadius'> => {
  switch (mode) {
    case 'blur':
      return {enabled: true, bgBlur: blurStrengthToBgBlur(blurStrength), bgBlurRadius};
    case 'virtual':
      return {enabled: true, bgBlur: 0, bgBlurRadius};
    case 'passthrough':
    default:
      return {enabled: false, bgBlur: 0, bgBlurRadius};
  }
};

const withoutBitmap = (options: ProcessVideoTrackOptions): ProcessVideoTrackOptions => {
  if (!(options.backgroundSource?.media instanceof ImageBitmap)) {
    return options;
  }
  return {
    ...options,
    backgroundSource: {type: options.backgroundSource.type, url: options.backgroundSource.url},
  };
};

const resolveOptions = async (options: ProcessVideoTrackOptions): Promise<ProcessVideoTrackOptions> => {
  const renderFlags = modeToRenderFlags(options.mode ?? 'blur', options.blurStrength, options.bgBlurRadius);
  const resolved = {...options, ...renderFlags};

  if (resolved.backgroundSource?.media instanceof HTMLImageElement) {
    const bitmap = await createImageBitmap(resolved.backgroundSource.media);
    resolved.backgroundSource = {
      type: resolved.backgroundSource.type,
      media: bitmap,
      url: resolved.backgroundSource.url,
    };
  }

  return resolved;
};

const getWorkerOptions = (
  options: ProcessVideoTrackOptions,
): {options: WorkerProcessVideoTrackOptions; transferables: Transferable[]} => {
  const transferables: Transferable[] = [];
  let workerBackgroundSource: WorkerBackgroundSource | null = null;

  if (!isNullOrUndefined(options.backgroundSource)) {
    const {type, media, url} = options.backgroundSource;
    workerBackgroundSource = {type, media: undefined, url};

    if (media instanceof ImageBitmap) {
      workerBackgroundSource.media = media;
      transferables.push(media);
    }
  }

  const workerOptions: WorkerProcessVideoTrackOptions = {
    wasmLoaderPath: options.wasmLoaderPath,
    wasmBinaryPath: options.wasmBinaryPath,
    modelPath: options.modelPath,
    useWorker: options.useWorker,
    mode: options.mode,
    blurStrength: options.blurStrength,
    enabled: options.enabled,
    quality: options.quality,
    enhancePerformance: options.enhancePerformance,
    borderSmooth: options.borderSmooth,
    smoothing: options.smoothing,
    smoothstepMin: options.smoothstepMin,
    smoothstepMax: options.smoothstepMax,
    bgBlur: options.bgBlur,
    bgBlurRadius: options.bgBlurRadius,
    enableFilters: options.enableFilters,
    blur: options.blur,
    brightness: options.brightness,
    contrast: options.contrast,
    gamma: options.gamma,
    backgroundSource: workerBackgroundSource,
  };

  return {options: workerOptions, transferables: transferables};
};
