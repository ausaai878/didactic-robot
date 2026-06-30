import useMeetingStore from '../../stores/meetingStore';

export default function RaiseHandQueue({ meeting }) {
  const handQueue = useMeetingStore((s) => s.handQueue);

  if (handQueue.length === 0) return null;

  return (
    <div className="meet-hand-queue" data-testid="raise-hand-queue" aria-label="Hand raise queue">
      <div className="meet-hand-header">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#facc15" strokeWidth="2" aria-hidden="true">
          <path d="M18 11V6a2 2 0 0 0-2-2v0a2 2 0 0 0-2 2v0" />
          <path d="M14 10V4a2 2 0 0 0-2-2v0a2 2 0 0 0-2 2v2" />
          <path d="M10 10.5V6a2 2 0 0 0-2-2v0a2 2 0 0 0-2 2v8" />
          <path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15" />
        </svg>
        <span>Raised Hands ({handQueue.length})</span>
      </div>
      <ul className="meet-hand-list">
        {handQueue.map((item) => (
          <li key={item.userId} className="meet-hand-item" data-testid={`hand-queue-${item.userId}`}>
            <span className="meet-hand-name">{item.name}</span>
            <button
              className="meet-hand-lower"
              data-testid={`lower-hand-${item.userId}`}
              onClick={() => meeting?.lowerHand(item.userId)}
              aria-label={`Lower hand for ${item.name}`}
            >Lower</button>
          </li>
        ))}
      </ul>
    </div>
  );
}
