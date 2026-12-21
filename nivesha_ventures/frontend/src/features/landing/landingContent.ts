export type VisitorRole = 'FOUNDER' | 'INVESTOR';

export type IndustryKey =
  | 'film'
  | 'manufacturing'
  | 'real_estate'
  | 'technology';

export interface RoleOpeningCopy {
  eyebrow: string;
  heading: string;
  paragraphs: string[];
  ctaLabel: string;
}

export interface HowItWorksStep {
  number: string;
  title: string;
  body: string;
}

export interface RoleHowItWorksCopy {
  label?: string;
  eyebrow: string;
  heading: string;
  steps: HowItWorksStep[];
}

export interface IndustryCopy {
  key: IndustryKey;
  label: string;
  example: string;
  founderQuestion: string;
  investorQuestion: string;
  lookAt: string;
}

export interface DisclosureStage {
  number: string;
  title: string;
  body: string;
}

export const CAPITAL_RANGE_OPTIONS = [
  'Under ₹1 Cr',
  '₹1–5 Cr',
  '₹5–25 Cr',
  'Above ₹25 Cr',
  'Prefer to discuss',
] as const;

export const TIMELINE_OPTIONS = [
  'Within 3 months',
  '3–6 months',
  '6–12 months',
  'Flexible',
] as const;

export const INVESTOR_INDUSTRY_OPTIONS = [
  'Film production',
  'Manufacturing',
  'Construction',
  'Technology startups',
  'Open to all',
] as const;

export const PRIVACY_NOTICE =
  'By sending this, you agree that Ottobon Ventures may use these details to contact you about your enquiry.';

export const PRIVACY_POLICY_URL: string | null = null;

export const LANDING_HERO_COPY = {
  brand: 'Ottobon Ventures',
  pageTitle: 'Ottobon Ventures — Indian Capital for Indian Industries',
  ariaLabel: 'Ottobon Ventures introduction',
  walkthroughAriaLabel: 'Ottobon Ventures walkthrough',
  headlineLead: 'Indian Capital',
  headlineItalic: 'for Indian Industries.',
  subheadline: 'Where good businesses meet the right investors.',
  methodLine:
    'Before any introduction, we look closely at both sides: the business behind the plan, and the capital behind the interest.',
  scrollCue: 'Scroll down',
  idleScrollCue: 'Keep scrolling',
  fallbackLink: 'How it works',
  exploreIndustriesLink: 'Explore industries',
} as const;

export const LANDING_OPENING_COPY: {
  chooseViewLabel: string;
  founderOption: string;
  investorOption: string;
  notSureOption: string;
  neutral: {
    heading: string;
    body: string;
    fallbackLink: string;
  };
  founder: RoleOpeningCopy;
  investor: RoleOpeningCopy;
  illustrationCaption: string;
} = {
  chooseViewLabel: 'Choose your view',
  founderOption: 'Founder',
  investorOption: 'Investor',
  notSureOption: 'Not sure yet',
  neutral: {
    heading: 'What makes an introduction worth your time?',
    body: "An investor's interest doesn't mean the money is ready, and a plan doesn't show everything behind it. Choose your view to see the questions we ask.",
    fallbackLink: 'How it works',
  },
  founder: {
    eyebrow: 'For Founders',
    heading: 'Is the investor ready when your business is?',
    paragraphs: [
      'An investor may like your business, but can they invest the amount you need, within the time you have? We ask before you meet.',
    ],
    ctaLabel: 'Discuss my funding needs',
  },
  investor: {
    eyebrow: 'For Investors',
    heading: 'What lies behind the proposal?',
    paragraphs: [
      'A proposal says what a business plans to do. Whether you invest from India or abroad, we help you see what it can actually show, how it operates where it is, and what could go wrong.',
    ],
    ctaLabel: 'Discuss my investment preferences',
  },
  illustrationCaption: 'Illustrative conversation — introductions happen only when both sides agree.',
};

export const LANDING_HOW_IT_WORKS: {
  neutral: {
    eyebrow: string;
    heading: string;
    body: string;
  };
  founder: RoleHowItWorksCopy;
  investor: RoleHowItWorksCopy;
  exploreLink: string;
} = {
  neutral: {
    eyebrow: 'Overview · Neutral view',
    heading: 'How it works',
    body: "Every founder and investor speaks with our team before any introduction. We look closely at the business, ask investors about their funds and timing, and share details only in stages, with the founder's approval.",
  },
  founder: {
    eyebrow: 'For Founders · How it works',
    heading: 'Meet investors who fit your funding needs.',
    steps: [
      {
        number: '01',
        title: "Tell us what you're building.",
        body: "A short description, how much you're raising and by when. No long forms or new pitch deck needed.",
      },
      {
        number: '02',
        title: 'Our team speaks with you.',
        body: 'A call or a meeting to understand your business and check the basics.',
      },
      {
        number: '03',
        title: 'You approve your summary.',
        body: 'We prepare an anonymous summary of your venture. Nothing is shared with investors until you approve it.',
      },
      {
        number: '04',
        title: 'We check the investors too.',
        body: 'Before an introduction, we ask about the amount, timing and conditions of their funds. Then you decide whether to meet.',
      },
    ],
  },
  investor: {
    label: 'Indian Localized Due Diligence',
    eyebrow: 'For Investors · How it works',
    heading: 'Look beyond the proposal before you meet.',
    steps: [
      {
        number: '01',
        title: 'Tell us what you look for.',
        body: 'Sectors, investment range and timing, from India or abroad.',
      },
      {
        number: '02',
        title: 'Our team speaks with you.',
        body: 'A call or a meeting to understand your preferences and readiness.',
      },
      {
        number: '03',
        title: 'Review anonymous summaries.',
        body: 'Each one approved by the founder, with no names or identifying details.',
      },
      {
        number: '04',
        title: 'Look closely before you meet.',
        body: 'What the records support, what rests on assumptions, and what local conditions could change the picture.',
      },
    ],
  },
  exploreLink: 'Explore industries',
};

// Visual order left-to-right matches the four arches in Scene 04:
// Film production -> Manufacturing -> Construction -> Technology startups
export const LANDING_INDUSTRIES: {
  tablistLabel: string;
  neutralHeading: string;
  neutralSub: string;
  founderHeading: string;
  investorHeading: string;
  disclaimer: string;
  lookAtLabel: string;
  forFoundersLabel: string;
  forInvestorsLabel: string;
  items: IndustryCopy[];
} = {
  tablistLabel: 'Industries',
  neutralHeading: 'Different businesses need different questions.',
  neutralSub: 'Choose an arch to see an example from both sides.',
  founderHeading: 'What will investors want to understand about your business?',
  investorHeading: 'Different businesses need different questions.',
  disclaimer: 'Illustrative examples · not live investment opportunities.',
  lookAtLabel: "What we'd look at:",
  forFoundersLabel: 'For founders',
  forInvestorsLabel: 'For investors',
  items: [
    {
      key: 'film',
      label: 'Film production',
      example: 'A producer is raising the balance needed to finish a film.',
      founderQuestion: "What happens to your schedule if an actor's dates change?",
      investorQuestion: 'How would a delayed release affect costs and recovery?',
      lookAt: 'Contracts, advances paid, the shooting schedule and distribution commitments.',
    },
    {
      key: 'manufacturing',
      label: 'Manufacturing',
      example: 'A footwear manufacturer wants to add a second production line.',
      founderQuestion: 'What orders would the new line help you fulfil?',
      investorQuestion: 'How much of the extra capacity is backed by confirmed orders?',
      lookAt: 'Purchase orders, past sales, equipment costs and key suppliers.',
    },
    {
      key: 'real_estate',
      label: 'Construction',
      example: 'A developer needs capital for the next phase of a project.',
      founderQuestion: 'What gives you the right to build, and what could stop you?',
      investorQuestion: 'Who controls the land, and what could delay completion?',
      lookAt:
        'Development agreements, approvals, site history and remaining costs. Legal questions go to a lawyer.',
    },
    {
      key: 'technology',
      label: 'Technology startups',
      example: 'A software company is growing after its first paying customers.',
      founderQuestion: 'What shows that customers will keep paying?',
      investorQuestion: 'How much of the revenue is likely to continue?',
      lookAt: 'Paid contracts versus pilots, renewals and customer concentration.',
    },
  ],
};

export interface DisclosureVariant {
  eyebrow: string;
  heading: string;
  stages: DisclosureStage[];
  trustStatement: string;
  trustNote?: string;
}

const SHARED_FOUNDER_DISCLOSURE: DisclosureVariant = {
  eyebrow: "What's shared, and when",
  heading: 'You decide what investors see, and when.',
  stages: [
    {
      number: '01',
      title: 'An anonymous overview',
      body: 'Industry, broad region and an indicative capital requirement or price, approved by the founder. No names, exact location or identifying details.',
    },
    {
      number: '02',
      title: 'A guided conversation',
      body: 'Further details and clarifications, shared only with permission.',
    },
    {
      number: '03',
      title: 'A mutual introduction',
      body: "When both sides want to proceed, our team arranges the meeting. An introduction doesn't open every document.",
    },
  ],
  trustStatement: 'Nothing is shared with investors until the founder approves it.',
};

export const LANDING_DISCLOSURE_COPY: {
  neutral: DisclosureVariant;
  founder: DisclosureVariant;
  investor: DisclosureVariant;
  serviceStatement: string;
} = {
  neutral: SHARED_FOUNDER_DISCLOSURE,
  founder: SHARED_FOUNDER_DISCLOSURE,
  investor: {
    eyebrow: 'What you see, and when',
    heading: 'Understand the opportunity before you ask to meet.',
    stages: [
      {
        number: '01',
        title: 'Start with an anonymous overview',
        body: 'Industry, broad region and an indicative capital requirement or price, approved by the founder. Enough to judge whether it fits your interests.',
      },
      {
        number: '02',
        title: 'Ask your questions',
        body: "Request further details and clarifications. They're shared with the founder's permission.",
      },
      {
        number: '03',
        title: 'Meet when both sides agree',
        body: 'When you and the founder both want to proceed, our team arranges the meeting. Your own detailed review continues with your advisers.',
      },
    ],
    trustStatement: 'Every summary you see is approved by the founder.',
    trustNote:
      "Summaries reflect what the founder has shared and what we've discussed with them. They are not an audit or a certification.",
  },
  serviceStatement:
    'Ottobon Ventures supports preparation, due diligence and introductions. We do not guarantee funding or returns, certify every claim, or collect or disburse investment funds.',
};

export const LANDING_CONTACT_COPY = {
  neutral: {
    label: 'OTTOBON VENTURES',
    heading: 'Request a conversation.',
    body: 'Choose your role and tell us how to reach you. Our team will follow up.',
    submitLabel: 'Request a conversation',
  },
  founder: {
    label: 'FOR FOUNDERS',
    heading: "Tell us what you're building.",
    body: 'Start with a few details. Our team will follow up to understand your business and what you need.',
    submitLabel: 'Start a conversation',
  },
  investor: {
    label: 'FOR INVESTORS',
    heading: 'Tell us what you look for in a business.',
    body: "Whether you invest from India or abroad, tell us where your interests lie. We'll talk through what you'd want to know before any introduction.",
    submitLabel: 'Discuss my investment preferences',
  },
  shared: {
    roleLabel: "I'm a",
    founderOption: 'Founder',
    investorOption: 'Investor',
    nameLabel: 'Your name',
    contactLabel: 'Email address or phone number',
    founderDescriptionLabel: 'Briefly, what are you building?',
    founderCapitalLabel: 'How much are you raising?',
    founderCapitalPlaceholder: 'Select an amount',
    founderTimelineLabel: 'By when do you need it?',
    founderTimelinePlaceholder: 'Select a timeline',
    investorIndustriesLabel: 'Which industries interest you?',
    investorPreferencesLabel: 'Anything else about your preferences?',
    helperText: 'Please leave out confidential figures, personal documents and bank details.',
    privacyPolicyLabel: 'Privacy policy',
    sending: 'Sending your request…',
    success: 'Thank you for your enquiry. Our team will review your request and get in touch.',
    unavailable: "Requests can't be sent from this page yet. Please check back soon.",
    error: 'Something went wrong. Please try again.',
    retry: 'Try again',
    missingRole: 'Choose Founder or Investor so we can direct your request.',
    missingName: 'Please enter your name.',
    invalidContact: 'Enter a valid email address or phone number.',
    invalidDescription: 'Please describe what you are building in at least 10 characters.',
    descriptionTooLong: 'Please keep this under 500 characters.',
    missingCapitalRange: 'Please choose how much you are raising.',
    missingTimeline: 'Please choose when you need the funds.',
    missingIndustries: 'Please choose at least one industry.',
    preferencesTooLong: 'Please keep this under 500 characters.',
  },
} as const;

export const LANDING_FOOTER_COPY = {
  brand: 'Ottobon Ventures — Indian Capital for Indian Industries.',
  links: [
    { label: 'How it works', targetId: 'how-it-works' },
    { label: 'Industries', targetId: 'industries' },
    { label: 'Request a conversation', targetId: 'request-conversation' },
  ],
} as const;
