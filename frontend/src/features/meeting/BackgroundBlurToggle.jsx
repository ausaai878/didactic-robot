/**
 * BackgroundBlurToggle.jsx
 *
 * A self-contained toggle button for background blur.
 * Wraps useBackgroundBlur and exposes a single pill button
 * that can be embedded in MediaControlBar or as a standalone control.
 *
 * Props:
 *   originalStream  — MediaStream from getUserMedia (camera)
 *   producerRef     — ref object whose .current['cam'] is the mediasoup Producer
 *   className       — optional extra CSS classes
 *   showLabel       — show text label beside icon (default false)
 */

import React, { useCallback } from 'react';
import { useBackgroundBlur } from '../../hooks/useBackgroundBlur';

// ── Icon components (inline SVG — no emoji, no external icon dep required) ───

function BlurOnIcon() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="8" r="3" />
      <path d="M6 20v-2a6 6 0 0 1 12 0v2" />
      <circle cx="12" cy="12" r="9" strokeDasharray="2 3" opacity="0.5" />
    </svg>
  );
}

function BlurOffIcon() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="8" r="3" />
      <path d="M6 20v-2a6 6 0 0 1 12 0v2" />
      <line x1="3" y1="3" x2="21" y2="21" />
    </svg>
  );
}

// ─────────────────────────────────────────────────────────────────────────────

export default function BackgroundBlurToggle({
  originalStream,
  producerRef,
  className = '',
  showLabel = false,
}) {
  // Hook uses: isActive, isLoading, strength, setStrength, toggle
  const { isActive, isLoading, strength, setStrength, toggle } =
    useBackgroundBlur(originalStream, producerRef);

  // MediaPipe requires OffscreenCanvas / canvas support — hide on unsupported browsers
  const isSupported =
    typeof document !== 'undefined' &&
    typeof document.createElement('canvas').getContext === 'function';

  const handleToggle = useCallback(() => {
    if (!isSupported || isLoading) return;
    toggle();
  }, [isSupported, isLoading, toggle]);

  if (!isSupported) return null;

  const label = isActive ? 'Blur On' : 'Blur Off';
  const title = isActive ? 'Turn off background blur' : 'Turn on background blur';

  return (
    <div className={`blur-toggle-wrapper ${className}`}>
      {/* Main toggle button */}
      <button
        type="button"
        className={`meeting-ctrl-btn ${isActive ? 'active' : ''} ${isLoading ? 'loading' : ''}`}
        onClick={handleToggle}
        disabled={isLoading}
        aria-label={title}
        aria-pressed={isActive}
        title={title}
        data-testid="meeting-blur-btn"
      >
        {isLoading ? (
          <span className="blur-spinner" aria-hidden="true" />
        ) : isActive ? (
          <BlurOnIcon />
        ) : (
          <BlurOffIcon />
        )}
        {showLabel && <span className="ctrl-label">{label}</span>}
      </button>

      {/* Blur strength slider — only visible when blur is active */}
      {isActive && (
        <div className="blur-strength-popover" role="group" aria-label="Blur strength">
          <label htmlFor="blur-strength-slider" className="blur-strength-label">
            Strength
          </label>
          <input
            id="blur-strength-slider"
            type="range"
            min={4}
            max={20}
            step={2}
            value={strength}
            onChange={(e) => setStrength(Number(e.target.value))}
            className="blur-strength-slider"
            aria-label="Background blur strength"
            data-testid="blur-strength-slider"
          />
          <span className="blur-strength-value" aria-live="polite">
            {strength}px
          </span>
        </div>
      )}
    </div>
  );
}
