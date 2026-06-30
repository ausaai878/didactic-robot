import useMeetingStore from '../../stores/meetingStore';

export default function NetworkQualityIndicator() {
  const quality = useMeetingStore((s) => s.networkQuality);
  const isLow = useMeetingStore((s) => s.isLowBandwidth);

  const bars = [1, 2, 3, 4];
  const color = quality >= 3 ? '#4ade80' : quality === 2 ? '#facc15' : '#ef4444';

  return (
    <div
      className="meet-network"
      data-testid="network-quality-indicator"
      title={`Network: ${quality}/4 bars${isLow ? ' (low bandwidth)' : ''}`}
      aria-label={`Network quality ${quality} of 4`}
    >
      {bars.map((b) => (
        <div
          key={b}
          className="meet-network-bar"
          style={{
            height: `${b * 3 + 3}px`,
            background: b <= quality ? color : 'rgba(255,255,255,0.15)',
          }}
        />
      ))}
      {isLow && <span className="meet-network-label" style={{ color: '#facc15' }}>Low BW</span>}
    </div>
  );
}
