import {
  User,
  UserRole,
  VentureCard,
  VentureDetail,
  InvestorMandate,
  Connection,
  Message,
  OnboardingQuestion,
  FounderProfile,
  OnboardingAnalysisResult,
  InvestorProfile,
  InvestorAnalysisResult,
  RecommendedVentureMatch,
  AIChatResponse,
  AIChatMessage,
  MatchCase,
  AppointmentRequest,
  PlatformConfig,
  ReviewStage,
  AppointmentStatus,
} from './types';
import { SEED_VENTURES, SEED_MATCH_CASES, SEED_MANDATE_ROHAN } from './fallbackData';
import { DEMO_ACCOUNTS } from './demoAccounts';
import { clearFounderSessionState } from '../features/founder/founderSessionStore';

function readEnvFlag(key: string): string | undefined {
  const metaEnv = typeof import.meta !== 'undefined' ? (import.meta as unknown as { env?: Record<string, string | undefined> }).env : undefined;
  if (metaEnv && key in metaEnv) return metaEnv[key];
  const procEnv = (globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process?.env;
  return procEnv?.[key];
}

export class ApiError extends Error {
  public readonly status: number;
  public readonly detail?: unknown;

  constructor(status: number, message: string, detail?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.detail = detail;
  }
}

const API_BASE =
  (readEnvFlag('VITE_API_BASE_URL') || '').trim().replace(/\/$/, '') ||
  'http://localhost:8000/api';

export class Api {
  private static token: string | null =
    typeof localStorage !== 'undefined' ? localStorage.getItem('nv_token') : null;
  private static currentUser: User | null = null;

  public static setToken(token: string | null) {
    this.token = token;
    if (typeof localStorage === 'undefined') return;
    if (token) {
      localStorage.setItem('nv_token', token);
    } else {
      localStorage.removeItem('nv_token');
    }
  }

  public static getToken(): string | null {
    return this.token;
  }

  public static setCurrentUser(user: User | null) {
    this.currentUser = user;
    if (typeof localStorage === 'undefined') return;
    if (user) {
      localStorage.setItem('nv_user', JSON.stringify(user));
    } else {
      localStorage.removeItem('nv_user');
    }
  }

  public static getCurrentUser(): User | null {
    if (this.currentUser) return this.currentUser;
    if (typeof localStorage === 'undefined') return null;
    const stored = localStorage.getItem('nv_user');
    if (stored) {
      try {
        this.currentUser = JSON.parse(stored);
        return this.currentUser;
      } catch {
        return null;
      }
    }
    return null;
  }

  private static isOfflineDemoEnabled(): boolean {
    return readEnvFlag('VITE_ENABLE_OFFLINE_DEMO') === 'true';
  }

  private static handleOfflineFallback<T>(endpoint: string, options: RequestInit): T {
    if (endpoint === '/auth/login' || endpoint.startsWith('/auth/login')) {
      const body = options.body ? JSON.parse(options.body as string) : {};
      const email = String(body.email || '');
      const demo = DEMO_ACCOUNTS.find((d) => d.email.toLowerCase() === email.toLowerCase()) || DEMO_ACCOUNTS[0];
      const fallbackUser: User = {
        id: demo.role === 'INVESTOR' ? 'usr-investor-01' : 'usr-founder-01',
        email: demo.email,
        full_name: demo.name,
        role: demo.role,
        firm_or_company: demo.firm,
        created_at: new Date().toISOString(),
      };
      const token = 'simulated-token-for-' + demo.email;
      this.setToken(token);
      this.setCurrentUser(fallbackUser);
      return { access_token: token, user: fallbackUser } as unknown as T;
    }

    if (endpoint.startsWith('/auth/me')) {
      const u = this.getCurrentUser();
      if (u) return u as unknown as T;
      throw new ApiError(401, 'Not authenticated in offline demo mode.');
    }

    if (endpoint.startsWith('/ventures/') && !endpoint.startsWith('/ventures/me')) {
      const vId = endpoint.replace('/ventures/', '').split('?')[0];
      const v = SEED_VENTURES.find((item) => item.id === vId);
      if (v) return v as unknown as T;
    } else if (endpoint === '/ventures' || endpoint.startsWith('/ventures?')) {
      return SEED_VENTURES as unknown as T;
    } else if (endpoint.startsWith('/mandates/me')) {
      if (options.method === 'PATCH' && options.body && typeof localStorage !== 'undefined') {
        const patch = JSON.parse(options.body as string);
        const stored = localStorage.getItem('nv_mandate');
        const base = stored ? JSON.parse(stored) : SEED_MANDATE_ROHAN;
        const merged = { ...base, ...patch };
        localStorage.setItem('nv_mandate', JSON.stringify(merged));
        return merged as unknown as T;
      }
      const stored = typeof localStorage !== 'undefined' ? localStorage.getItem('nv_mandate') : null;
      return (stored ? JSON.parse(stored) : SEED_MANDATE_ROHAN) as unknown as T;
    } else if (endpoint.startsWith('/matches/recommended')) {
      return [] as unknown as T;
    } else if (endpoint.startsWith('/matches')) {
      return Object.values(SEED_MATCH_CASES) as unknown as T;
    }

    throw new ApiError(503, `Offline demo mode cannot serve ${endpoint}. Connect to the backend server.`);
  }

  private static async request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
    const headers = new Headers(options.headers || {});
    headers.set('Content-Type', 'application/json');

    if (this.token) {
      headers.set('Authorization', `Bearer ${this.token}`);
    }

    let res: Response;
    try {
      res = await fetch(`${API_BASE}${endpoint}`, {
        ...options,
        headers,
      });
    } catch (networkErr: unknown) {
      // Only genuine network failures (fetch TypeError) may use offline fallback when explicitly enabled.
      if (this.isOfflineDemoEnabled() && networkErr instanceof TypeError) {
        return this.handleOfflineFallback<T>(endpoint, options);
      }
      throw networkErr;
    }

    if (!res.ok) {
      if (res.status === 401) {
        this.logout();
      }
      let errorMsg = `Error ${res.status}`;
      let errorData: unknown;
      try {
        errorData = await res.json();
        const parsed = errorData as { detail?: string; message?: string };
        errorMsg = parsed.detail || parsed.message || errorMsg;
      } catch {
        // fallback to generic status message
      }
      throw new ApiError(res.status, errorMsg, errorData);
    }

    return res.json();
  }

  // Platform Config
  public static async getConfig(): Promise<PlatformConfig> {
    return this.request<PlatformConfig>('/config');
  }

  // Auth
  public static async login(email: string, password: string): Promise<{ access_token: string; user: User }> {
    const prevUserId = this.getCurrentUser()?.id;
    const res = await this.request<{ access_token: string; user: User }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    if (prevUserId && prevUserId !== res.user.id) {
      if (typeof localStorage !== 'undefined') localStorage.removeItem('nv_mandate');
      clearFounderSessionState();
    }
    this.setToken(res.access_token);
    this.setCurrentUser(res.user);
    return res;
  }

  public static async register(data: {
    email: string;
    password: string;
    full_name: string;
    role: UserRole;
    firm_or_company?: string;
  }): Promise<{ access_token: string; user: User }> {
    const prevUserId = this.getCurrentUser()?.id;
    const res = await this.request<{ access_token: string; user: User }>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(data),
    });
    if (prevUserId && prevUserId !== res.user.id) {
      if (typeof localStorage !== 'undefined') localStorage.removeItem('nv_mandate');
      clearFounderSessionState();
    }
    this.setToken(res.access_token);
    this.setCurrentUser(res.user);
    return res;
  }

  public static async getMe(): Promise<User> {
    const user = await this.request<User>('/auth/me');
    this.setCurrentUser(user);
    return user;
  }

  public static logout() {
    this.setToken(null);
    this.setCurrentUser(null);
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem('nv_mandate');
    }
    clearFounderSessionState();
  }

  // Ventures
  public static async getVentures(filters?: {
    sector?: string;
    stage?: string;
    min_ticket?: number;
    max_ticket?: number;
    search?: string;
  }): Promise<VentureCard[]> {
    const params = new URLSearchParams();
    if (filters?.sector && filters.sector !== 'all') params.append('sector', filters.sector);
    if (filters?.stage && filters.stage !== 'all') params.append('stage', filters.stage);
    if (filters?.min_ticket) params.append('min_ticket', filters.min_ticket.toString());
    if (filters?.max_ticket) params.append('max_ticket', filters.max_ticket.toString());
    if (filters?.search) params.append('search', filters.search);

    const queryStr = params.toString() ? `?${params.toString()}` : '';
    return this.request<VentureCard[]>(`/ventures${queryStr}`);
  }

  public static async getVentureDetail(id: string): Promise<VentureDetail> {
    return this.request<VentureDetail>(`/ventures/${id}`);
  }

  public static async getMyVentures(): Promise<VentureDetail[]> {
    return this.request<VentureDetail[]>('/ventures/me');
  }

  public static async getMyVenture(): Promise<VentureDetail> {
    return this.request<VentureDetail>('/ventures/me/current');
  }

  public static async createVenture(data: Partial<VentureDetail>): Promise<VentureDetail> {
    return this.request<VentureDetail>('/ventures', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  public static async updateMyVenture(id: string, data: Partial<VentureDetail>): Promise<VentureDetail> {
    return this.request<VentureDetail>(`/ventures/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  public static async addImageToVenture(
    ventureId: string,
    imageUrl: string,
    caption?: string,
    setAsHero: boolean = false
  ): Promise<VentureDetail> {
    return this.request<VentureDetail>(`/ventures/${ventureId}/images`, {
      method: 'POST',
      body: JSON.stringify({ image_url: imageUrl, caption, set_as_hero: setAsHero }),
    });
  }

  // Investor Mandates
  public static async getMyMandate(): Promise<InvestorMandate> {
    return this.request<InvestorMandate>('/mandates/me');
  }

  public static async updateMyMandate(data: Partial<InvestorMandate>): Promise<InvestorMandate> {
    return this.request<InvestorMandate>('/mandates/me', {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  public static async getAllMandates(): Promise<InvestorMandate[]> {
    return this.request<InvestorMandate[]>('/mandates');
  }

  // Matching Engine
  public static async runMatchAssessment(ventureId: string, mandateId?: string): Promise<MatchCase> {
    return this.request<MatchCase>('/matches/run', {
      method: 'POST',
      body: JSON.stringify({ venture_id: ventureId, mandate_id: mandateId }),
    });
  }

  public static async getMatchCases(): Promise<MatchCase[]> {
    return this.request<MatchCase[]>('/matches');
  }

  public static async getRecommendedMatches(): Promise<RecommendedVentureMatch[]> {
    return this.request<RecommendedVentureMatch[]>('/matches/recommended');
  }

  public static async getMatchCase(id: string): Promise<MatchCase> {
    return this.request<MatchCase>(`/matches/${id}`);
  }

  public static async updateMatchReviewStage(id: string, stage: ReviewStage): Promise<MatchCase> {
    return this.request<MatchCase>(`/matches/${id}/review?stage=${stage}`, {
      method: 'PATCH',
    });
  }

  // Appointments
  public static async createAppointment(data: {
    venture_id: string;
    match_case_id?: string | null;
    meeting_purpose: string;
    sharing_scope?: string;
    preferred_times?: string[];
    notes?: string;
  }): Promise<AppointmentRequest> {
    return this.request<AppointmentRequest>('/appointments', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  public static async getAppointments(): Promise<AppointmentRequest[]> {
    return this.request<AppointmentRequest[]>('/appointments');
  }

  public static async updateAppointmentStatus(id: string, status: AppointmentStatus): Promise<AppointmentRequest> {
    return this.request<AppointmentRequest>(`/appointments/${id}/status?status=${status}`, {
      method: 'PATCH',
    });
  }

  // Connections
  public static async getConnections(): Promise<Connection[]> {
    return this.request<Connection[]>('/connections');
  }

  public static async requestConnection(ventureId: string, note?: string): Promise<Connection> {
    return this.request<Connection>('/connections/request', {
      method: 'POST',
      body: JSON.stringify({ venture_id: ventureId, note }),
    });
  }

  public static async submitConsent(connectionId: string, consent: boolean): Promise<Connection> {
    return this.request<Connection>(`/connections/${connectionId}/consent`, {
      method: 'POST',
      body: JSON.stringify({ consent }),
    });
  }

  // Messaging (1-on-1 Chat)
  public static async getMessages(connectionId: string): Promise<Message[]> {
    return this.request<Message[]>(`/connections/${connectionId}/messages`);
  }

  public static async sendMessage(connectionId: string, content: string): Promise<Message> {
    return this.request<Message>(`/connections/${connectionId}/messages`, {
      method: 'POST',
      body: JSON.stringify({ content }),
    });
  }

  public static async getUnreadMessages(): Promise<Message[]> {
    return this.request<Message[]>('/connections/messages/unread');
  }

  // AI Assistant Chatbot
  public static async sendAIChat(
    message: string,
    context: 'INVESTOR' | 'FOUNDER' | 'REVIEWER',
    ventureId?: string,
    history: AIChatMessage[] = [],
    perspective: 'AUTO' | 'FOUNDER' | 'INVESTOR' | 'BOTH' = 'AUTO'
  ): Promise<AIChatResponse> {
    return this.request<AIChatResponse>('/ai/chat', {
      method: 'POST',
      body: JSON.stringify({ message, context, perspective, venture_id: ventureId, history }),
    });
  }

  // Onboarding Questions & Founder Discovery
  public static async getOnboardingQuestions(
    v1Only: boolean = true,
    stage: 'founder_discovery' | 'investor_discovery' = 'founder_discovery'
  ): Promise<OnboardingQuestion[]> {
    return this.request<OnboardingQuestion[]>(`/onboarding/questions?v1_only=${v1Only}&stage=${stage}`);
  }

  // Investor Onboarding & Profile
  public static async analyzeInvestorOnboarding(
    answers: Record<string, any>,
    naturalLanguageNote?: string
  ): Promise<InvestorAnalysisResult> {
    return this.request<InvestorAnalysisResult>('/mandates/onboarding/analyze', {
      method: 'POST',
      body: JSON.stringify({ answers, natural_language_note: naturalLanguageNote }),
    });
  }

  public static async submitInvestorOnboarding(
    answers: Record<string, any>,
    confirmedMandate: Record<string, any>,
    aiSummary?: string
  ): Promise<{ status: string; investor_profile: InvestorProfile; mandate: InvestorMandate }> {
    return this.request('/mandates/onboarding/submit', {
      method: 'POST',
      body: JSON.stringify({ answers, confirmed_mandate: confirmedMandate, ai_summary: aiSummary }),
    });
  }

  public static async getInvestorProfile(): Promise<InvestorProfile> {
    return this.request<InvestorProfile>('/mandates/investor-profile');
  }

  public static async updateInvestorProfile(
    data: Partial<InvestorProfile>
  ): Promise<InvestorProfile> {
    return this.request<InvestorProfile>('/mandates/investor-profile', {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  public static async getFounderProfile(): Promise<FounderProfile> {
    return this.request<FounderProfile>('/onboarding/founder-profile');
  }

  public static async updateFounderProfile(
    data: Partial<FounderProfile>
  ): Promise<FounderProfile> {
    return this.request<FounderProfile>('/onboarding/founder-profile', {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  public static async analyzeOnboardingAnswers(
    answers: Record<string, any>
  ): Promise<OnboardingAnalysisResult> {
    return this.request<OnboardingAnalysisResult>('/onboarding/analyze', {
      method: 'POST',
      body: JSON.stringify({ answers }),
    });
  }

  public static async submitOnboardingAnswers(
    answers: Record<string, any>,
    aiSummary?: string
  ): Promise<any> {
    return this.request<any>('/onboarding/submit', {
      method: 'POST',
      body: JSON.stringify({ answers, ai_summary: aiSummary }),
    });
  }

  // Dev tools
  public static async resetDevDatabase(): Promise<any> {
    return this.request<any>('/dev/reset', { method: 'POST' });
  }
}
