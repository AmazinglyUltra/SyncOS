import React, { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';

export const OfflineIndicator: React.FC = () => {
  const [isOffline, setIsOffline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false,
  );

  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  if (!isOffline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="flex items-center justify-center gap-2 border-b border-[#D29922]/40 bg-[#D29922]/10 px-4 py-1.5 text-xs text-[#E3B341]"
    >
      <WifiOff className="h-3.5 w-3.5 shrink-0" />
      <span>
        Offline mode — your StudyOS courses, notes, and mastery changes are saved locally and will
        sync automatically when you reconnect.
      </span>
    </div>
  );
};
