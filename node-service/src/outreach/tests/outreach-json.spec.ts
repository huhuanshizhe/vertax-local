import { describe, expect, it } from 'vitest';
import { stripLlmWrappers, extractJsonArray, extractJsonObject, coerceStringList } from '../outreach-json.js';

describe('outreach-json LLM 输出解析', () => {
  it('stripLlmWrappers：去除 think 标签，提取 fenced json 块', () => {
    expect(stripLlmWrappers('<think>思考过程</think>答案')).toBe('答案');
    const fenced = '前言\n```json\n{"a":1}\n```\n后记';
    expect(stripLlmWrappers(fenced)).toBe('{"a":1}');
  });

  it('extractJsonArray：从混文本提取对象数组；无数组/坏 JSON 返回 []', () => {
    const arr = extractJsonArray('说明文字\n[{"name":"a"},{"name":"b"}]');
    expect(arr).toHaveLength(2);
    expect(extractJsonArray('没有数组')).toEqual([]);
    expect(extractJsonArray('[ {bad json}')).toEqual([]);
  });

  it('extractJsonObject：提取对象；非对象抛错', () => {
    const obj = extractJsonObject('结果：\n{"name":"甲","n":1}');
    expect(obj).toEqual({ name: '甲', n: 1 });
    expect(() => extractJsonObject('[1,2,3]')).toThrow(/not a JSON object/);
  });

  it('coerceStringList：数组清洗、字符串单元素、其他返回 []', () => {
    expect(coerceStringList(['a', ' ', 'b'])).toEqual(['a', 'b']);
    expect(coerceStringList('  单独  ')).toEqual(['单独']);
    expect(coerceStringList('')).toEqual([]);
    expect(coerceStringList(42)).toEqual([]);
  });
});
