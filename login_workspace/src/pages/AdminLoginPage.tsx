import { RoleLoginPage, RoleLoginSuccessPayload } from './RoleLoginPage';

export function AdminLoginPage({
  onLoginSuccess,
}: {
  onLoginSuccess?: (payload: RoleLoginSuccessPayload) => void;
}) {
  return (
    <RoleLoginPage
      config={{
        role: 'admin',
        badgeLabel: 'Admin Portal',
        title: 'Admin Sign In',
        subtitle: 'Sign in to manage platform review workflows, approvals, and oversight.',
        emailLabel: 'Admin Email',
        emailPlaceholder: 'admin@company.com',
        submitLabel: 'Sign In as Admin',
      }}
      onLoginSuccess={onLoginSuccess}
    />
  );
}
