/** Next remounts this on every page change, so each page eases in (also one opened from memory). */
export default function AdminPageTransition({ children }: { children: React.ReactNode }) {
  return <div className="animate-page-in">{children}</div>;
}
