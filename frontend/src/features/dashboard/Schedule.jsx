import Card from '../../components/Card';

export default function Schedule() {
  const days = [
    { day: 'Mon', date: 12, active: false },
    { day: 'Tue', date: 13, active: false },
    { day: 'Wed', date: 14, active: true },
    { day: 'Thu', date: 15, active: false },
    { day: 'Fri', date: 16, active: false },
    { day: 'Sat', date: 17, active: false },
    { day: 'Sun', date: 18, active: false },
  ];
  
  const events = [
    {
      time: '09:00 AM',
      title: 'Spanish Fundamentals',
      subtitle: 'Live Class • Module 4',
      color: 'blue',
      icon: '💻',
      participants: 2,
    },
    {
      time: '01:30 PM',
      title: 'French Conversation (Live)',
      subtitle: 'Advanced Speaking & Patterns',
      color: 'red',
      icon: '🎙️',
      isLive: true,
    },
    {
      time: '04:00 PM',
      title: 'Assignment Review',
      subtitle: '1-on-1 Session with Mentor',
      color: 'emerald',
      icon: '📝',
      room: 'Room 402',
    },
  ];
  
  return (
    <Card className="p-8">
      <div className="flex justify-between items-center mb-8">
        <h2 className="text-2xl font-bold font-headline">Weekly Schedule</h2>
        <div className="flex gap-2">
          <button className="p-2 hover:bg-surface-container-low rounded-full transition-colors">
            ◀
          </button>
          <button className="p-2 hover:bg-surface-container-low rounded-full transition-colors">
            ▶
          </button>
        </div>
      </div>
      
      {/* Date Strip */}
      <div className="flex justify-between items-center mb-10 overflow-x-auto pb-4">
        {days.map((d) => (
          <div
            key={d.day}
            className={`flex flex-col items-center gap-2 min-w-[60px] ${
              d.active
                ? 'bg-primary text-white py-4 px-2 rounded-2xl shadow-lg scale-110'
                : 'opacity-40'
            }`}
          >
            <span className="text-[10px] font-bold uppercase">{d.day}</span>
            <span className={`font-headline font-extrabold ${d.active ? 'text-xl' : 'text-lg'}`}>
              {d.date}
            </span>
          </div>
        ))}
      </div>
      
      {/* Events */}
      <div className="space-y-4">
        {events.map((event, idx) => (
          <div key={idx} className="flex gap-6 items-start">
            <span className="text-xs font-bold text-on-surface-variant w-16 pt-4">
              {event.time}
            </span>
            <div className={`flex-1 bg-${event.color}-50 border-l-4 border-${event.color}-500 rounded-2xl p-5 flex justify-between items-center`}>
              <div className="flex gap-4 items-center">
                <div className={`bg-${event.color}-500/10 p-2 rounded-xl text-2xl`}>
                  {event.icon}
                </div>
                <div>
                  <h3 className={`font-bold text-${event.color}-900`}>{event.title}</h3>
                  <p className={`text-xs text-${event.color}-700/70`}>{event.subtitle}</p>
                </div>
              </div>
              {event.isLive && (
                <button className={`bg-${event.color}-600 text-white text-[10px] font-bold uppercase tracking-widest px-4 py-2 rounded-full shadow-lg`}>
                  Join Now
                </button>
              )}
              {event.room && (
                <span className={`text-[10px] font-bold text-${event.color}-600 uppercase`}>
                  {event.room}
                </span>
              )}
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}
