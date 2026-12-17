const DEV_SYNC_OVERRIDE_KEY = 'studyos_allow_dev_cloud_sync_session';

/**
 * Pure helper to detect whether StudyOS is running in a development / test environment
 * (AI Studio dev preview `ais-dev-*`, localhost, loopback, or `.local` hosts)
 * versus a shared / production deployment (`ais-pre-*` or custom production domains).
 */
export function isDevEnvironmentHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase();
  if (!host) return false;
  if (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]') {
    return true;
  }
  if (host.endsWith('.local')) {
    return true;
  }
  if (host.startsWith('ais-dev-')) {
    return true;
  }
  return false;
}

export function isCurrentRuntimeDev(): boolean {
  if (typeof window === 'undefined') return false;
  return isDevEnvironmentHost(window.location.hostname);
}

export function isDevCloudSyncAllowed(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.sessionStorage.getItem(DEV_SYNC_OVERRIDE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setDevCloudSyncAllowed(allowed: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (allowed) {
      window.sessionStorage.setItem(DEV_SYNC_OVERRIDE_KEY, 'true');
    } else {
      window.sessionStorage.removeItem(DEV_SYNC_OVERRIDE_KEY);
    }
  } catch {
    // Ignore storage quota or restricted iframe sessionStorage errors
  }
}
