'use client';

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Play, Pause, RotateCcw, Volume2, VolumeX, Sparkles, Film, ArrowRight } from 'lucide-react';
import { FEATURED_BOOKS } from '@/data/featuredBooks';
import { BookItem } from '@/types/book';
import { playPageFlipSound } from './sound';
import { useOnScreen, useReducedMotion } from '@/lib/ui-hooks';
import { proceduralCover } from '@/lib/uniqueCover';

/**
 * Deterministic Remotion Spring Physics Solver
 * Follows Remotion v4's exact mathematical underdamped harmonic oscillator.
 */
function remotionSpring({
  frame,
  fps = 30,
  config = { damping: 12, mass: 0.6, stiffness: 100 },
}: {
  frame: number;
  fps?: number;
  config?: { damping?: number; mass?: number; stiffness?: number };
}) {
  const { damping = 12, mass = 0.6, stiffness = 100 } = config;
  const t = Math.max(0, frame) / fps;
  const omega0 = Math.sqrt(stiffness / mass);
  const zeta = damping / (2 * Math.sqrt(stiffness * mass));

  if (zeta < 1) {
    const omegaD = omega0 * Math.sqrt(1 - zeta * zeta);
    const decay = Math.exp(-zeta * omega0 * t);
    return 1 - decay * (Math.cos(omegaD * t) + (zeta / Math.sqrt(1 - zeta * zeta)) * Math.sin(omegaD * t));
  }
  return 1 - (1 + omega0 * t) * Math.exp(-omega0 * t);
}

/**
 * Deterministic Remotion Interpolation with Extrapolation Clamping
 */
function remotionInterpolate(
  frame: number,
  inputRange: [number, number],
  outputRange: [number, number],
  options?: { extrapolateLeft?: 'clamp' | 'extend'; extrapolateRight?: 'clamp' | 'extend'; easeOutExpo?: boolean }
) {
  const [inMin, inMax] = inputRange;
  const [outMin, outMax] = outputRange;
  let t = (frame - inMin) / (inMax - inMin);

  if (options?.extrapolateLeft !== 'extend' && t < 0) t = 0;
  if (options?.extrapolateRight !== 'extend' && t > 1) t = 1;

  if (options?.easeOutExpo) {
    t = t === 1 ? 1 : 1 - Math.pow(2, -10 * t);
  }

  return outMin + t * (outMax - outMin);
}

interface KineticBookTrailerProps {
  onOpenSample?: (book: BookItem) => void;
}

export function KineticBookTrailer({ onOpenSample }: KineticBookTrailerProps) {
  const [frame, setFrame] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [speed, setSpeed] = useState<number>(1);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const animFrameRef = useRef<number | null>(null);
  const lastTimeRef = useRef<number | null>(null);
  const sectionRef = useRef<HTMLElement>(null);

  // Only burn frames while the trailer is actually visible in the viewport,
  // the tab is frontmost, and the visitor hasn't asked for reduced motion
  // (reduced motion still allows an explicit manual play).
  const inView = useOnScreen(sectionRef, '100px');
  const [tabVisible, setTabVisible] = useState(true);
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    const onVisibility = () => setTabVisible(!document.hidden);
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  useEffect(() => {
    if (!reducedMotion) return;
    const raf = requestAnimationFrame(() => setIsPlaying(false));
    return () => cancelAnimationFrame(raf);
  }, [reducedMotion]);

  const playbackActive = isPlaying && inView && tabVisible;

  const fps = 30;
  const durationInFrames = 360; // 12 seconds total at 30 fps

  // Pin scenes to featured-book IDs (not array indexes) so reordering
  // REAL_CURATED_BOOKS can never silently change the trailer's lineup.
  const scenes = useMemo(
    () => [
      {
        id: 'scene-1',
        bookId: 'ol-dune',
        startFrame: 0,
        endFrame: 120,
        title: 'Dune',
        author: 'Frank Herbert',
        genre: 'Epic Sci-Fi Classic',
        accentColor: '#f59e0b',
        quote: ['A beginning is the time', 'for taking the most delicate care', 'that the balances are correct.'],
        subtext: 'The desert world of Arrakis where spice is destiny.',
      },
      {
        id: 'scene-2',
        bookId: 'ol-1984',
        startFrame: 120,
        endFrame: 240,
        title: '1984',
        author: 'George Orwell',
        genre: 'Classic Dystopian Fiction',
        accentColor: '#ef4444',
        quote: ['It was a bright cold day in April,', 'and the clocks were striking thirteen.', 'War is Peace. Freedom is Slavery.'],
        subtext: 'The enduring testament on truth and surveillance.',
      },
      {
        id: 'scene-3',
        bookId: 'ol-fahrenheit-451',
        startFrame: 240,
        endFrame: 360,
        title: 'Fahrenheit 451',
        author: 'Ray Bradbury',
        genre: 'Speculative Masterwork',
        accentColor: '#f97316',
        quote: ['It was a pleasure to burn.', 'It was a special pleasure', 'to see things eaten and changed.'],
        subtext: 'The temperature at which book paper catches fire and burns.',
      },
    ],
    []
  );

  // Active scene calculation
  const activeSceneIndex = useMemo(() => {
    return scenes.findIndex((s) => frame >= s.startFrame && frame < s.endFrame) !== -1
      ? scenes.findIndex((s) => frame >= s.startFrame && frame < s.endFrame)
      : scenes.length - 1;
  }, [frame, scenes]);

  const activeScene = scenes[activeSceneIndex];
  const activeBook = useMemo(
    () => FEATURED_BOOKS.find((b) => b.id === activeScene.bookId) || FEATURED_BOOKS[0],
    [activeScene]
  );
  const sceneFrame = frame - activeScene.startFrame;

  // Sound triggering on scene cuts — keyed on the scene index, not an exact
  // float frame value (frame ticks are fractional, so `sceneFrame === 1`
  // almost never fired).
  const prevSceneIndexRef = useRef(activeSceneIndex);
  useEffect(() => {
    if (prevSceneIndexRef.current !== activeSceneIndex) {
      prevSceneIndexRef.current = activeSceneIndex;
      if (soundEnabled) playPageFlipSound(true);
    }
  }, [activeSceneIndex, soundEnabled]);

  // Frame tick animation loop — suspended while offscreen/tab-hidden/paused
  useEffect(() => {
    if (!playbackActive) {
      lastTimeRef.current = null;
      return;
    }

    const loop = (timestamp: number) => {
      if (lastTimeRef.current !== null) {
        const delta = (timestamp - lastTimeRef.current) / 1000;
        setFrame((prev) => {
          const next = prev + delta * fps * speed;
          return next >= durationInFrames ? 0 : next;
        });
      }
      lastTimeRef.current = timestamp;
      animFrameRef.current = requestAnimationFrame(loop);
    };

    animFrameRef.current = requestAnimationFrame(loop);
    return () => {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    };
  }, [playbackActive, speed, durationInFrames]);

  // Format timecode (00:04.12)
  const formattedTimecode = useMemo(() => {
    const totalSeconds = frame / fps;
    const mins = Math.floor(totalSeconds / 60);
    const secs = Math.floor(totalSeconds % 60);
    const frac = Math.floor((totalSeconds % 1) * 100);
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(frac).padStart(2, '0')}`;
  }, [frame]);

  // Scene transition wipe / light leak calculation
  const transitionProgress = useMemo(() => {
    if (sceneFrame < 15) {
      return remotionInterpolate(sceneFrame, [0, 15], [1, 0], { easeOutExpo: true });
    }
    if (sceneFrame > 105) {
      return remotionInterpolate(sceneFrame, [105, 120], [0, 1]);
    }
    return 0;
  }, [sceneFrame]);

  // Camera parallax scale & translate using Remotion spring
  const cameraScale = remotionInterpolate(sceneFrame, [0, 120], [1.02, 1.07]);
  const coverSpring = remotionSpring({ frame: sceneFrame, fps, config: { damping: 14, mass: 0.7, stiffness: 90 } });

  return (
    <section ref={sectionRef} className="relative w-full max-w-7xl mx-auto px-4 sm:px-6 py-16 md:py-24">
      {/* Section Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
        <div>
          <div className="flex items-center gap-2 mb-2 text-xs font-mono text-amber-700/90 tracking-widest uppercase">
            <Film className="w-3.5 h-3.5 text-amber-600" />
            <span>Kinetic Motion Showcase</span>
            <span className="text-neutral-700">•</span>
            <span>Remotion Frame Engine</span>
          </div>
          <h2 className="text-3xl sm:text-4xl md:text-5xl font-serif font-normal tracking-tight text-[#2e261a]">
            First Chapters in Motion
          </h2>
          <p className="text-sm text-neutral-400 mt-2 max-w-lg leading-relaxed font-sans">
            Mathematical spring typography and scene transitions driven by deterministic frame interpolation.
          </p>
        </div>

        {/* Scene Navigation Quick-Jump Pills */}
        <div className="flex items-center gap-1.5 editorial-glass-subtle p-1.5 rounded-xl text-xs font-mono">
          {scenes.map((s, idx) => (
            <button
              key={s.id}
              onClick={() => setFrame(s.startFrame)}
              className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                activeSceneIndex === idx
                  ? 'bg-amber-400 text-neutral-950 font-bold shadow-sm'
                  : 'text-neutral-400 hover:text-neutral-200'
              }`}
            >
              {idx === 0 ? 'I. Dune' : idx === 1 ? 'II. 1984' : 'III. Fahrenheit 451'}
            </button>
          ))}
        </div>
      </div>

      {/* Main Motion Screen Canvas Container */}
      <div className="relative w-full aspect-[16/10] sm:aspect-[16/9] md:aspect-[21/9] rounded-3xl overflow-hidden editorial-glass border border-neutral-800 shadow-2xl flex flex-col justify-between select-none">
        {/* Background Film Texture & Ambient Lighting */}
        <div className="absolute inset-0 bg-[#fbf7ec] pointer-events-none" />
        <div
          className="absolute inset-0 opacity-20 pointer-events-none transition-colors duration-700"
          style={{
            background: `radial-gradient(circle at 60% 40%, ${activeScene.accentColor} 0%, transparent 65%)`,
          }}
        />

        {/* Light Leak Scene Transition Overlay */}
        <div
          className="absolute inset-0 pointer-events-none z-30 transition-opacity duration-150"
          style={{
            opacity: transitionProgress * 0.5,
            background:
              'linear-gradient(135deg, rgba(245, 158, 11, 0.35) 0%, rgba(254, 243, 199, 0.25) 50%, rgba(148, 106, 45, 0.28) 100%)',
            
          }}
        />

        {/* Scene Content Area */}
        <div
          className="relative z-10 w-full h-full flex flex-col md:flex-row items-center justify-between p-6 sm:p-12 md:p-16 gap-8"
          style={{
            transform: `scale(${cameraScale})`,
            transformOrigin: 'center center',
          }}
        >
          {/* Left Column: Kinetic Typography Quotes */}
          <div className="max-w-2xl space-y-4">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-mono tracking-wider uppercase editorial-glass-subtle text-amber-700">
              <Sparkles className="w-3 h-3 text-amber-600" />
              <span>{activeScene.genre}</span>
            </div>

            {/* Kinetic Typography Lines with Staggered Remotion Springs */}
            <div className="space-y-1.5 sm:space-y-2">
              {activeScene.quote.map((line, lineIdx) => {
                const lineDelay = lineIdx * 10;
                const lineOpacity = remotionInterpolate(sceneFrame - lineDelay, [0, 12], [0, 1]);
                const translateY = remotionInterpolate(sceneFrame - lineDelay, [0, 18], [24, 0], { easeOutExpo: true });

                return (
                  <div
                    key={lineIdx}
                    className="overflow-hidden"
                    style={{
                      opacity: lineOpacity,
                      transform: `translateY(${translateY}px)`,
                    }}
                  >
                    <p className="text-2xl sm:text-3xl md:text-4xl lg:text-5xl font-serif font-normal text-[#2e261a] tracking-tight leading-tight">
                      {line}
                    </p>
                  </div>
                );
              })}
            </div>

            {/* Subtext and Author */}
            <div
              className="pt-2 flex items-center gap-3 text-xs sm:text-sm text-neutral-400 font-sans"
              style={{
                opacity: remotionInterpolate(sceneFrame, [35, 55], [0, 1]),
              }}
            >
              <span className="font-semibold text-neutral-200">{activeScene.title}</span>
              <span className="text-neutral-600">•</span>
              <span>by {activeScene.author}</span>
              <span className="text-neutral-600 hidden sm:inline">•</span>
              <span className="text-amber-700/90 italic font-serif hidden sm:inline">{activeScene.subtext}</span>
            </div>
          </div>

          {/* Right Column: Physical Cover Parallax Card */}
          <div
            className="shrink-0 relative group cursor-pointer"
            onClick={() => onOpenSample?.(activeBook)}
            style={{
              transform: `scale(${0.9 + coverSpring * 0.1}) translateY(${(1 - coverSpring) * 30}px) rotateY(${(1 - coverSpring) * 15}deg)`,
              transformStyle: 'preserve-3d',
            }}
          >
            <div className="relative w-32 sm:w-44 md:w-56 aspect-[3/4] rounded-2xl overflow-hidden shadow-2xl border border-neutral-700/80 bg-neutral-900">
              <img
                src={activeBook.coverUrl}
                alt={`Cover of ${activeBook.title} by ${activeBook.author}`}
                className="w-full h-full object-cover"
                onError={(e) => {
                  const img = e.currentTarget;
                  if (img.dataset.coverFallback === '1') {
                    img.style.display = 'none';
                    return;
                  }
                  img.dataset.coverFallback = '1';
                  img.src = proceduralCover(activeBook.title, activeBook.author, activeBook.genre, activeBook.id);
                }}
              />
              <div className="absolute inset-y-0 left-0 w-2 bg-gradient-to-r from-black/70 via-white/10 to-transparent pointer-events-none" />
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent" />
              
              <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between">
                <span className="text-[11px] font-mono font-bold text-[#f0c36a]">
                  {activeBook.gutenbergId ? 'Full Text • Free' : 'Open Archive'}
                </span>
                <span className="inline-flex items-center gap-1 text-[10px] font-sans font-semibold text-white bg-black/60 px-2 py-0.5 rounded backdrop-blur-md">
                  Sample <ArrowRight className="w-2.5 h-2.5" />
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Remotion Player HUD & Frame Scrubber */}
        <div className="relative z-20 w-full p-4 sm:p-5 editorial-glass-subtle border-t border-neutral-800/80 flex flex-col gap-3">
          {/* Progress Timeline Scrubber */}
          <div className="relative w-full flex items-center">
            <input
              type="range"
              min={0}
              max={durationInFrames}
              step={0.5}
              value={frame}
              aria-label="Scrub trailer timeline"
              onChange={(e) => {
                setFrame(parseFloat(e.target.value));
                setIsPlaying(false);
              }}
              className="w-full h-1.5 bg-neutral-800 rounded-full appearance-none cursor-pointer accent-amber-400"
            />
            {/* Scene divider tick marks */}
            <div className="absolute left-1/3 top-0 bottom-0 w-0.5 bg-neutral-600/50 pointer-events-none" />
            <div className="absolute left-2/3 top-0 bottom-0 w-0.5 bg-neutral-600/50 pointer-events-none" />
          </div>

          {/* Player Controls Bar */}
          <div className="flex items-center justify-between text-xs text-neutral-300 font-mono">
            {/* Play/Pause & Reset */}
            <div className="flex items-center gap-3">
              <button
                onClick={() => setIsPlaying(!isPlaying)}
                className="p-2 rounded-xl bg-amber-400 text-neutral-950 hover:bg-amber-300 active:scale-95 transition-all cursor-pointer font-bold shadow-md"
                title={isPlaying ? 'Pause timeline' : 'Play timeline'}
                aria-label={isPlaying ? 'Pause timeline' : 'Play timeline'}
              >
                {isPlaying ? <Pause className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current" />}
              </button>

              <button
                onClick={() => setFrame(0)}
                className="p-2 rounded-xl bg-black/5 hover:bg-black/10 active:scale-95 transition-all cursor-pointer text-neutral-400 hover:text-[#7a4a10]"
                title="Restart composition"
                aria-label="Restart composition"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>

              {/* Timecode & Frame Counter */}
              <div className="flex items-center gap-2 pl-2">
                <span className="text-[#2e261a] font-semibold tabular-nums">{formattedTimecode}</span>
                <span className="text-neutral-600">•</span>
                <span className="text-neutral-400 tabular-nums">
                  F{Math.round(frame)} / {durationInFrames}
                </span>
              </div>
            </div>

            {/* Playback Speed & Tactile Sound Toggle */}
            <div className="flex items-center gap-3">
              <div className="flex items-center bg-black/5 rounded-lg p-0.5 border border-neutral-800">
                {[0.5, 1, 1.5].map((s) => (
                  <button
                    key={s}
                    onClick={() => setSpeed(s)}
                    className={`px-2 py-0.5 rounded-md text-[11px] transition-all cursor-pointer ${
                      speed === s
                        ? 'bg-amber-400/20 text-amber-700 font-bold border border-amber-400/30'
                        : 'text-neutral-400 hover:text-neutral-200'
                    }`}
                  >
                    {s}x
                  </button>
                ))}
              </div>

              <button
                onClick={() => setSoundEnabled(!soundEnabled)}
                className={`p-2 rounded-xl border transition-all cursor-pointer ${
                  soundEnabled
                    ? 'bg-amber-500/15 border-amber-500/40 text-amber-700'
                    : 'bg-white/5 border-neutral-800 text-neutral-500 hover:text-neutral-300'
                }`}
                title={soundEnabled ? 'Mute scene page sound' : 'Enable tactile scene audio'}
                aria-label={soundEnabled ? 'Mute scene page sound' : 'Enable tactile scene audio'}
              >
                {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export default KineticBookTrailer;
