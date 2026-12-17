import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let friendly = error.message || 'An unexpected application error occurred.';
    // Parse structured Firestore JSON error if present
    try {
      const parsed = JSON.parse(error.message) as { error?: string; operationType?: string; path?: string };
      if (parsed && parsed.error) {
        friendly = `Cloud sync ${parsed.operationType ?? 'operation'} failed (${parsed.path ?? 'database'}): ${parsed.error}`;
      }
    } catch {
      // Plain error message
    }
    return { hasError: true, message: friendly };
  }

  componentDidCatch(error: Error): void {
    console.error('StudyOS ErrorBoundary caught:', error);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen bg-[#08090B] text-[#F4F3EF] flex items-center justify-center p-6">
        <div className="max-w-lg w-full rounded-lg border border-[#F4F3EF]/[0.12] bg-[#111419] p-6 space-y-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-[#F59E0B] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h1 className="text-base font-semibold text-[#F4F3EF]">
                StudyOS encountered an unexpected error
              </h1>
              <p className="text-xs text-[#A9A8A1]">
                Your local IndexedDB study progress is safe. You can reload StudyOS or dismiss this notice to continue offline.
              </p>
            </div>
          </div>
          <div className="rounded-md bg-[#0A0C0F] border border-[#F87171]/30 p-3 text-xs font-mono text-[#F87171] break-words">
            {this.state.message}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 rounded-md bg-[#C8FF2E] px-3.5 py-2 text-xs font-semibold text-[#080A04] hover:bg-[#D6FF5C] cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Reload StudyOS
            </button>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: '' })}
              className="rounded-md border border-[#F4F3EF]/[0.12] bg-[#161A21] px-3.5 py-2 text-xs font-medium text-[#F4F3EF] hover:bg-[#1C212B] cursor-pointer"
            >
              Try to continue
            </button>
          </div>
        </div>
      </div>
    );
  }
}
