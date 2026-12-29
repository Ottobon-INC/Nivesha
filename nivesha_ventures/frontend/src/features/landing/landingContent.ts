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
  subheadline: 'Where good businesses and the right investors understand each other.',
  methodLine:
    'Before anyone decides, we look closely at both sides: the business behind the plan, and the capital behind the interest.',
  scrollCue: 'Scroll down',
  swipeCue: 'Swipe up',
  playStory: 'Play the story',
  pauseStory: 'Pause the story',
  corridorFirst: 'An idea on one side. Capital on the other.',
  corridorSecond: 'A plan can look good on paper.',
  corridorThird: 'We look at what stands behind it.',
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
    heading: 'What makes a conversation worth your time?',
    body: "An investor's interest doesn't mean the money is ready, and a plan doesn't show everything behind it. Choose your view to see the questions we ask.",
    fallbackLink: 'How it works',
  },
  founder: {
    eyebrow: 'For Founders',
    heading: 'Is the investor ready when your business is?',
    paragraphs: [
      'An investor may like your business, but do their plans, expectations and timing fit yours? We help you find out before you commit your time.',
    ],
    ctaLabel: 'Tell us about your business',
  },
  investor: {
    eyebrow: 'For Investors',
    heading: 'What lies behind the proposal?',
    paragraphs: [
      "A proposal says what a business plans to do. Whether you invest from India or abroad, we help you see what it can actually show, how it operates where it is, and what could go wrong. This includes proposals you've received elsewhere.",
    ],
    ctaLabel: "Tell us what you're evaluating",
  },
  illustrationCaption: 'Illustrative scene. Conversations continue only when both sides agree.',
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
    eyebrow: 'Indian Localized Due Diligence',
    heading: 'How it works',
    body: "Founders and investors speak with our team first. We look closely at the business, understand what each investor is looking for, and share details only in stages, with the founder's approval.",
  },
  founder: {
    eyebrow: 'For Founders · How it works',
    heading: 'Prepare your business for investor conversations.',
    steps: [
      {
        number: '01',
        title: "Tell us what you're building.",
        body: "What you're building, what you're planning next, and how much capital you need. No long forms or new pitch deck needed.",
      },
      {
        number: '02',
        title: 'Our team speaks with you.',
        body: 'A conversation about your plans, the evidence behind them, and the questions investors are likely to ask.',
      },
      {
        number: '03',
        title: 'You approve your summary.',
        body: 'We prepare an anonymous summary of your venture. Nothing is shared with investors until you approve it.',
      },
      {
        number: '04',
        title: 'Already have investors in mind?',
        body: "Tell us who you're speaking with. We'll help you understand whether their interests, expectations and timelines fit your plans, and prepare you for the conversation.",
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
        title: "Tell us what you're evaluating.",
        body: "A business proposal you've received, or the kind of business you're looking for, in film, manufacturing, construction or technology.",
      },
      {
        number: '02',
        title: 'Our team speaks with you.',
        body: 'A call or a meeting to understand your interests, expectations and timelines.',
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
  lookAtLabel: "Where we'd start:",
  forFoundersLabel: 'For founders',
  forInvestorsLabel: 'For investors',
  items: [
    {
      key: 'film',
      label: 'Film production',
      example: 'A producer is raising the balance needed to finish a film.',
      founderQuestion: "What happens to your schedule if an actor's dates change?",
      investorQuestion: 'How would a delayed release affect costs and recovery?',
      lookAt: 'Production plans, budget assumptions, agreements and how the film is expected to earn.',
    },
    {
      key: 'manufacturing',
      label: 'Manufacturing',
      example: 'A footwear manufacturer wants to add a second production line.',
      founderQuestion: 'What orders would the new line help you fulfil?',
      investorQuestion: 'How much of the extra capacity is backed by confirmed orders?',
      lookAt: 'Current operations, production capacity, customer orders and how new machinery would be used.',
    },
    {
      key: 'real_estate',
      label: 'Construction',
      example: 'A developer needs capital for the next phase of a project.',
      founderQuestion: 'What gives you the right to build, and what could stop you?',
      investorQuestion: 'Who controls the land, and what could delay completion?',
      lookAt:
        'Project documents, ownership, permissions and what completion depends on. Legal questions go to a lawyer.',
    },
    {
      key: 'technology',
      label: 'Technology startups',
      example: 'A software company is growing after its first paying customers.',
      founderQuestion: 'What shows that customers will keep paying?',
      investorQuestion: 'How much of the revenue is likely to continue?',
      lookAt: 'The product, paying customers, the business model and revenue assumptions.',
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
      title: 'An approved overview',
      body: 'A short anonymous summary of the business that you review and approve. No names, exact location or identifying details.',
    },
    {
      number: '02',
      title: 'A guided conversation',
      body: 'Further details and documents, shared only with your permission.',
    },
    {
      number: '03',
      title: 'When both sides are ready',
      body: "You and the investor each decide whether to continue the conversation. Agreeing to talk doesn't open every document.",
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
        title: 'Start with an approved overview',
        body: 'A short anonymous summary the founder has approved. Enough to judge whether it fits your interests.',
      },
      {
        number: '02',
        title: 'Ask your questions',
        body: "Request further details and clarifications. They're shared with the founder's permission.",
      },
      {
        number: '03',
        title: 'Continue when both sides are ready',
        body: 'You and the founder each decide whether to continue. Your own detailed review continues with your advisers.',
      },
    ],
    trustStatement: 'Every summary you see is approved by the founder.',
    trustNote:
      "Summaries reflect what the founder has shared and what we've discussed with them. They are not an audit or a certification.",
  },
  serviceStatement:
    'Ottobon Ventures helps founders prepare and helps investors evaluate businesses through research and due diligence. We do not recommend investments, raise funds, collect investment money or guarantee returns. Funding discussions, agreements and payments happen directly between founders and investors.',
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
    body: "Tell us what you're building, what you're planning next and where you need support. Our team will follow up.",
    submitLabel: 'Start a conversation',
  },
  investor: {
    label: 'FOR INVESTORS',
    heading: "Tell us what you're evaluating.",
    body: "Whether you invest from India or abroad, tell us about a proposal you've received or the kind of business you're looking for. We'll talk through what you'd want to know.",
    submitLabel: 'Start a conversation',
  },
  shared: {
    roleLabel: "I'm a",
    founderOption: 'Founder',
    investorOption: 'Investor',
    nameLabel: 'Your name',
    contactLabel: 'Email address or phone number',
    founderDescriptionLabel: 'Briefly, what are you building?',
    founderCapitalLabel: 'How much capital do you need?',
    founderCapitalHelper: 'Seen only by our team.',
    founderCapitalPlaceholder: 'Select an amount',
    founderTimelineLabel: 'By when do you need it?',
    founderTimelinePlaceholder: 'Select a timeline',
    investorIndustriesLabel: 'Which industries interest you?',
    investorPreferencesLabel:
      "Is there a proposal you'd like us to look at? Describe it briefly. Please don't attach documents yet.",
    helperText:
      "Please leave out confidential figures, personal documents and bank details. Sending this request doesn't share anything with investors.",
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
    missingCapitalRange: 'Please choose how much capital you need.',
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
