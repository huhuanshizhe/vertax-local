export const DEFAULT_QUEUE_NAME = 'default';

export function isQueueDisabled(): boolean {
  const v = (process.env.VERTAX_DISABLE_QUEUE || '').toLowerCase();
  return v === '1' || v === 'true' || v === 'yes';
}

export const JOB_NAMES = {
  RADAR_DISCOVER: 'radar.discover_candidates',
  RADAR_ENRICH: 'radar.enrich_candidate',
  OUTREACH_CONTACTS: 'outreach.search_prospect_contacts',
  OUTREACH_DOSSIER: 'outreach.generate_prospect_dossier',
  OUTREACH_PACK: 'outreach.generate_outreach_pack',
  KB_PARSE: 'kb.parse_document',
  KB_EVIDENCE: 'kb.extract_document_evidences',
  COMPANY_PROFILE_UPDATE: 'company_profile.update_profile',
  GROWTH_SYNC_TOPICS: 'growth.sync_topic_cluster_from_knowledge',
  SOCIAL_PROMPT: 'social.generate_content_prompt',
  SOCIAL_CONTENT: 'social.generate_content',
  SOCIAL_PUBLISH: 'social.browser_publish',
} as const;

export type JobName = (typeof JOB_NAMES)[keyof typeof JOB_NAMES];
