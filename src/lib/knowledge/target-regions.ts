import { fetchPythonJson } from '@/lib/knowledge/python-client';

export type TargetRegionOption = {
  /** Storage value: ISO (e.g. US) or region key (e.g. southeast_asia) */
  key: string;
  labelZh: string;
  labelEn?: string;
  kind?: 'country' | 'region';
};

type TargetRegionsResponse = {
  regions: TargetRegionOption[];
};

export async function fetchTargetRegionOptions(): Promise<TargetRegionOption[]> {
  const data = await fetchPythonJson<TargetRegionsResponse>(
    '/api/company-profile/target-regions',
    undefined,
    '加载目标区域选项失败',
  );
  return Array.isArray(data.regions) ? data.regions : [];
}

export function buildTargetRegionLabelMap(options: TargetRegionOption[]): Record<string, string> {
  return Object.fromEntries(options.map((item) => [item.key, item.labelZh]));
}

export function getTargetRegionLabel(key: string, labelMap: Record<string, string>): string {
  return labelMap[key] ?? key;
}
