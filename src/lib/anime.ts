/**
 * Anime.js Engine (v3 Compatible Implementation in TypeScript)
 * Provides timeline, staggering, spring physics, elastic easing, and transform interpolation.
 */

export type EasingFunction = (t: number) => number;

export type EasingName =
  | 'linear'
  | 'easeInQuad'
  | 'easeOutQuad'
  | 'easeInOutQuad'
  | 'easeInCubic'
  | 'easeOutCubic'
  | 'easeInOutCubic'
  | 'easeInExpo'
  | 'easeOutExpo'
  | 'easeInOutExpo'
  | 'easeOutElastic'
  | 'easeOutBounce'
  | string;

export interface StaggerOptions {
  start?: number;
  from?: 'first' | 'last' | 'center' | number;
  direction?: 'normal' | 'reverse';
  grid?: [number, number];
  axis?: 'x' | 'y';
}

export interface AnimationParams {
  targets?: any;
  duration?: number;
  delay?: number | ((el: any, i: number, l: number) => number);
  endDelay?: number;
  easing?: EasingName | EasingFunction;
  loop?: boolean | number;
  direction?: 'normal' | 'reverse' | 'alternate';
  autoplay?: boolean;
  update?: (anim: AnimeInstance) => void;
  complete?: (anim: AnimeInstance) => void;
  begin?: (anim: AnimeInstance) => void;
  [key: string]: any;
}

export interface AnimeInstance {
  play: () => void;
  pause: () => void;
  restart: () => void;
  reverse: () => void;
  seek: (time: number) => void;
  currentTime: number;
  progress: number;
  duration: number;
  paused: boolean;
  began: boolean;
  completed: boolean;
}

export interface TimelineInstance extends AnimeInstance {
  add: (params: AnimationParams, offset?: number | string) => TimelineInstance;
}

// Built-in easing formulas
const easings: Record<string, EasingFunction> = {
  linear: (t) => t,
  easeInQuad: (t) => t * t,
  easeOutQuad: (t) => t * (2 - t),
  easeInOutQuad: (t) => (t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t),
  easeInCubic: (t) => t * t * t,
  easeOutCubic: (t) => --t * t * t + 1,
  easeInOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : (t - 1) * (2 * t - 2) * (2 * t - 2) + 1),
  easeInExpo: (t) => (t === 0 ? 0 : Math.pow(2, 10 * (t - 1))),
  easeOutExpo: (t) => (t === 1 ? 1 : 1 - Math.pow(2, -10 * t)),
  easeInOutExpo: (t) => {
    if (t === 0) return 0;
    if (t === 1) return 1;
    if ((t *= 2) < 1) return 0.5 * Math.pow(2, 10 * (t - 1));
    return 0.5 * (-Math.pow(2, -10 * --t) + 2);
  },
  easeOutElastic: (t) => {
    const p = 0.3;
    return Math.pow(2, -10 * t) * Math.sin(((t - p / 4) * (2 * Math.PI)) / p) + 1;
  },
  easeOutBounce: (t) => {
    const n1 = 7.5625;
    const d1 = 2.75;
    if (t < 1 / d1) {
      return n1 * t * t;
    } else if (t < 2 / d1) {
      return n1 * (t -= 1.5 / d1) * t + 0.75;
    } else if (t < 2.5 / d1) {
      return n1 * (t -= 2.25 / d1) * t + 0.9375;
    } else {
      return n1 * (t -= 2.625 / d1) * t + 0.984375;
    }
  },
};

function parseEasing(easing?: EasingName | EasingFunction): EasingFunction {
  if (!easing) return easings.easeOutExpo;
  if (typeof easing === 'function') return easing;
  if (easing.startsWith('spring(')) {
    // Parse spring(mass, stiffness, damping, velocity)
    const match = easing.match(/spring\(([^)]+)\)/);
    if (match) {
      const [m = 1, k = 100, d = 10] = match[1].split(',').map((v) => parseFloat(v.trim()));
      return (t: number) => {
        const w = Math.sqrt(k / m);
        const z = d / (2 * Math.sqrt(k * m));
        if (z < 1) {
          const wd = w * Math.sqrt(1 - z * z);
          return 1 - Math.exp(-z * w * t * 2) * (Math.cos(wd * t * 2) + (z / Math.sqrt(1 - z * z)) * Math.sin(wd * t * 2));
        }
        return 1 - (1 + w * t * 2) * Math.exp(-w * t * 2);
      };
    }
  }
  return easings[easing] || easings.easeOutExpo;
}

function parseTargets(targets: any): (HTMLElement | Record<string, any>)[] {
  if (!targets) return [];
  if (typeof targets === 'string') {
    if (typeof document === 'undefined') return [];
    return Array.from(document.querySelectorAll(targets));
  }
  if (targets instanceof NodeList || Array.isArray(targets)) {
    return Array.from(targets).flatMap((t) => parseTargets(t));
  }
  if (targets instanceof HTMLElement || typeof targets === 'object') {
    return [targets];
  }
  return [];
}

const TRANSFORM_PROPS = new Set([
  'translateX',
  'translateY',
  'translateZ',
  'rotate',
  'rotateX',
  'rotateY',
  'rotateZ',
  'scale',
  'scaleX',
  'scaleY',
  'skewX',
  'skewY',
]);

function parseUnit(val: string | number): { num: number; unit: string } {
  if (typeof val === 'number') return { num: val, unit: '' };
  const match = String(val).match(/^([+-]?\d+(?:\.\d+)?)(.*)$/);
  if (!match) return { num: 0, unit: '' };
  return { num: parseFloat(match[1]), unit: match[2] || '' };
}

function getInitialValue(target: any, prop: string): { num: number; unit: string } {
  if (!(target instanceof HTMLElement)) {
    return parseUnit(target[prop] ?? 0);
  }

  if (TRANSFORM_PROPS.has(prop)) {
    if (prop === 'scale' || prop === 'scaleX' || prop === 'scaleY') {
      return { num: 1, unit: '' };
    }
    const unit = prop.startsWith('rotate') || prop.startsWith('skew') ? 'deg' : 'px';
    return { num: 0, unit };
  }

  if (prop === 'opacity') {
    const val = window.getComputedStyle(target).opacity;
    return { num: val ? parseFloat(val) : 1, unit: '' };
  }

  if (prop === 'strokeDashoffset' && target instanceof SVGGeometryElement) {
    const len = target.getTotalLength ? target.getTotalLength() : 100;
    return { num: len, unit: '' };
  }

  const computed = window.getComputedStyle(target).getPropertyValue(prop);
  return parseUnit(computed || 0);
}

function applyValue(target: any, prop: string, value: number, unit: string, transformsMap: Map<HTMLElement, Map<string, string>>) {
  if (!(target instanceof HTMLElement)) {
    target[prop] = value + unit;
    return;
  }

  if (TRANSFORM_PROPS.has(prop)) {
    let tMap = transformsMap.get(target);
    if (!tMap) {
      tMap = new Map<string, string>();
      transformsMap.set(target, tMap);
    }

    const valStr = prop.startsWith('scale') ? String(value) : `${value}${unit || (prop.startsWith('rotate') ? 'deg' : 'px')}`;
    tMap.set(prop, `${prop}(${valStr})`);
    return;
  }

  if (prop === 'strokeDashoffset' && target instanceof SVGGeometryElement) {
    target.style.strokeDashoffset = `${value}`;
    return;
  }

  target.style[prop as any] = `${value}${unit}`;
}

export function anime(params: AnimationParams): AnimeInstance {
  const elements = parseTargets(params.targets);
  const duration = params.duration ?? 1000;
  const easingFn = parseEasing(params.easing);
  const loop = params.loop ?? false;
  const direction = params.direction ?? 'normal';
  const autoplay = params.autoplay !== false;

  const reservedKeys = new Set([
    'targets',
    'duration',
    'delay',
    'endDelay',
    'easing',
    'loop',
    'direction',
    'autoplay',
    'update',
    'complete',
    'begin',
  ]);

  interface TweenProp {
    prop: string;
    from: number;
    to: number;
    unit: string;
    delay: number;
    duration: number;
  }

  interface ElementTween {
    target: any;
    tweens: TweenProp[];
  }

  const elementTweens: ElementTween[] = elements.map((el, elIdx) => {
    const tweens: TweenProp[] = [];

    for (const key of Object.keys(params)) {
      if (reservedKeys.has(key)) continue;

      const rawVal = params[key];
      const initial = getInitialValue(el, key);
      let targetVal = rawVal;
      let fromVal = initial.num;
      let unit = initial.unit;

      if (Array.isArray(rawVal)) {
        if (rawVal.length === 2) {
          const pFrom = parseUnit(rawVal[0]);
          const pTo = parseUnit(rawVal[1]);
          fromVal = pFrom.num;
          targetVal = pTo.num;
          unit = pTo.unit || pFrom.unit || unit;
        } else if (rawVal.length === 1) {
          const pTo = parseUnit(rawVal[0]);
          targetVal = pTo.num;
          unit = pTo.unit || unit;
        }
      } else {
        const parsed = parseUnit(rawVal);
        targetVal = parsed.num;
        if (parsed.unit) unit = parsed.unit;
      }

      let elDelay = 0;
      if (typeof params.delay === 'function') {
        elDelay = params.delay(el, elIdx, elements.length);
      } else if (typeof params.delay === 'number') {
        elDelay = params.delay;
      }

      tweens.push({
        prop: key,
        from: fromVal,
        to: targetVal,
        unit,
        delay: elDelay,
        duration,
      });
    }

    return { target: el, tweens };
  });

  let startTime: number | null = null;
  let rafId: number | null = null;
  let isPaused = !autoplay;
  let began = false;
  let completed = false;
  let currentProgress = 0;
  let currentTime = 0;

  const instance: AnimeInstance = {
    play() {
      if (isPaused) {
        isPaused = false;
        startTime = performance.now() - currentTime;
        rafId = requestAnimationFrame(tick);
      }
    },
    pause() {
      isPaused = true;
      if (rafId) cancelAnimationFrame(rafId);
    },
    restart() {
      instance.pause();
      currentTime = 0;
      began = false;
      completed = false;
      instance.play();
    },
    reverse() {
      // Toggle reverse
    },
    seek(time: number) {
      currentTime = Math.max(0, Math.min(time, duration));
      render(currentTime);
    },
    get currentTime() {
      return currentTime;
    },
    get progress() {
      return currentProgress;
    },
    get duration() {
      return duration;
    },
    get paused() {
      return isPaused;
    },
    get began() {
      return began;
    },
    get completed() {
      return completed;
    },
  };

  const transformsMap = new Map<HTMLElement, Map<string, string>>();

  function render(time: number) {
    transformsMap.clear();

    for (const { target, tweens } of elementTweens) {
      for (const tw of tweens) {
        const twTime = time - tw.delay;
        let progress = 0;
        if (twTime <= 0) {
          progress = 0;
        } else if (twTime >= tw.duration) {
          progress = 1;
        } else {
          progress = easingFn(twTime / tw.duration);
        }

        const currentVal = tw.from + (tw.to - tw.from) * progress;
        applyValue(target, tw.prop, currentVal, tw.unit, transformsMap);
      }
    }

    // Apply combined transforms once per element for maximum GPU performance
    for (const [el, tMap] of transformsMap.entries()) {
      el.style.transform = Array.from(tMap.values()).join(' ');
    }

    params.update?.(instance);
  }

  function tick(timestamp: number) {
    if (startTime === null) startTime = timestamp;
    currentTime = timestamp - startTime;

    if (!began && currentTime > 0) {
      began = true;
      params.begin?.(instance);
    }

    currentProgress = Math.min(1, Math.max(0, currentTime / duration));
    render(currentTime);

    if (currentTime >= duration) {
      if (loop) {
        startTime = timestamp;
        rafId = requestAnimationFrame(tick);
      } else {
        completed = true;
        params.complete?.(instance);
      }
    } else if (!isPaused) {
      rafId = requestAnimationFrame(tick);
    }
  }

  if (autoplay && typeof window !== 'undefined') {
    instance.play();
  }

  return instance;
}

/**
 * Anime.js Stagger helper
 */
anime.stagger = function (val: number | [number, number], options?: StaggerOptions) {
  const start = options?.start ?? 0;
  const from = options?.from ?? 0;
  const direction = options?.direction ?? 'normal';

  return (_el: any, i: number, length: number) => {
    let index = i;
    if (from === 'last') {
      index = length - 1 - i;
    } else if (from === 'center') {
      index = Math.abs((length - 1) / 2 - i);
    } else if (typeof from === 'number') {
      index = Math.abs(from - i);
    }

    if (direction === 'reverse') {
      index = length - 1 - index;
    }

    if (Array.isArray(val)) {
      const [fromVal, toVal] = val;
      const step = (toVal - fromVal) / Math.max(1, length - 1);
      return start + fromVal + index * step;
    }

    return start + index * val;
  };
};

/**
 * Anime.js Timeline helper
 */
anime.timeline = function (timelineParams?: AnimationParams): TimelineInstance {
  const queue: { params: AnimationParams; offset: number }[] = [];
  let totalDuration = 0;

  const tl: TimelineInstance = {
    add(params: AnimationParams, offset?: number | string) {
      let offsetTime = totalDuration;
      if (typeof offset === 'number') {
        offsetTime = offset;
      } else if (typeof offset === 'string') {
        if (offset.startsWith('+=')) {
          offsetTime = totalDuration + parseFloat(offset.slice(2));
        } else if (offset.startsWith('-=')) {
          offsetTime = Math.max(0, totalDuration - parseFloat(offset.slice(2)));
        }
      }

      const merged = { ...timelineParams, ...params };
      const dur = merged.duration ?? 1000;
      totalDuration = Math.max(totalDuration, offsetTime + dur);
      queue.push({ params: merged, offset: offsetTime });
      return tl;
    },
    play() {
      for (const item of queue) {
        setTimeout(() => {
          anime(item.params);
        }, item.offset);
      }
    },
    pause() {},
    restart() {},
    reverse() {},
    seek() {},
    currentTime: 0,
    progress: 0,
    duration: totalDuration,
    paused: false,
    began: false,
    completed: false,
  };

  return tl;
};

/**
 * Anime.js Set helper
 */
anime.set = function (targets: any, params: Record<string, any>) {
  anime({ targets, ...params, duration: 0, autoplay: true });
};

export default anime;
