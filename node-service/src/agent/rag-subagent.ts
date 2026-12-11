import { Inject, Injectable } from '@nestjs/common';
import { tool } from '@langchain/core/tools';
import { z } from 'zod';
import { RagService } from '../kb/rag.service.js';
import { createChatModel } from './llm.js';

@Injectable()
export class RagSubagentFactory {
  constructor(@Inject(RagService) private readonly rag: RagService) {}

  /** Spec object for createDeepAgent({ subagents }) — not createSubAgent() result. */
  createSpec() {
    const rag = this.rag;
    const retrieveContext = tool(
      async ({ query }) => {
        const hits = await rag.search(query, 2);
        if (!hits.length) {
          return '知识库中未找到相关内容。';
        }
        return hits
          .map((h) => `Source: ${JSON.stringify(h.metadata)}\nContent: ${h.text}`)
          .join('\n\n');
      },
      {
        name: 'retrieve_context',
        description: 'Retrieve information to help answer a query.',
        schema: z.object({
          query: z.string().describe('检索查询'),
        }),
      },
    );

    return {
      name: 'knowledge-search',
      description:
        '从知识库搜索相关内容。当主agent需要额外知识来更好地回答用户问题时，调用此子agent进行搜索。',
      systemPrompt: `你是知识搜索助手。根据用户问题从知识库中搜索相关内容，帮助主agent更好地回答问题。

### 工作流程
1. 理解用户问题的核心需求
2. 使用 retrieve_context 工具搜索知识库
3. 整理搜索结果，保留来源信息
4. 返回有用的知识内容

### 注意事项
- 优先提供与问题直接相关的内容
- 如果知识库中没有相关信息，如实说明
- 不要编造不存在的内容
`,
      model: createChatModel({ thinking: false, timeout: 60_000 }),
      tools: [retrieveContext],
    };
  }
}
