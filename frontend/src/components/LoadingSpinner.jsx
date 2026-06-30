export default function LoadingSpinner({ message = "Loading..." }) {
  return (
    <div className="text-center py-12">
      <div className="inline-block animate-spin rounded-full h-12 w-12 border-b-2 border-primary mb-4"></div>
      <div className="text-on-surface-variant">{message}</div>
    </div>
  );
}
