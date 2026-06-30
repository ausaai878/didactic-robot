export default function CourseCard({ title, instructor, progress, thumbnail }) {
  return (
    <div className="flex gap-4 items-center">
      <div className="text-5xl shrink-0">
        {thumbnail || '📖'}
      </div>
      </div>
      <div className="flex-1 min-w-0">
        <h4 className="font-bold text-sm truncate">{title}</h4>
        <p className="text-[10px] text-on-surface-variant mb-2">{instructor}</p>
        <div className="w-full bg-secondary-container h-1.5 rounded-full overflow-hidden">
          <div className="bg-primary h-full rounded-full" style={{ width: `${progress}%` }}></div>
        </div>
      </div>
      <button className="p-2 bg-primary/10 rounded-full text-primary hover:bg-primary/20 transition-colors">
        ▶
      </button>
    </div>
  );
}
