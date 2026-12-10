// multer/busboy 默认按 Latin-1(ISO-8859-1) 逐字节解码 multipart 的 filename 与文本字段，
// 浏览器发出的 UTF-8 中文会被拆成 Latin-1 字符（如 `éÖﾟäﾟ`）；这里还原回 UTF-8。
// ASCII 原样返回，不做转换。
export function fixMultipartText(value?: string | null): string | undefined {
  if (typeof value !== 'string' || value.length === 0) return value ?? undefined;
  if (!/[\x80-\xFF]/.test(value)) return value;
  return Buffer.from(value, 'latin1').toString('utf8');
}
