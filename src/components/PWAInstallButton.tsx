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
      <div className="inline-flex items-center gap-2 rounded-md border border-[#C8FF2E]/35 bg-[#C8FF2E]/10 px-3 py-1.5 text-xs font-medium text-[#C8FF2E]">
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
            ? 'flex w-full items-center justify-center gap-1.5 rounded-md border border-[#F4F3EF]/[0.11] bg-[#161A21] px-2.5 py-1.5 text-xs font-medium text-[#F4F3EF] transition-colors hover:border-[#C8FF2E]/50 hover:bg-[#1C212B] cursor-pointer'
            : 'inline-flex items-center gap-2 rounded-md bg-[#C8FF2E] px-3.5 py-2 text-xs font-semibold text-[#080A04] transition-colors hover:bg-[#D6FF5C] cursor-pointer'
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
              ? 'flex w-full items-center justify-center gap-1.5 rounded-md border border-[#F4F3EF]/[0.11] bg-[#161A21] px-2.5 py-1.5 text-xs font-medium text-[#F4F3EF] transition-colors hover:bg-[#1C212B]'
              : 'inline-flex items-center gap-2 rounded-md border border-[#F4F3EF]/[0.11] bg-[#161A21] px-3.5 py-2 text-xs font-medium text-[#F4F3EF] transition-colors hover:bg-[#1C212B]'
          }
        >
          <Share className="h-3.5 w-3.5 text-[#C8FF2E]" />
          Add to Home Screen
        </button>
        {showIOSHint && (
          <p className="rounded-md border border-[#F4F3EF]/[0.09] bg-[#0A0C0F] px-2.5 py-2 text-[11px] leading-relaxed text-[#A9A8A1]">
            In Safari, tap <span className="font-medium text-[#F4F3EF]">Share</span> and select{' '}
            <span className="font-medium text-[#F4F3EF]">Add to Home Screen</span> to install
            StudyOS for instant offline access.
          </p>
        )}
      </div>
    );
  }

  if (!compact) {
    return (
      <p className="text-xs leading-relaxed text-[#A9A8A1]">
        Use your browser menu (<span className="text-[#F4F3EF]">Install StudyOS</span> in Chrome/Edge
        or <span className="text-[#F4F3EF]">Share → Add to Home Screen</span> on iPhone/iPad) to
        install StudyOS as a standalone offline app.
      </p>
    );
  }

  return null;
};
