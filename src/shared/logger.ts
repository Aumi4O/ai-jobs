function ts(): string {
  return new Date().toISOString();
}

export const logger = {
  info(message: string, meta?: Record<string, unknown>) {
    const metaText = meta && Object.keys(meta).length ? ` ${JSON.stringify(meta)}` : '';
    console.log(`[${ts()}] info: ${message}${metaText}`);
  },
  warn(message: string, meta?: Record<string, unknown>) {
    const metaText = meta && Object.keys(meta).length ? ` ${JSON.stringify(meta)}` : '';
    console.warn(`[${ts()}] warn: ${message}${metaText}`);
  },
  error(message: string, meta?: Record<string, unknown>) {
    const metaText = meta && Object.keys(meta).length ? ` ${JSON.stringify(meta)}` : '';
    console.error(`[${ts()}] error: ${message}${metaText}`);
  },
};


