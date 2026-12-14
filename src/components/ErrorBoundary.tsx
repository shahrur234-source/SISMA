import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

function parseFriendlyErrorMessage(error: Error | null): string {
  if (!error) return 'Terjadi kendala saat memuat aplikasi. Silakan muat ulang halaman.';
  const raw = error.message || '';
  try {
    const parsed = JSON.parse(raw) as {
      error?: string;
      operationType?: string;
      path?: string | null;
    };
    if (parsed && typeof parsed.error === 'string') {
      if (
        parsed.error.toLowerCase().includes('permission') ||
        parsed.error.toLowerCase().includes('insufficient')
      ) {
        return 'Akses ke data Firebase dibatasi untuk akun ini. Pastikan Anda masuk dengan akun Google yang berwenang.';
      }
      return `Kendala sinkronisasi Firebase (${parsed.operationType || 'akses'}): ${parsed.error}`;
    }
  } catch {
    // Non-JSON runtime error
  }
  return 'Terjadi kendala tak terduga pada aplikasi. Silakan muat ulang halaman.';
}

export class ErrorBoundary extends React.Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      message: '',
    };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: parseFriendlyErrorMessage(error),
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('SISMA ErrorBoundary:', error, info.componentStack);
  }

  handleReload = (): void => {
    window.location.reload();
  };

  render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#ecf0f5] flex items-center justify-center p-6">
          <div className="w-full max-w-md bg-white rounded-2xl shadow-md border border-slate-200 p-6 text-center space-y-4">
            <div className="w-12 h-12 mx-auto rounded-full bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <div className="space-y-1.5">
              <h1 className="text-base font-bold text-[#222d32]">
                Kendala Memuat Aplikasi
              </h1>
              <p className="text-xs text-slate-600 leading-relaxed">
                {this.state.message}
              </p>
            </div>
            <button
              type="button"
              onClick={this.handleReload}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#0f72c3] hover:bg-[#0c5da1] text-white text-xs font-semibold shadow-sm cursor-pointer transition-colors"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Muat Ulang Aplikasi</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
