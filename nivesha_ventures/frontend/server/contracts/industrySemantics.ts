// Industry-specific business concepts, read deterministically from the figure's own clause.
//
// Each industry has concepts that are easy to confuse (installed vs actual vs proposed capacity; land ownership vs
// development rights; committed vs received funding; active vs paying users; ARR vs recognised revenue). A concept is
// assigned only when the clause itself states it; competing concepts in one clause abstain; proposal or plan wording
// turns an existing-state concept into its proposed counterpart. No relationship is inferred that the text does not state.

export type IndustryConcept =
  // Manufacturing
  | 'installed_capacity' | 'actual_production' | 'capacity_utilisation' | 'proposed_capacity' | 'outsourced_capacity'
  // Construction
  | 'land_ownership' | 'development_rights' | 'regulatory_approval' | 'construction_progress' | 'proposed_development' | 'acquisition_opportunity'
  // Film production
  | 'estimated_budget' | 'committed_funding' | 'received_funding' | 'contracted_talent' | 'proposed_talent' | 'distribution_commitment' | 'revenue_projection'
  // Technology
  | 'registered_users' | 'downloads' | 'active_users' | 'paying_users' | 'mrr' | 'arr' | 'bookings' | 'recognised_revenue';

export const INDUSTRY_OF_CONCEPT: Record<IndustryConcept, string> = {
  installed_capacity: 'Manufacturing', actual_production: 'Manufacturing', capacity_utilisation: 'Manufacturing', proposed_capacity: 'Manufacturing', outsourced_capacity: 'Manufacturing',
  land_ownership: 'Construction & Building Development', development_rights: 'Construction & Building Development', regulatory_approval: 'Construction & Building Development',
  construction_progress: 'Construction & Building Development', proposed_development: 'Construction & Building Development', acquisition_opportunity: 'Construction & Building Development',
  estimated_budget: 'Film Production', committed_funding: 'Film Production', received_funding: 'Film Production', contracted_talent: 'Film Production',
  proposed_talent: 'Film Production', distribution_commitment: 'Film Production', revenue_projection: 'Film Production',
  registered_users: 'Technology Startups', downloads: 'Technology Startups', active_users: 'Technology Startups', paying_users: 'Technology Startups',
  mrr: 'Technology Startups', arr: 'Technology Startups', bookings: 'Technology Startups', recognised_revenue: 'Technology Startups',
};

interface ConceptRule { concept: IndustryConcept; cue: RegExp; /** Counterpart when the clause is a proposal or plan. */ proposed?: IndustryConcept }

const RULES: ConceptRule[] = [
  { concept: 'outsourced_capacity', cue: /\b(outsourc\w*|contract manufactur\w*|job[- ]work|third[- ]party (plants?|manufactur\w*|facilit\w*))\b/ },
  { concept: 'capacity_utilisation', cue: /\b(utili[sz]ation|utili[sz]ed|operating at \d+(\.\d+)?\s*%|running at \d+(\.\d+)?\s*%)\b/ },
  { concept: 'installed_capacity', cue: /\b(installed|rated|nameplate|production) capacity\b|\bcapacity of\b|\bcapacity (is|was|stands at)\b/, proposed: 'proposed_capacity' },
  { concept: 'actual_production', cue: /\b(produced|manufactured|actual production|production output|output (was|of))\b/ },
  { concept: 'proposed_capacity', cue: /\b(proposed|planned|additional|new) capacity\b|\bexpand(ing)? capacity\b/ },
  { concept: 'development_rights', cue: /\b(development rights?|joint development|jda|development agreement|lease(hold|d)?)\b/ },
  { concept: 'land_ownership', cue: /\b(own(s|ed)? the (land|plot|property)|land (is )?owned|freehold|title deed|clear title|registered in the name)\b/ },
  { concept: 'acquisition_opportunity', cue: /\b(offered for (acquisition|sale)|acquisition opportunity|available for acquisition|to (be )?acquire|bank auction|auction)\b/ },
  { concept: 'construction_progress', cue: /\b(\d+(\.\d+)?\s*% (complete|completed)|construction (progress|is complete|completed)|floors? (completed|built)|structure (is )?complete)\b/ },
  { concept: 'regulatory_approval', cue: /\b(approv\w*|sanction\w*|permits?|rera|clearances?|noc|building plan)\b/ },
  { concept: 'proposed_development', cue: /\b(proposed (configuration|development|building|structure)|to be (built|constructed)|will (build|construct)|planned (development|floors?|structure))\b/ },
  { concept: 'distribution_commitment', cue: /\b(distribution (deal|agreement|rights?|commitment)|pre-?sold|ott (deal|rights)|satellite rights|theatrical (release )?agreement)\b/ },
  { concept: 'contracted_talent', cue: /\b(signed|contracted|on board|has agreed to (star|direct|act))\b/, proposed: 'proposed_talent' },
  { concept: 'proposed_talent', cue: /\b(in talks with|approached|considering|tentative(ly)?|shortlisted|wish ?list|proposed (cast|director|lead))\b/ },
  { concept: 'committed_funding', cue: /\b(committed|commitment|term sheet|agreed to invest|pledged)\b/ },
  { concept: 'received_funding', cue: /\b(received|infused|raised|invested (in|into) (us|the (film|project|company)))\b/ },
  { concept: 'estimated_budget', cue: /\b(budget|estimated cost|production cost|cost of production)\b/ },
  { concept: 'revenue_projection', cue: /\b(expected|projected|estimated|forecast) (revenue|collections?|box office)\b|\b(revenue|collections?) (is|are) (expected|projected)\b/ },
  { concept: 'arr', cue: /\b(arr|annual recurring revenue|annuali[sz]ed recurring revenue)\b/ },
  { concept: 'mrr', cue: /\b(mrr|monthly recurring revenue)\b/ },
  { concept: 'bookings', cue: /\b(bookings|tcv|acv|total contract value|contracted value|signed contracts worth)\b/ },
  { concept: 'recognised_revenue', cue: /\b(recogni[sz]ed revenue|revenue (as per|in) (the )?(books|audited accounts))\b/ },
  { concept: 'paying_users', cue: /\b(paying (users|customers|subscribers)|paid (users|subscribers|customers))\b/ },
  { concept: 'active_users', cue: /\b(mau|dau|wau|monthly active|daily active|weekly active|active users)\b/ },
  { concept: 'registered_users', cue: /\b(registered users|sign-?ups|registrations|user accounts)\b/ },
  { concept: 'downloads', cue: /\b(downloads|installs)\b/ },
];

const PROPOSAL = /\b(will|plans? to|planned|proposed|propose|intends? to|post-funding|after funding|to be (installed|added|signed)|expected to|target(s|ed)?)\b/;
const norm = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[‘’]/g, "'").replace(/\s+/g, ' ');

export interface ConceptResult {
  concept: IndustryConcept | null;
  outcome: 'pass' | 'unable_to_verify' | 'not_applicable';
  reason: string | null;
  /** Every concept stated in the clause (for explanations). */
  stated: IndustryConcept[];
}

/**
 * The single industry concept stated in `clause`, restricted to `industry` when given. Plan or proposal wording maps an
 * existing-state concept to its proposed counterpart; two different concepts abstain. The clause should be the
 * figure's own clause, never the whole document.
 */
export function industryConcept(clause: string, industry: string | null = null): ConceptResult {
  const t = norm(clause);
  const proposal = PROPOSAL.test(t);
  const stated = new Set<IndustryConcept>();
  for (const r of RULES) {
    if (industry && INDUSTRY_OF_CONCEPT[r.concept] !== industry) continue;
    if (r.cue.test(t)) stated.add(proposal && r.proposed ? r.proposed : r.concept);
  }
  // A plan for capacity or development absorbs the existing-state reading of the same subject.
  if (stated.has('proposed_capacity')) stated.delete('installed_capacity');
  if (stated.has('proposed_development') && proposal) stated.delete('construction_progress');
  if (stated.has('proposed_talent')) stated.delete('contracted_talent');
  // An approval clause naming its own status is one concept (an approval), not a competing one.
  if (stated.has('regulatory_approval') && stated.has('proposed_development') && /\bapprov/.test(t)) stated.delete('proposed_development');
  const list = [...stated];
  if (!list.length) return { concept: null, outcome: 'not_applicable', reason: null, stated: [] };
  if (list.length > 1) return { concept: null, outcome: 'unable_to_verify', reason: `the clause states more than one business concept (${list.join(', ')}); Admin to confirm which the figure measures`, stated: list };
  return { concept: list[0], outcome: 'pass', reason: null, stated: list };
}

/** Status of an approval stated in the clause: approved, pending, applied or proposed (null when not stated). */
export function approvalStatus(clause: string): 'approved' | 'pending' | 'applied' | 'proposed' | null {
  const t = norm(clause);
  if (/\b(not (yet )?approved|awaiting|pending|under (review|process))\b/.test(t)) return 'pending';
  if (/\b(applied for|application (filed|submitted))\b/.test(t)) return 'applied';
  if (/\bproposed\b/.test(t)) return 'proposed';
  if (/\b(approved|sanctioned|granted|obtained|received)\b/.test(t)) return 'approved';
  return null;
}
