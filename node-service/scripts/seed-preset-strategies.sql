-- Translated from Alembic z3a4b5c6d7e8_seed_preset_marketing_strategies
--> statement-breakpoint
INSERT INTO "MarketingStrategy"
    (id, "authorId", name, description, "strategyType", category,
     "contentDirection", "targetAudience", "recommendedReason",
     "coverImage", "isActive", "createdAt", "updatedAt", "deletedAt")
VALUES
    ('preset_lifestyle_content', 'system', '生活方式内容', '将产品与客户的愿望和日常生活联系起来展示，通过场景化内容引发共鸣。', 'preset', '品牌塑造',
     '展示产品如何融入用户日常场景，强调情感连接和生活品质提升', 'B2C消费者、生活方式追求者', '帮助客户想象自己使用您产品的场景',
     'https://images.unsplash.com/photo-1556742049-0cfed4f6a45d?w=600&h=400&fit=crop', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, NULL)
ON CONFLICT(id) DO UPDATE SET
    "authorId" = 'system', name = excluded.name, description = excluded.description,
    "strategyType" = 'preset', category = excluded.category,
    "contentDirection" = excluded."contentDirection", "targetAudience" = excluded."targetAudience",
    "recommendedReason" = excluded."recommendedReason", "coverImage" = excluded."coverImage",
    "isActive" = 1, "updatedAt" = CURRENT_TIMESTAMP, "deletedAt" = NULL;
--> statement-breakpoint
INSERT INTO "MarketingStrategy"
    (id, "authorId", name, description, "strategyType", category,
     "contentDirection", "targetAudience", "recommendedReason",
     "coverImage", "isActive", "createdAt", "updatedAt", "deletedAt")
VALUES
    ('preset_promotions', 'system', '优惠与促销', '重点宣传促销、折扣、捆绑销售或限时优惠，驱动即时转化。', 'preset', '销售转化',
     '突出价格优势和限时紧迫感，强调立即行动的价值', '价格敏感型客户、采购决策者', '营造紧迫感，并奖励购买的顾客',
     'https://images.unsplash.com/photo-1607082349566-187342175e2f?w=600&h=400&fit=crop', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, NULL)
ON CONFLICT(id) DO UPDATE SET
    "authorId" = 'system', name = excluded.name, description = excluded.description,
    "strategyType" = 'preset', category = excluded.category,
    "contentDirection" = excluded."contentDirection", "targetAudience" = excluded."targetAudience",
    "recommendedReason" = excluded."recommendedReason", "coverImage" = excluded."coverImage",
    "isActive" = 1, "updatedAt" = CURRENT_TIMESTAMP, "deletedAt" = NULL;
--> statement-breakpoint
INSERT INTO "MarketingStrategy"
    (id, "authorId", name, description, "strategyType", category,
     "contentDirection", "targetAudience", "recommendedReason",
     "coverImage", "isActive", "createdAt", "updatedAt", "deletedAt")
VALUES
    ('preset_product_education', 'system', '产品教育', '分析是什么让您的产品/服务如此出色，通过专业知识建立信任。', 'preset', '知识传播',
     '深入解析产品功能、技术优势和使用方法，建立专业信任', '技术决策者、工程师', '通过专业知识建立品牌权威性',
     'https://images.unsplash.com/photo-1460925895917-afdab827c52f?w=600&h=400&fit=crop', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, NULL)
ON CONFLICT(id) DO UPDATE SET
    "authorId" = 'system', name = excluded.name, description = excluded.description,
    "strategyType" = 'preset', category = excluded.category,
    "contentDirection" = excluded."contentDirection", "targetAudience" = excluded."targetAudience",
    "recommendedReason" = excluded."recommendedReason", "coverImage" = excluded."coverImage",
    "isActive" = 1, "updatedAt" = CURRENT_TIMESTAMP, "deletedAt" = NULL;
--> statement-breakpoint
INSERT INTO "MarketingStrategy"
    (id, "authorId", name, description, "strategyType", category,
     "contentDirection", "targetAudience", "recommendedReason",
     "coverImage", "isActive", "createdAt", "updatedAt", "deletedAt")
VALUES
    ('preset_customer_stories', 'system', '客户故事', '分享真实客户的使用体验和成功案例，用社会证明驱动转化。', 'preset', '社会证明',
     '讲述客户如何通过使用产品解决问题、实现目标', '潜在客户、行业同行', '真实案例比广告更有说服力',
     'https://images.unsplash.com/photo-1521737711867-e3b97375f902?w=600&h=400&fit=crop', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, NULL)
ON CONFLICT(id) DO UPDATE SET
    "authorId" = 'system', name = excluded.name, description = excluded.description,
    "strategyType" = 'preset', category = excluded.category,
    "contentDirection" = excluded."contentDirection", "targetAudience" = excluded."targetAudience",
    "recommendedReason" = excluded."recommendedReason", "coverImage" = excluded."coverImage",
    "isActive" = 1, "updatedAt" = CURRENT_TIMESTAMP, "deletedAt" = NULL;
--> statement-breakpoint
INSERT INTO "MarketingStrategy"
    (id, "authorId", name, description, "strategyType", category,
     "contentDirection", "targetAudience", "recommendedReason",
     "coverImage", "isActive", "createdAt", "updatedAt", "deletedAt")
VALUES
    ('preset_thought_leadership', 'system', '思想领导力', '分享行业洞察、趋势分析和专业观点，建立品牌在行业中的领导地位。', 'preset', '品牌建设',
     '提供有价值的行业见解，展示品牌的专业深度和前瞻性', '行业决策者、KOL', '建立品牌在行业中的领导地位',
     'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=600&h=400&fit=crop', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, NULL)
ON CONFLICT(id) DO UPDATE SET
    "authorId" = 'system', name = excluded.name, description = excluded.description,
    "strategyType" = 'preset', category = excluded.category,
    "contentDirection" = excluded."contentDirection", "targetAudience" = excluded."targetAudience",
    "recommendedReason" = excluded."recommendedReason", "coverImage" = excluded."coverImage",
    "isActive" = 1, "updatedAt" = CURRENT_TIMESTAMP, "deletedAt" = NULL;
--> statement-breakpoint
INSERT INTO "MarketingStrategy"
    (id, "authorId", name, description, "strategyType", category,
     "contentDirection", "targetAudience", "recommendedReason",
     "coverImage", "isActive", "createdAt", "updatedAt", "deletedAt")
VALUES
    ('preset_behind_scenes', 'system', '幕后故事', '展示团队、生产过程或企业文化，让品牌更有温度。', 'preset', '品牌人性化',
     '揭示品牌背后的故事，展现团队专业性和企业文化', '所有受众', '让品牌更有温度，建立情感连接',
     'https://images.unsplash.com/photo-1522071820081-009f0129c71c?w=600&h=400&fit=crop', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, NULL)
ON CONFLICT(id) DO UPDATE SET
    "authorId" = 'system', name = excluded.name, description = excluded.description,
    "strategyType" = 'preset', category = excluded.category,
    "contentDirection" = excluded."contentDirection", "targetAudience" = excluded."targetAudience",
    "recommendedReason" = excluded."recommendedReason", "coverImage" = excluded."coverImage",
    "isActive" = 1, "updatedAt" = CURRENT_TIMESTAMP, "deletedAt" = NULL;
