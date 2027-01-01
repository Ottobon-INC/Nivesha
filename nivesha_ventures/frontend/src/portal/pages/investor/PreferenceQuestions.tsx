import { useMemo } from 'react';
import { InvestorOnboarding } from '../../../features/investor/InvestorOnboarding';
import type { QuestionnaireApi } from '../../../features/investor/InvestorOnboarding';
import type { User as FormUser } from '../../../shared/types';
import { authorizedJson } from '../../services/session';
import type { AuthenticatedUser } from '../../services/session';

interface PreferenceQuestionsProps {
  investor: AuthenticatedUser;
  token: string;
  onSaved: () => void;
  onClose: () => void;
}

/** The step-by-step questions, inside the investor dashboard. */
export function PreferenceQuestions({ investor, token, onSaved, onClose }: PreferenceQuestionsProps) {
  const api = useMemo<QuestionnaireApi>(() => {
    const post = <T,>(url: string, body: unknown) =>
      authorizedJson<T>(url, token, { method: 'POST', body: JSON.stringify(body) });
    return {
      getQuestions: () => authorizedJson('/api/onboarding/questions?v1_only=true&stage=investor_discovery', token),
      getProfile: () => authorizedJson('/api/mandates/investor-profile', token),
      getPreferences: () => authorizedJson('/api/mandates/me', token),
      analyze: (answers, note) => post('/api/mandates/onboarding/analyze', { answers, natural_language_note: note }),
      submit: (answers, confirmed, summary) =>
        post('/api/mandates/onboarding/submit', { answers, confirmed_mandate: confirmed, ai_summary: summary }),
    };
  }, [token]);

  return (
    <InvestorOnboarding
      currentUser={investor as unknown as FormUser}
      api={api}
      backLabel="Back to preferences"
      onComplete={onSaved}
      onCancel={onClose}
      onOpenLogin={onClose}
    />
  );
}
