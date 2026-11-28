import type { ReactNode } from "react";

export function Empty({
  title,
  text,
  compact = false,
  action,
}: {
  title: string;
  text: string;
  compact?: boolean;
  action?: ReactNode;
}) {
  return (
    <div className={compact ? "empty compact" : "empty"}>
      <div className="empty-mark">S</div>
      <strong>{title}</strong>
      <p>{text}</p>
      {action}
    </div>
  );
}
