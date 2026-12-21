export type VisitorRole = 'FOUNDER' | 'INVESTOR';

export type IndustryKey =
  | 'film'
  | 'manufacturing'
  | 'real_estate'
  | 'technology';

export interface RoleOpeningCopy {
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
  heading: string;
  steps: HowItWorksStep[];
}

export interface IndustryCopy {
  key: IndustryKey;
  label: string;
  example: string;
  founderQuestion: string;
  founderDetail: string;
  investorQuestion: string;
  investorDetail: string;
}

export const LANDING_HERO_COPY = {
  brand: 'Ottobon Ventures',
  headlineLead: 'Where Good Businesses',
  headlineItalic: 'Meet the Right Investors.',
  subtitle:
    'Ottobon Ventures helps Indian founders prepare for investor conversations. We introduce founders and investors when their interests align.',
  selectorPrompt: 'What brings you here?',
  founderOption: 'I’m a Founder',
  investorOption: 'I’m an Investor',
  fallbackLink: 'How it works',
} as const;

export const LANDING_OPENING_COPY: {
  neutral: {
    heading: string;
    body: string;
    fallbackLink: string;
  };
  founder: RoleOpeningCopy;
  investor: RoleOpeningCopy;
  illustrationCaption: string;
} = {
  neutral: {
    heading: 'How can Ottobon help?',
    body: 'Founders can talk through what they need to raise. Investors can describe the businesses they want to meet. Choose a role to see the questions we’d ask you.',
    fallbackLink: 'How it works',
  },
  founder: {
    heading: 'What would the capital help you do?',
    paragraphs: [
      'You might be adding a production line, buying materials for a new order or financing a film. Tell us what you’re planning, what you’ve already secured and where you need help.',
      'You can start with a conversation. There’s no need to prepare a new pitch deck first.',
    ],
    ctaLabel: 'Discuss my venture',
  },
  investor: {
    heading: 'What would make a venture worth a closer look?',
    paragraphs: [
      'Two investors can be interested in manufacturing for very different reasons. One may want a business with repeat orders. Another may be open to funding its first factory.',
      'Tell us which sectors interest you, how much you’d consider investing and which risks you’re comfortable taking.',
    ],
    ctaLabel: 'Discuss my investment preferences',
  },
  illustrationCaption: 'Illustrative future conversation — introductions happen only when both sides agree.',
};

export const LANDING_HOW_IT_WORKS: {
  neutral: {
    heading: string;
    body: string;
  };
  founder: RoleHowItWorksCopy;
  investor: RoleHowItWorksCopy;
} = {
  neutral: {
    heading: 'How it works',
    body: 'Every founder is spoken to and verified by our team, reviewed by a sector expert and prepared for due diligence. Investors see a summary first; more is shared only when both sides agree.',
  },
  founder: {
    heading: 'From your first conversation to a possible introduction',
    steps: [
      {
        number: '01',
        title: 'Tell us what you’re building.',
        body: 'Share the basics. Our team calls you to understand the business and why you’re raising now.',
      },
      {
        number: '02',
        title: 'We verify your details with you.',
        body: 'An Ottobon team member goes through your information with you in person, or over a call if you’re travelling or based abroad, and checks the documents you already have.',
      },
      {
        number: '03',
        title: 'A sector expert reviews it.',
        body: 'Someone who knows your industry (film, manufacturing, construction or technology) reviews your plan and notes what investors are likely to ask.',
      },
      {
        number: '04',
        title: 'We prepare the due diligence file.',
        body: 'Verified records and the expert’s input go into one file, so an interested investor’s questions can be answered clearly.',
      },
      {
        number: '05',
        title: 'Shown selectively to relevant investors.',
        body: 'Investors first see a summary of your venture, not your full records. More is shared only with your agreement.',
      },
    ],
  },
  investor: {
    heading: 'How we decide what to bring to you',
    steps: [
      {
        number: '01',
        title: 'Set your preferences.',
        body: 'Tell us your sectors, business stages, investment range and the risks you’d rather avoid.',
      },
      {
        number: '02',
        title: 'Every founder is spoken to directly.',
        body: 'Our team verifies each founder’s details in person or by phone before a venture is considered.',
      },
      {
        number: '03',
        title: 'A sector expert reviews the venture.',
        body: 'Specialists in film, manufacturing, construction and technology review the plan and its assumptions.',
      },
      {
        number: '04',
        title: 'Due diligence when you’re interested.',
        body: 'You see a venture summary first. If you want to go further, the due diligence file shows what’s verified, what’s assumed and what’s still open.',
      },
      {
        number: '05',
        title: 'Decide whether to meet.',
        body: 'If you and the founder both want to proceed, we agree what to share next and arrange a conversation.',
      },
    ],
  },
};

// Visual order left-to-right matches the four arches in Scene 04:
// Film production -> Manufacturing -> Construction -> Technology startups
export const LANDING_INDUSTRIES: {
  neutralHeading: string;
  neutralSub: string;
  founderHeading: string;
  founderSub: string;
  investorHeading: string;
  investorSub: string;
  disclaimer: string;
  items: IndustryCopy[];
} = {
  neutralHeading: 'Different businesses call for different questions.',
  neutralSub: 'Choose an industry arch to see the example and both perspectives.',
  founderHeading: 'What might an investor ask about your business?',
  founderSub: 'Choose an industry to see how we’d help you prepare.',
  investorHeading: 'What would you want to check first?',
  investorSub: 'Choose an industry to see how we’d examine a venture’s assumptions.',
  disclaimer:
    'Illustrative examples · These examples describe our approach. They are not live investment opportunities.',
  items: [
    {
      key: 'film',
      label: 'Film production',
      example: 'A producer is raising the balance needed to complete a film.',
      founderQuestion: 'What would it cost to finish and release the film?',
      founderDetail:
        'We’d review the remaining budget, funding already secured and distribution agreements. We’d identify which rights are still available and which revenues are estimates.',
      investorQuestion: 'Which revenue is contracted and which is only expected?',
      investorDetail:
        'We’d look at signed agreements, payment conditions and who gets paid first. We’d also ask how a delayed release could affect recovery.',
    },
    {
      key: 'manufacturing',
      label: 'Manufacturing',
      example: 'A footwear manufacturer wants to add a second production line.',
      founderQuestion: 'What orders would the new line help you fulfil?',
      founderDetail:
        'We’d look at current capacity, confirmed orders and the cost of equipment and materials. Together, we’d explain how much of the expansion is already funded.',
      investorQuestion: 'How much of the extra capacity is already spoken for?',
      investorDetail:
        'We’d compare confirmed orders with projected sales and ask how the business would cover costs if the new line took longer to fill.',
    },
    {
      key: 'real_estate',
      label: 'Construction',
      example: 'A developer wants capital for the next phase of a project.',
      founderQuestion: 'Which milestone would this funding pay for?',
      founderDetail:
        'We’d look at work completed, the cost to finish the next phase and the approvals or commitments the schedule depends on.',
      investorQuestion: 'What could delay completion or increase costs?',
      investorDetail:
        'We’d compare reported progress with the remaining budget and ask which approvals, payments and construction costs are still uncertain.',
    },
    {
      key: 'technology',
      label: 'Technology startups',
      example: 'A software company wants to expand after winning its first customers.',
      founderQuestion: 'What tells you customers will keep paying?',
      founderDetail:
        'We’d separate paid contracts from pilots, review renewals and explain what the next round of hiring would help you deliver.',
      investorQuestion: 'How much revenue is likely to continue?',
      investorDetail:
        'We’d review renewals, customer concentration and signed contracts. We’d keep prospective sales separate from existing revenue.',
    },
  ],
};

export const LANDING_DISCLOSURE_COPY = {
  eyebrow: 'Confidentiality',
  neutral: {
    heading: 'We start with a broad description.',
    body: 'Identities and sensitive materials are shared in stages, with permission.',
  },
  founder: {
    heading: 'Who gets to see your business details?',
    body: 'We start with a broad description of your business and its capital needs. Your name, pitch deck and financial records stay off the public page. When there’s mutual interest, we’ll agree with you on what can be shared and with whom.',
  },
  investor: {
    heading: 'What can you learn before an introduction?',
    body: 'We start with enough context to assess fit, including the sector, business stage and purpose of the raise. You can ask questions before deciding to proceed. Names and sensitive documents are shared in stages, with permission.',
  },
  trustStatement: 'An introduction follows when both sides want to proceed.',
  serviceStatement:
    'Ottobon supports preparation, due diligence and introductions. We do not guarantee funding or returns, certify every claim, or collect or disburse investment funds.',
} as const;

export const LANDING_CONTACT_COPY = {
  neutral: {
    heading: 'Request a conversation',
    body: 'Choose your role and tell us how to reach you. We’ll follow up to discuss the next step.',
    messageLabel: 'Optional message',
    messagePlaceholder: 'Share what you are looking to discuss with Ottobon.',
    submitLabel: 'Request a conversation',
  },
  founder: {
    heading: 'What are you planning to fund?',
    body: 'Tell us how to reach you. We’ll start by discussing your plans and whether we can help. If there’s a fit, we’ll arrange a call or an in-person meeting.',
    messageLabel: 'What would the funding help you do?',
    messagePlaceholder: 'We’re adding a production line to fulfil a new order.',
    submitLabel: 'Request a founder conversation',
  },
  investor: {
    heading: 'Which ventures would you like to hear about?',
    body: 'Tell us how to reach you. We’ll discuss your investment preferences and what you’d like to know before considering an introduction.',
    messageLabel: 'What would make a venture relevant to you?',
    messagePlaceholder: 'I’m interested in established manufacturers with repeat customers.',
    submitLabel: 'Request an investor conversation',
  },
  shared: {
    roleLabel: 'I’m a',
    founderOption: 'Founder',
    investorOption: 'Investor',
    nameLabel: 'Your name',
    contactLabel: 'Email address or phone number',
    helperText: 'Please leave out confidential figures, personal documents and bank details.',
    contactNotice: 'The Ottobon team will use these details to follow up on your request.',
    sending: 'Sending your request…',
    success: 'We’ve received your request. Our team will contact you to discuss the next step.',
    missingRole: 'Choose Founder or Investor so we can direct your request.',
    missingName: 'Please enter your name.',
    invalidContact: 'Enter a valid email address or phone number.',
    unconfirmed: 'We couldn’t confirm your request. Please try again.',
    retry: 'Try again',
    endpointUnavailable: 'Requests can’t be sent from this page yet. Please check back soon.',
  },
} as const;

export const LANDING_FOOTER_COPY = {
  brand: 'Ottobon Ventures',
  tagline: 'Venture preparation and selective introductions for Indian businesses and investors.',
  links: [
    { label: 'How it works', targetId: 'how-it-works' },
    { label: 'Industries', targetId: 'industries' },
    { label: 'Request a conversation', targetId: 'request-conversation' },
  ],
} as const;
