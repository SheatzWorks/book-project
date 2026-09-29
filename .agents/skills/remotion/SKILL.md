---
name: remotion
description: >-
  Expert skill for Remotion (v4+). Use this skill whenever the user asks to create,
  build, animate, edit, or render programmatic video, motion graphics, audio visualizations,
  kinetic typography, maps, transitions, or web-based video applications in React with Remotion.
---

# Remotion Expert Skill

Remotion allows developers to create videos, motion graphics, and animations programmatically using **React, TypeScript, and web standards**.

---

## Quick Reference & Routing

Depending on the task, consult the detailed sub-guides included in this skill:

| Workflow | Sub-Guide |
| :--- | :--- |
| **New Project Scaffolding** | [Create a Remotion Project](./remotion-create/SKILL.md) |
| **React Video Markup & Animations** | [Remotion Markup Best Practices](./remotion-markup/SKILL.md) |
| **Sequencing & Multi-Scene Videos** | [Sequencing Guide](./remotion-markup/sequencing.md) & [Multi-Scene Guide](./remotion-markup/multi-scene-video.md) |
| **Transitions & Visual Effects** | [Transitions Guide](./remotion-markup/transitions.md) & [Effects Guide](./remotion-markup/effects.md) |
| **Audio, SFX & Voiceover** | [Audio Guide](./remotion-markup/audio.md) & [SFX Guide](./remotion-markup/sfx.md) |
| **Audio Visualization** | [Audio Visualization](./remotion-markup/audio-visualization.md) |
| **Captions & Subtitles** | [Remotion Captions](./remotion-captions/SKILL.md) |
| **Maps & Route Animations** | [Remotion Maps](./remotion-maps/SKILL.md) |
| **3D Animations (Three.js)** | [3D in Remotion](./remotion-markup/3d.md) |
| **Remotion Studio Preview** | [Remotion Studio](./remotion-studio/SKILL.md) |
| **Rendering (MP4, WebM, GIF)** | [Rendering Best Practices](./remotion-render/SKILL.md) |
| **SaaS, Player & Cloud Rendering** | [Remotion SaaS & Lambda](./remotion-saas/SKILL.md) |
| **Looking up APIs** | [Remotion Documentation Router](./remotion-docs/SKILL.md) |

---

## 1. Scaffolding a New Remotion Project

When starting from scratch, scaffold a fresh project:

```bash
npx create-video@latest --yes --blank --no-tailwind my-video
cd my-video
npm install
```

If Tailwind CSS is requested, configure Tailwind according to [tailwind.md](./remotion-create/tailwind.md).

---

## 2. Core Remotion Concepts

### A. Root & Composition Entrypoint
Every Remotion project defines a Root component declaring one or more `<Composition>` elements:

```tsx
// src/Root.tsx
import { Composition } from 'remotion';
import { MainVideo } from './MainVideo';

export const RemotionRoot: React.FC = () => {
  return (
    <Composition
      id="MainVideo"
      component={MainVideo}
      durationInFrames={300} // 10 seconds at 30 fps
      fps={30}
      width={1920}
      height={1080}
      defaultProps={{
        title: 'Welcome to Remotion',
      }}
    />
  );
};
```

### B. Frame Timing Hooks
- **`useCurrentFrame()`**: Returns the current frame number (starts at 0).
- **`useVideoConfig()`**: Returns `{ fps, durationInFrames, width, height }`.

```tsx
import { useCurrentFrame, useVideoConfig } from 'remotion';

export const MyComponent: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const timeInSeconds = frame / fps;

  return <div>Frame: {frame} (Time: {timeInSeconds.toFixed(1)}s)</div>;
};
```

### C. Layout Containers
- **`<AbsoluteFill>`**: Fills the entire video viewport (`position: absolute; inset: 0; width: 100%; height: 100%;`). Always use `<AbsoluteFill>` as your top-level layout wrapper.
- **`<Sequence>`**: Delays child mounting and shifts `useCurrentFrame()` so the child frame starts at 0.
- **`<Series>`**: Automatically sequences children sequentially one after another.

```tsx
import { AbsoluteFill, Sequence, Series } from 'remotion';

export const MainVideo: React.FC = () => {
  return (
    <AbsoluteFill style={{ backgroundColor: '#000' }}>
      <Sequence from={0} durationInFrames={60}>
        <IntroScene />
      </Sequence>
      <Sequence from={60} durationInFrames={120}>
        <BodyScene />
      </Sequence>
    </AbsoluteFill>
  );
};
```

---

## 3. Mathematical Animation Discipline

Remotion renders deterministically based on frame numbers. Never use `setTimeout`, `setInterval`, or browser animations (`CSS @keyframes` without frame control).

### A. Interpolate
Map frame ranges to values smoothly:

```tsx
import { interpolate, useCurrentFrame } from 'remotion';

const frame = useCurrentFrame();

// Fade in from frame 0 to 30
const opacity = interpolate(frame, [0, 30], [0, 1], {
  extrapolateLeft: 'clamp',
  extrapolateRight: 'clamp',
});

// Scale up and ease
const scale = interpolate(frame, [0, 45], [0.8, 1.0], {
  extrapolateRight: 'clamp',
});
```

### B. Spring Physics
Natural spring motions based on mass, damping, and stiffness:

```tsx
import { spring, useCurrentFrame, useVideoConfig } from 'remotion';

const frame = useCurrentFrame();
const { fps } = useVideoConfig();

const progress = spring({
  frame,
  fps,
  config: {
    damping: 12,
    mass: 0.5,
    stiffness: 100,
  },
});
// progress animates from 0 to 1
```

---

## 4. Media & Assets

### A. Videos & Audio
- Always use `<OffthreadVideo>` or `<Video>` from `remotion` instead of raw `<video>`.
- Always use `<Audio>` from `remotion` instead of `<audio>`.
- Use `staticFile()` for public assets:

```tsx
import { Audio, OffthreadVideo, staticFile } from 'remotion';

export const MediaScene = () => {
  return (
    <>
      <OffthreadVideo src={staticFile('background.mp4')} />
      <Audio src={staticFile('music.mp3')} volume={0.8} />
    </>
  );
};
```

### B. Images & SVGs
- Use `<Img src={staticFile('photo.jpg')} />` from `remotion` to ensure frame-accurate asset preloading.

---

## 5. Preview & Rendering Commands

### Preview in Studio
```bash
npx remotion studio --no-open
```
Navigates to `http://localhost:3000`. You can jump directly to a composition via `http://localhost:3000/[composition-id]`.

### Render to Video
Only render when the user explicitly requests video output:

```bash
# Render MP4
npx remotion render src/index.ts MainVideo out.mp4

# Render with hardware acceleration
npx remotion render src/index.ts MainVideo out.mp4 --gl=angle

# Render transparent WebM or ProRes
npx remotion render src/index.ts MainVideo out.webm --codec=vp9
npx remotion render src/index.ts MainVideo out.mov --codec=prores --prores-profile=4444
```

---

## 6. Core Golden Rules for Remotion Agents

1. **Deterministic Execution**: All animations must be a pure mathematical function of `frame`. No non-deterministic values (`Math.random()` without seed, `Date.now()`).
2. **Always Clamp Interpolations**: Unless looping, pass `{ extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }` to `interpolate()` to prevent out-of-bounds overshoot.
3. **Use `<AbsoluteFill>`**: Prevent CSS layout collapses by wrapping scenes in `<AbsoluteFill>`.
4. **Preload Assets**: Use `staticFile()` and `<Img>` / `<OffthreadVideo>` / `<Audio>` for frame synchronization.
5. **Preserve User Changes**: When editing an existing Remotion codebase, respect existing composition structures, prop schemas, and design guidelines.
