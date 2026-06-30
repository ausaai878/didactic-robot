import Card from '../../components/Card';

export default function AssignmentPanel() {
  const assignments = [
    {
      status: 'In Progress',
      statusColor: 'emerald',
      title: 'Spanish Essay',
      description: 'Write a 500-word essay about your daily routine.',
      dueDate: 'Oct 16',
      progress: 65,
    },
    {
      status: 'Pending',
      statusColor: 'amber',
      title: 'French Pronunciation',
      description: 'Record yourself reading the provided text.',
      dueDate: 'Oct 15',
      progress: 10,
      urgent: true,
    },
  ];
  
  return (
    <Card className="p-6">
      <div className="flex justify-between items-center mb-6">
        <h3 className="text-lg font-bold font-headline">Upcoming Assignments</h3>
        <span className="bg-primary/10 text-primary text-[10px] font-black px-2 py-1 rounded-full">
          {assignments.length} DUE
        </span>
      </div>
      
      <div className="space-y-4">
        {assignments.map((assignment, idx) => (
          <div
            key={idx}
            className="p-4 rounded-2xl bg-surface-container-low hover:bg-white hover:shadow-xl transition-all border border-transparent hover:border-primary/10 group"
          >
            <div className="flex justify-between items-start mb-3">
              <span className={`px-2 py-1 bg-${assignment.statusColor}-100 text-${assignment.statusColor}-700 text-[9px] font-bold rounded-full uppercase tracking-wider`}>
                {assignment.status}
              </span>
              <span className={`text-[10px] font-medium ${assignment.urgent ? 'text-error' : 'text-on-surface-variant'}`}>
                Due: {assignment.dueDate}
              </span>
            </div>
            <h4 className="font-bold text-sm mb-1 group-hover:text-primary transition-colors">
              {assignment.title}
            </h4>
            <p className="text-[11px] text-on-surface-variant mb-4">
              {assignment.description}
            </p>
            <div className="flex items-center gap-3">
              <div className="flex-1 bg-white h-2 rounded-full overflow-hidden">
                <div
                  className={`bg-${assignment.statusColor}-500 h-full`}
                  style={{ width: `${assignment.progress}%` }}
                ></div>
              </div>
              <span className="text-[10px] font-bold">{assignment.progress}%</span>
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}
