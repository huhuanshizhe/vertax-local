export type TaskSettingsGroupKey = "discovery" | "discovery_info" | "kb" | "growth";

export interface TaskSettingsGroup {
  key: TaskSettingsGroupKey;
  flag: string;
  label: string;
  description: string;
  task_names: string[];
  queues: string[];
  enabled: boolean;
}

export interface TaskSettingsPayload {
  discovery_enabled: boolean;
  discovery_info_enabled: boolean;
  kb_enabled: boolean;
  growth_enabled: boolean;
  social_auto_generate_enabled?: boolean;
  social_auto_publish_enabled?: boolean;
  updated_at: string;
  groups: TaskSettingsGroup[];
  monthly_leads_remaining?: number;
  monthly_leads_unlimited?: boolean;
  monthly_leads_limit?: number;
  monthly_leads_period?: string | null;
  /** 有限制时为数字；不限制时为 null，便于输入框展示为空 */
  monthly_leads_remaining_display?: number | null;
  /** 发现间隔（分钟）；设置页可低于工作台 30 分钟下限 */
  discovery_interval_minutes?: number;
  /** 获客发现通道：local | online */
  discovery_provider?: string;
  discovery_providers?: Array<{ id: string; label: string; description: string }>;
  leadgen_service_api_configured?: boolean;
}

export interface TaskSettingsPurgeResult {
  group: string;
  removed: number;
  kept: number;
  queues: Record<string, { removed: number; kept: number }>;
}

export type TaskSettingsPatch = Partial<{
  discovery_enabled: boolean;
  discovery_info_enabled: boolean;
  kb_enabled: boolean;
  growth_enabled: boolean;
  social_auto_generate_enabled: boolean;
  social_auto_publish_enabled: boolean;
}>;
