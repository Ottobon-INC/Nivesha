import { RoleLoginPage, RoleLoginSuccessPayload } from './RoleLoginPage';

export function InvestorLoginPage({
  onLoginSuccess,
}: {
  onLoginSuccess?: (payload: RoleLoginSuccessPayload) => void;
}) {
  return (
    <RoleLoginPage
      config={{
        role: 'investor',
        badgeLabel: 'Investor Portal',
        title: 'Investor Sign In',
        subtitle: 'Sign in to review matched opportunities, mandates, and diligence access.',
        emailLabel: 'Investor Email',
        emailPlaceholder: 'investor@fund.com',
        submitLabel: 'Sign In as Investor',
      }}
      onLoginSuccess={onLoginSuccess}
    />
  );
}
