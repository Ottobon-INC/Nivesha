import { FormEvent, useState } from 'react';
import { LoginResult, registerWithNiveshaAuth } from '../services/authClient';

const COPY = {
  founder: {
    badge: 'For founders',
    subtitle: 'Set up your account. Our team prepares your venture profile together with you.',
    firmLabel: 'Company name (optional)',
    submit: 'Create Founder Account',
  },
  investor: {
    badge: 'For investors',
    subtitle: 'Set up your account, then tell us what you are looking for.',
    firmLabel: 'Firm or company (optional)',
    submit: 'Create Investor Account',
  },
};

export function JoinPage({
  role,
  onJoined,
  onSignIn,
}: {
  role: 'founder' | 'investor';
  onJoined: (result: LoginResult) => void;
  onSignIn: () => void;
}) {
  const [fullName, setFullName] = useState('');
  const [firm, setFirm] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const copy = COPY[role];

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (loading) return;
    if (!fullName.trim()) return setError('Enter your full name.');
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError('Enter a valid email address.');
    if (password.length < 8) return setError('Use a password with at least 8 characters.');

    setError(null);
    setLoading(true);
    try {
      onJoined(await registerWithNiveshaAuth({ portalRole: role, fullName, firmOrCompany: firm, email, password }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Your account could not be created. Please try again.');
      setLoading(false);
    }
  };

  return (
    <>
      <section className="login-card" aria-labelledby={`join-heading-${role}`}>
        <span className={`role-badge role-badge--${role}`}>{copy.badge}</span>
        <h2 id={`join-heading-${role}`} className="login-title">
          Create your account
        </h2>
        <p className="login-subtitle">{copy.subtitle}</p>

        <form className="login-form" onSubmit={handleSubmit} noValidate>
          <div className="field-group">
            <label className="field-label" htmlFor="join-name">Full name</label>
            <input
              id="join-name"
              className="field-input"
              autoComplete="name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              required
            />
          </div>
          <div className="field-group">
            <label className="field-label" htmlFor="join-firm">{copy.firmLabel}</label>
            <input
              id="join-firm"
              className="field-input"
              autoComplete="organization"
              value={firm}
              onChange={(e) => setFirm(e.target.value)}
            />
          </div>
          <div className="field-group">
            <label className="field-label" htmlFor="join-email">Email</label>
            <input
              id="join-email"
              className="field-input"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>
          <div className="field-group">
            <label className="field-label" htmlFor="join-password">Password (at least 8 characters)</label>
            <div className="password-wrap">
              <input
                id="join-password"
                className="field-input"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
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

          {error && (
            <div className="status-banner status-banner--error" role="alert">
              {error}
            </div>
          )}

          <button type="submit" className="submit-btn" disabled={loading}>
            {loading ? 'Creating your account...' : copy.submit}
          </button>
        </form>
      </section>
      <p className="access-switch">
        Already have an account?{' '}
        <button type="button" className="access-link" onClick={onSignIn}>
          Sign in
        </button>
      </p>
    </>
  );
}
