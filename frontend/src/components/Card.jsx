export default function Card({ children, className = '', hover = false, ...props }) {
  const hoverStyles = hover ? 'hover:shadow-xl hover:scale-[1.02] transition-all duration-300' : '';
  
  return (
    <div 
      className={`bg-surface-container-lowest rounded-lg shadow-[0_40px_60px_-15px_rgba(45,47,49,0.05)] ${hoverStyles} ${className}`}
      {...props}
    >
      {children}
    </div>
  );
}
