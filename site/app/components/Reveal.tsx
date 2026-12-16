/**
 * Plain wrapper. Content used to fade in on scroll, which left sections blank
 * until they were reached and read as decoration rather than documentation;
 * it now renders immediately. Kept as a component so call sites stay simple.
 */
export default function Reveal({
  children,
  className = '',
}: {
  children: React.ReactNode;
  delay?: number;
  className?: string;
}) {
  return <div className={className || undefined}>{children}</div>;
}
