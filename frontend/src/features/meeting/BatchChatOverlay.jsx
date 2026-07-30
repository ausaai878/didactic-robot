import BatchChat from '../../components/BatchChat';
import useMeetingStore from '../../stores/meetingStore';

export default function BatchChatOverlay({ batchId, type }) {
  const setChatOpen = useMeetingStore((state) => state.setChatOpen);
  const classInfo = useMeetingStore((state) => state.classInfo);

  const targetBatchId = batchId || classInfo?.batch_id || classInfo?.batchId;
  const batchName = classInfo?.batch_name || classInfo?.title || 'Meeting Chat';

  if (!targetBatchId) {
    return (
      <div className="flex flex-col h-full bg-[#0f172a] text-slate-300 p-4 items-center justify-center text-center">
        <p className="text-sm text-slate-400">No batch associated with this class room.</p>
      </div>
    );
  }

  return (
    <div className="h-full w-full flex flex-col bg-[#0f172a] relative overflow-hidden">
      <BatchChat
        batchId={targetBatchId}
        batchName={batchName}
        type={type}
        isInMeeting={true}
        onClose={() => setChatOpen(false)}
      />
    </div>
  );
}
