export default function Button({ children, variant = 'primary', size = 'md', className = '', ...props }) {
  const baseStyles = 'font-bold rounded-full transition-all hover:scale-105 active:scale-95';
  
  const variants = {
    primary: 'bg-primary text-on-primary shadow-lg shadow-black/10',
    secondary: 'bg-on-primary-fixed text-on-primary shadow-lg shadow-black/10',
    outline: 'border border-outline-variant text-on-surface-variant hover:bg-surface-container',
  };
  
  const sizes = {
    sm: 'px-6 py-2 text-sm',
    md: 'px-8 py-3 text-base',
    lg: 'px-12 py-4 text-lg',
  };
  
  return (
    <button 
      className={`${baseStyles} ${variants[variant]} ${sizes[size]} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}
