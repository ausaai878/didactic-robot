export default function Badge({ children, variant = 'default', className = '' }) {
  const variants = {
    default: 'bg-surface-container-high text-on-surface',
    primary: 'bg-primary-container text-on-primary-container',
    tertiary: 'bg-tertiary-container text-on-tertiary-container',
    secondary: 'bg-secondary-container text-on-secondary-container',
    success: 'bg-green-100 text-green-800 border border-green-200',
    error: 'bg-red-100 text-red-800 border border-red-200',
    warning: 'bg-amber-100 text-amber-800 border border-amber-200',
  };
  
  return (
    <span className={`px-6 py-2 rounded-full font-bold text-sm ${variants[variant]} ${className}`}>
      {children}
    </span>
  );
}
