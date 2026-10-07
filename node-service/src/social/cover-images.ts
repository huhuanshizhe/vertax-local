/**
 * 预置头图（营销/商业主题 Unsplash），与前端 `src/lib/social/cover-images.ts` 保持一致。
 * 创建活动/策略未传 coverImage 时随机选用。
 */
export const COVER_IMAGES = [
  'https://images.unsplash.com/photo-1557804506-669a67965ba0?w=1400&h=500&fit=crop',
  'https://images.unsplash.com/photo-1552664730-d307ca884978?w=1400&h=500&fit=crop',
  'https://images.unsplash.com/photo-1542744173-8e7e53415bb0?w=1400&h=500&fit=crop',
  'https://images.unsplash.com/photo-1553877522-43269d4ea984?w=1400&h=500&fit=crop',
  'https://images.unsplash.com/photo-1559136555-9303baea8ebd?w=1400&h=500&fit=crop',
  'https://images.unsplash.com/photo-1460925895917-afdab827c52f?w=1400&h=500&fit=crop',
  'https://images.unsplash.com/photo-1551288049-bebda4e38f71?w=1400&h=500&fit=crop',
  'https://images.unsplash.com/photo-1504868584819-f8e8b4b6d7e3?w=1400&h=500&fit=crop',
  'https://images.unsplash.com/photo-1556742049-0cfed4f6a45d?w=1400&h=500&fit=crop',
  'https://images.unsplash.com/photo-1556742111-a301076d9d18?w=1400&h=500&fit=crop',
  'https://images.unsplash.com/photo-1607082349566-187342175e2f?w=1400&h=500&fit=crop',
  'https://images.unsplash.com/photo-1556740738-b6a63e27c4df?w=1400&h=500&fit=crop',
  'https://images.unsplash.com/photo-1556742393-d75f468bfcb0?w=1400&h=500&fit=crop',
  'https://images.unsplash.com/photo-1563013544-824ae1b704d3?w=1400&h=500&fit=crop',
  'https://images.unsplash.com/photo-1521737711867-e3b97375f902?w=1400&h=500&fit=crop',
  'https://images.unsplash.com/photo-1522202176988-66273c2fd55f?w=1400&h=500&fit=crop',
  'https://images.unsplash.com/photo-1522071820081-009f0129c71c?w=1400&h=500&fit=crop',
  'https://images.unsplash.com/photo-1529156069898-49953e39b3ac?w=1400&h=500&fit=crop',
  'https://images.unsplash.com/photo-1531482615713-2afd69097998?w=1400&h=500&fit=crop',
  'https://images.unsplash.com/photo-1531973576160-7125cd663d86?w=1400&h=500&fit=crop',
  'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=1400&h=500&fit=crop',
  'https://images.unsplash.com/photo-1519389950473-47ba0277781c?w=1400&h=500&fit=crop',
  'https://images.unsplash.com/photo-1517245386807-bb43f82c33c4?w=1400&h=500&fit=crop',
  'https://images.unsplash.com/photo-1515187029135-18ee286d815b?w=1400&h=500&fit=crop',
  'https://images.unsplash.com/photo-1556761175-b413da4baf72?w=1400&h=500&fit=crop',
  'https://images.unsplash.com/photo-1543269865-cbf427effbad?w=1400&h=500&fit=crop',
  'https://images.unsplash.com/photo-1556761175-5973dc0f32e7?w=1400&h=500&fit=crop',
  'https://images.unsplash.com/photo-1573164713714-d95e436ab8d6?w=1400&h=500&fit=crop',
  'https://images.unsplash.com/photo-1591115765373-5207764f72e7?w=1400&h=500&fit=crop',
  'https://images.unsplash.com/photo-1611532736597-de2d4265fba3?w=1400&h=500&fit=crop',
] as const;

export function randomCoverImage(): string {
  const idx = Math.floor(Math.random() * COVER_IMAGES.length);
  return COVER_IMAGES[idx]!;
}
