import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

/** Shared empty and unavailable state. Actions remain owned by the calling screen. */
export function PanelState({ icon: Icon, title, description, action }: {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="gcc-panel-state">
      <span className="gcc-panel-state-icon" aria-hidden="true"><Icon size={23} strokeWidth={1.7} /></span>
      <div className="gcc-panel-state-copy"><h3>{title}</h3><p>{description}</p></div>
      {action && <div className="gcc-panel-state-action">{action}</div>}
    </div>
  );
}

export function PanelLoading({ label }: { label: string }) {
  return (
    <div className="gcc-panel-loading" role="status" aria-label={label}>
      <span className="gcc-loading-mark" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}
