import React from 'react';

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
    const raw = error?.message || 'Unexpected application error.';
    let safeMessage = raw;
    if (raw.startsWith('{') && raw.includes('"operationType"')) {
      try {
        const parsed = JSON.parse(raw) as {
          error?: string;
          operationType?: string;
          path?: string | null;
        };
        safeMessage = [
          parsed.error || 'Database operation failed.',
          parsed.operationType ? `Operation: ${parsed.operationType}` : '',
          parsed.path ? `Path: ${parsed.path}` : '',
        ]
          .filter(Boolean)
          .join(' · ');
      } catch {
        safeMessage = 'An application error occurred while syncing workspace data.';
      }
    }
    return {
      hasError: true,
      message: safeMessage,
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#050505] p-6 text-white">
          <div className="w-full max-w-lg rounded-lg border border-rose-500/40 bg-[#0B0B0E] p-6">
            <h1 className="font-display text-lg font-semibold text-white">
              WorkBench Runtime Notice
            </h1>
            <p className="mt-2 font-mono text-xs leading-relaxed text-rose-300 break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 rounded-md bg-[#FF5516] px-4 py-2 text-xs font-medium text-white hover:bg-[#FF6A33]"
            >
              Reload WorkBench
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
