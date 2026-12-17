import React, { useState } from 'react';
import { Check, Download, Share } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
  showInstalledBadge?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  compact = false,
  showInstalledBadge = false,
}) => {
  const { canInstall, isInstalled, isIOSSafari, install } = usePWAInstall();
  const [showIOSHint, setShowIOSHint] = useState(false);

  if (isInstalled) {
    if (!showInstalledBadge) return null;
    return (
      <div className="inline-flex items-center gap-2 rounded-md border border-[#3FB950]/30 bg-[#3FB950]/10 px-3 py-1.5 text-xs font-medium text-[#3FB950]">
        <Check className="h-3.5 w-3.5" />
        Installed as App
      </div>
    );
  }

  if (canInstall) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={
          compact
            ? 'flex w-full items-center justify-center gap-1.5 rounded-md border border-[#30363D] bg-[#21262D] px-2.5 py-1.5 text-xs font-medium text-[#E6EDF3] transition-colors hover:border-[#3B82F6]/60 hover:bg-[#30363D]'
            : 'inline-flex items-center gap-2 rounded-md bg-[#3B82F6] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-[#2563EB]'
        }
      >
        <Download className="h-3.5 w-3.5" />
        Install StudyOS App
      </button>
    );
  }

  if (isIOSSafari) {
    return (
      <div className="space-y-2">
        <button
          type="button"
          onClick={() => setShowIOSHint((prev) => !prev)}
          className={
            compact
              ? 'flex w-full items-center justify-center gap-1.5 rounded-md border border-[#30363D] bg-[#21262D] px-2.5 py-1.5 text-xs font-medium text-[#E6EDF3] transition-colors hover:bg-[#30363D]'
              : 'inline-flex items-center gap-2 rounded-md border border-[#30363D] bg-[#21262D] px-3.5 py-2 text-xs font-medium text-[#E6EDF3] transition-colors hover:bg-[#30363D]'
          }
        >
          <Share className="h-3.5 w-3.5 text-[#60A5FA]" />
          Add to Home Screen
        </button>
        {showIOSHint && (
          <p className="rounded-md border border-[#30363D] bg-[#0D1117] px-2.5 py-2 text-[11px] leading-relaxed text-[#8B949E]">
            In Safari, tap <span className="font-medium text-[#E6EDF3]">Share</span> and select{' '}
            <span className="font-medium text-[#E6EDF3]">Add to Home Screen</span> to install
            StudyOS for instant offline access.
          </p>
        )}
      </div>
    );
  }

  if (!compact) {
    return (
      <p className="text-xs leading-relaxed text-[#8B949E]">
        Use your browser menu (<span className="text-[#E6EDF3]">Install StudyOS</span> in Chrome/Edge
        or <span className="text-[#E6EDF3]">Share → Add to Home Screen</span> on iPhone/iPad) to
        install StudyOS as a standalone offline app.
      </p>
    );
  }

  return null;
};
