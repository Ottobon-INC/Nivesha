import { FormEvent, useState } from 'react';
import { DEMO_ACCOUNTS, DEMO_PASSWORD, DemoAccount } from '../data/demoAccounts';
import { LoginResult, loginWithNiveshaAuth } from '../services/authClient';

export type LoginRole = 'admin' | 'founder' | 'investor';

export interface RoleLoginConfig {
  role: LoginRole;
  badgeLabel: string;
  title: string;
  subtitle: string;
  emailLabel: string;
  emailPlaceholder: string;
  submitLabel: string;
}

export interface RoleLoginSuccessPayload extends LoginResult {
  portalRole: LoginRole;
}

export function RoleLoginPage({
  config,
  onLoginSuccess,
}: {
  config: RoleLoginConfig;
  onLoginSuccess?: (payload: RoleLoginSuccessPayload) => void;
}) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberSession, setRememberSession] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submittedNotice, setSubmittedNotice] = useState<string | null>(null);

  const roleDemoAccounts = DEMO_ACCOUNTS.filter((acc) => acc.portalRole === config.role);

  const authenticate = async (targetEmail: string, targetPassword: string) => {
    setErrorMessage(null);
    setSubmittedNotice(null);

    const trimmedEmail = targetEmail.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setErrorMessage('Enter a valid email address.');
      return;
    }
    if (targetPassword.length < 8) {
      setErrorMessage('Password must be at least 8 characters.');
      return;
    }

    setLoading(true);
    try {
      const result = await loginWithNiveshaAuth({
        portalRole: config.role,
        email: trimmedEmail,
        password: targetPassword,
        rememberSession,
      });

      if (onLoginSuccess) {
        onLoginSuccess({ ...result, portalRole: config.role });
        return;
      }

      const modeLabel = result.authMode === 'backend' ? 'Live Backend Auth' : 'Offline Demo Data';
      setSubmittedNotice(
        `Signed in as ${result.user.full_name} (${result.user.email}) via ${modeLabel}.`,
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Sign-in failed. Please verify your credentials.',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await authenticate(email, password);
  };

  const handleDemoClick = async (account: DemoAccount) => {
    setEmail(account.email);
    setPassword(DEMO_PASSWORD);
    await authenticate(account.email, DEMO_PASSWORD);
  };

  return (
    <section className="login-card" aria-labelledby={`login-heading-${config.role}`}>
      <span className={`role-badge role-badge--${config.role}`}>{config.badgeLabel}</span>
      <h2 id={`login-heading-${config.role}`} className="login-title">
        {config.title}
      </h2>
      <p className="login-subtitle">{config.subtitle}</p>

      {roleDemoAccounts.length > 0 && (
        <div className="demo-panel">
          <div className="demo-panel-header">
            <span className="demo-panel-title">Quick Login (Nivesha Demo Data)</span>
            <span className="demo-panel-hint">Click to sign in</span>
          </div>
          <div className="demo-grid">
            {roleDemoAccounts.map((acc) => (
              <button
                key={acc.email}
                type="button"
                className="demo-card-btn"
                disabled={loading}
                onClick={() => handleDemoClick(acc)}
                title={`${acc.name} (${acc.email}) — ${acc.subtitle}`}
              >
                <span className="demo-card-name">{acc.name}</span>
                <span className="demo-card-badge">{acc.badge}</span>
                <span className="demo-card-firm">{acc.firm}</span>
              </button>
            ))}
          </div>
          <div className="demo-divider">
            <span>or enter credentials</span>
          </div>
        </div>
      )}

      <form className="login-form" onSubmit={handleSubmit} noValidate>
        <div className="field-group">
          <label className="field-label" htmlFor={`email-${config.role}`}>
            {config.emailLabel}
          </label>
          <input
            id={`email-${config.role}`}
            className="field-input"
            type="email"
            autoComplete="username"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder={config.emailPlaceholder}
            required
          />
        </div>

        <div className="field-group">
          <label className="field-label" htmlFor={`password-${config.role}`}>
            Password
          </label>
          <div className="password-wrap">
            <input
              id={`password-${config.role}`}
              className="field-input"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter password"
              required
            />
            <button
              type="button"
              className="toggle-password-btn"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
            >
              {showPassword ? 'Hide' : 'Show'}
            </button>
          </div>
        </div>

        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={rememberSession}
            onChange={(e) => setRememberSession(e.target.checked)}
          />
          Keep me signed in on this device
        </label>

        {errorMessage && (
          <div className="status-banner status-banner--error" role="alert">
            {errorMessage}
          </div>
        )}

        {submittedNotice && (
          <div className="status-banner status-banner--success" role="status">
            {submittedNotice}
          </div>
        )}

        <button type="submit" className="submit-btn" disabled={loading}>
          {loading ? 'Signing In...' : config.submitLabel}
        </button>
      </form>
    </section>
  );
}
