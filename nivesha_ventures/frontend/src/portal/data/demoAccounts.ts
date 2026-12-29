import { LoginRole } from '../pages/RoleLoginPage';

export type BackendRole = 'REVIEWER' | 'FOUNDER' | 'INVESTOR';

export interface DemoAccount {
  portalRole: LoginRole;
  backendRole: BackendRole;
  id: string;
  name: string;
  firm: string;
  title: string;
  email: string;
  badge: string;
  subtitle: string;
}

export const DEMO_PASSWORD = 'password123';

export const PORTAL_TO_BACKEND_ROLE: Record<LoginRole, BackendRole> = {
  admin: 'REVIEWER',
  founder: 'FOUNDER',
  investor: 'INVESTOR',
};

export const DEMO_ACCOUNTS: DemoAccount[] = [
  {
    portalRole: 'admin',
    backendRole: 'REVIEWER',
    id: 'usr-reviewer-01',
    name: 'Platform Review Desk',
    firm: 'Nivesha Ventures',
    title: 'Head of Due Diligence & Facilitation',
    email: 'reviewer@nivesha.in',
    badge: 'Reviewer Desk',
    subtitle: 'Independent Diligence, Audit & Introduction Clearances',
  },
  {
    portalRole: 'founder',
    backendRole: 'FOUNDER',
    id: 'usr-founder-film',
    name: 'Raghavendra Rao',
    firm: "Vayuputra Productions ('Garuda')",
    title: 'Managing Producer & Director',
    email: 'film.producer@nivesha.in',
    badge: 'Film Production',
    subtitle: '₹12 Cr Mythological Epic • Fractional Equity Units',
  },
  {
    portalRole: 'founder',
    backendRole: 'FOUNDER',
    id: 'usr-founder-shoe',
    name: 'Vikramaditya Sahni',
    firm: 'StrideCraft Footwear (Aethel)',
    title: 'Chief Executive & Founder',
    email: 'footwear.founder@nivesha.in',
    badge: 'Consumer Brand',
    subtitle: '₹3 Cr D2C Scaling • Celebrity Rev-Share Line',
  },
  {
    portalRole: 'founder',
    backendRole: 'FOUNDER',
    id: 'usr-founder-debt',
    name: 'Suresh Chandra Patra',
    firm: 'Apex Precision Engineering',
    title: 'Managing Director',
    email: 'debt.founder@nivesha.in',
    badge: 'Secured Debt',
    subtitle: '₹25L at 18% p.a. • Pledged 3 BHK Flat (4.6x Cover)',
  },
  {
    portalRole: 'founder',
    backendRole: 'FOUNDER',
    id: 'usr-founder-logistics',
    name: 'Sravani Reddy',
    firm: 'GramaBlink Logistics',
    title: 'Founder & CEO',
    email: 'logistics.founder@nivesha.in',
    badge: 'Rural Logistics',
    subtitle: '₹75L • Tier-3 Quick Delivery • DWACRA SHG Hubs',
  },
  {
    portalRole: 'founder',
    backendRole: 'FOUNDER',
    id: 'usr-founder-healthcare',
    name: 'Dr. Hariprasad Varma',
    firm: 'Varma Multispeciality Care',
    title: 'Medical Director & Senior Surgeon',
    email: 'healthcare.founder@nivesha.in',
    badge: 'Healthcare',
    subtitle: '₹5 Cr • 50% Equity Buyout & Digital Cath Lab',
  },
  {
    portalRole: 'founder',
    backendRole: 'FOUNDER',
    id: 'usr-founder-realestate',
    name: 'Karthik Narayana',
    firm: 'Suryam Meadows Layout',
    title: 'Managing Partner',
    email: 'realestate.founder@nivesha.in',
    badge: 'Real Estate',
    subtitle: '₹4 Cr Project Finance • 18-Acre Plotted Layout',
  },
  {
    portalRole: 'founder',
    backendRole: 'FOUNDER',
    id: 'usr-founder-restaurant',
    name: 'Arvind Nair',
    firm: 'The Malabar Coast Kitchen',
    title: 'Founder & Managing Operator',
    email: 'founder@malabarcoast.in',
    badge: 'Hospitality',
    subtitle: '₹20L • Revenue-Share Loan for Koramangala Outlet',
  },
  {
    portalRole: 'investor',
    backendRole: 'INVESTOR',
    id: 'usr-investor-01',
    name: 'Rohan Varma',
    firm: 'Varma Capital Partners',
    title: 'Managing Partner',
    email: 'investor@peakindia.vc',
    badge: 'Growth & Credit',
    subtitle: 'Growth & Credit Fund (₹10L – ₹2Cr tickets)',
  },
  {
    portalRole: 'investor',
    backendRole: 'INVESTOR',
    id: 'usr-investor-02',
    name: 'Siddharth Rao',
    firm: 'TechAlpha Capital',
    title: 'General Partner',
    email: 'siddharth@techalpha.vc',
    badge: 'Enterprise SaaS',
    subtitle: 'Pure-play early stage SaaS & AI equity investor',
  },
  {
    portalRole: 'investor',
    backendRole: 'INVESTOR',
    id: 'usr-investor-03',
    name: 'Meera Nair',
    firm: 'Nair Family Office',
    title: 'Investment Director',
    email: 'meera@nairfamilyoffice.in',
    badge: 'Family Office',
    subtitle: 'Hands-off wealth office seeking fixed-yield deals',
  },
];
