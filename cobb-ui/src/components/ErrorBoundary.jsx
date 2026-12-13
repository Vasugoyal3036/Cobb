import React from 'react';

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null, errorInfo: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true };
  }

  componentDidCatch(error, errorInfo) {
    this.setState({
      error: error,
      errorInfo: errorInfo
    });
    console.error("ErrorBoundary caught an error", error, errorInfo);
  }

  handleRetryView = () => {
    this.setState({ hasError: false, error: null, errorInfo: null });
  };

  handleResetAndReload = () => {
    try {
      // Preserve critical store/printer identity across cache resets
      const preserveKeys = [
        'cobb_active_store',
        'activeStoreId',
        'storeId',
        'cobb_printer_config',
        'cobb_device_id',
        'cobb_dark_mode',
        'cobb_api_base',
      ];
      const preserved = {};
      for (const k of preserveKeys) {
        const val = localStorage.getItem(k);
        if (val !== null) preserved[k] = val;
      }
      localStorage.clear();
      for (const [k, v] of Object.entries(preserved)) {
        localStorage.setItem(k, v);
      }
      sessionStorage.clear();
      if ('caches' in window) {
        caches.keys().then(keys => keys.forEach(k => caches.delete(k)));
      }
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.getRegistrations().then(regs => regs.forEach(r => r.unregister()));
      }
    } catch (e) {}
    window.location.href = window.location.origin + '?reset=' + Date.now();
  };

  render() {
    if (this.state.hasError) {
      if (this.props.inline) {
        return (
          <div style={{
            padding: '2rem 1.25rem',
            margin: '1rem auto',
            maxWidth: '520px',
            backgroundColor: '#0f172a',
            color: '#f8fafc',
            border: '1px solid rgba(239, 68, 68, 0.35)',
            borderRadius: '1rem',
            textAlign: 'center',
            fontFamily: 'system-ui, -apple-system, sans-serif'
          }}>
            <div style={{ fontSize: '1.5rem', marginBottom: '0.5rem' }}>⚠️</div>
            <h3 style={{ fontSize: '1.05rem', fontWeight: 800, margin: '0 0 0.4rem' }}>
              {this.props.sectionName ? `${this.props.sectionName} hit a temporary error` : 'This section hit a temporary error'}
            </h3>
            <p style={{ fontSize: '0.82rem', color: '#94a3b8', margin: '0 0 1rem' }}>
              Other tabs and billing remain unaffected. Retry loading this view or return to Dashboard.
            </p>
            {this.state.error && (
              <div style={{
                background: '#020617',
                border: '1px solid #334155',
                borderRadius: '0.5rem',
                padding: '0.5rem 0.75rem',
                textAlign: 'left',
                fontSize: '0.72rem',
                color: '#f87171',
                fontFamily: 'monospace',
                marginBottom: '1rem',
                maxHeight: '90px',
                overflowY: 'auto',
                wordBreak: 'break-all'
              }}>
                {this.state.error.toString()}
              </div>
            )}
            <div style={{ display: 'flex', gap: '0.6rem', justifyContent: 'center', flexWrap: 'wrap' }}>
              <button
                onClick={this.handleRetryView}
                style={{
                  padding: '0.55rem 1rem',
                  borderRadius: '0.65rem',
                  backgroundColor: '#2563eb',
                  color: '#ffffff',
                  fontWeight: 700,
                  fontSize: '0.82rem',
                  border: 'none',
                  cursor: 'pointer'
                }}
              >
                ↻ Retry View
              </button>
              {this.props.onResetToHome && (
                <button
                  onClick={() => { this.handleRetryView(); this.props.onResetToHome(); }}
                  style={{
                    padding: '0.55rem 1rem',
                    borderRadius: '0.65rem',
                    backgroundColor: '#334155',
                    color: '#f8fafc',
                    fontWeight: 700,
                    fontSize: '0.82rem',
                    border: 'none',
                    cursor: 'pointer'
                  }}
                >
                  Go to Dashboard
                </button>
              )}
            </div>
          </div>
        );
      }

      return (
        <div style={{
          minHeight: '100vh',
          backgroundColor: '#020617',
          color: '#f8fafc',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '2rem',
          fontFamily: 'system-ui, -apple-system, sans-serif'
        }}>
          <div style={{
            maxWidth: '480px',
            width: '100%',
            backgroundColor: '#0f172a',
            border: '1px solid #1e293b',
            borderRadius: '1.5rem',
            padding: '2rem',
            textAlign: 'center',
            boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5)'
          }}>
            <div style={{
              width: '4rem',
              height: '4rem',
              borderRadius: '1rem',
              backgroundColor: 'rgba(239, 68, 68, 0.15)',
              border: '1px solid rgba(239, 68, 68, 0.3)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              margin: '0 auto 1.25rem',
              fontSize: '1.75rem'
            }}>
              ⚠️
            </div>
            <h2 style={{ fontSize: '1.25rem', fontWeight: 800, margin: '0 0 0.5rem', color: '#ffffff' }}>
              Something went wrong.
            </h2>
            <p style={{ fontSize: '0.875rem', color: '#94a3b8', margin: '0 0 1.5rem', lineHeight: 1.5 }}>
              A temporary runtime issue occurred while loading this view. Click below to reload or reset your browser cache.
            </p>

            {this.state.error && (
              <div style={{
                background: '#020617',
                border: '1px solid #334155',
                borderRadius: '0.75rem',
                padding: '0.75rem',
                textAlign: 'left',
                fontSize: '0.75rem',
                color: '#f87171',
                fontFamily: 'monospace',
                marginBottom: '1.5rem',
                maxHeight: '120px',
                overflowY: 'auto',
                wordBreak: 'break-all'
              }}>
                {this.state.error.toString()}
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
              <button
                onClick={() => window.location.reload()}
                style={{
                  padding: '0.75rem 1rem',
                  borderRadius: '0.75rem',
                  backgroundColor: '#2563eb',
                  color: '#ffffff',
                  fontWeight: 700,
                  fontSize: '0.875rem',
                  border: 'none',
                  cursor: 'pointer'
                }}
              >
                ↻ Reload
              </button>
              <button
                onClick={this.handleResetAndReload}
                style={{
                  padding: '0.75rem 1rem',
                  borderRadius: '0.75rem',
                  backgroundColor: '#334155',
                  color: '#f8fafc',
                  fontWeight: 700,
                  fontSize: '0.875rem',
                  border: 'none',
                  cursor: 'pointer'
                }}
              >
                Clear Cache
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
