import { RoleLoginPage, RoleLoginSuccessPayload } from './RoleLoginPage';

export function FounderLoginPage({
  onLoginSuccess,
}: {
  onLoginSuccess?: (payload: RoleLoginSuccessPayload) => void;
}) {
  return (
    <RoleLoginPage
      config={{
        role: 'founder',
        badgeLabel: 'Founder Portal',
        title: 'Founder Sign In',
        subtitle: 'Sign in to continue onboarding, story building, and investor readiness.',
        emailLabel: 'Founder Email',
        emailPlaceholder: 'founder@venture.com',
        submitLabel: 'Sign In as Founder',
      }}
      onLoginSuccess={onLoginSuccess}
    />
  );
}
