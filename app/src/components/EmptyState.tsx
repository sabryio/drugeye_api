import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description: string;
  children?: ReactNode;
  compact?: boolean;
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  children,
  compact,
}: EmptyStateProps) {
  return (
    <div className={`empty-state${compact ? " empty-state-compact" : ""}`}>
      <div className="empty-icon" aria-hidden="true">
        <Icon size={22} strokeWidth={1.75} />
      </div>
      <p className="empty-title">{title}</p>
      <p className="empty-description">{description}</p>
      {children ? <div className="empty-actions">{children}</div> : null}
    </div>
  );
}
