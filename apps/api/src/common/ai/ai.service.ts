import { Global, Injectable, Logger, Module } from '@nestjs/common';
import { SubscriptionPlan } from '@prisma/client';
import { CacheService } from '../cache/cache.service';
import { PLANS } from '../plans';

/**
 * Thin client for the Anthropic Messages API, plus a per-student monthly quota.
 * With no ANTHROPIC_API_KEY the app still works: callers fall back to the
 * rule-based reviewer and templates.
 */
@Injectable()
export class AiService {
  private readonly log = new Logger(AiService.name);
  constructor(private readonly cache: CacheService) {}

  get available() {
    return !!process.env.ANTHROPIC_API_KEY;
  }

  private quotaKey(userId: string, now = new Date()) {
    return `hs:ai:${userId}:${now.toISOString().slice(0, 7)}`;
  }

  async usage(userId: string, plan: SubscriptionPlan) {
    const used = Number((await this.cache.redis.get(this.quotaKey(userId)).catch(() => null)) ?? 0);
    return { available: this.available, used, limit: PLANS[plan].aiPerMonth };
  }

  /** Reserves one AI call; false when the plan has none left this month. */
  async reserve(userId: string, plan: SubscriptionPlan, isStaff = false): Promise<boolean> {
    if (!this.available) return false;
    if (isStaff) return true;
    const limit = PLANS[plan].aiPerMonth;
    if (!limit) return false;
    const key = this.quotaKey(userId);
    const n = await this.cache.redis.incr(key);
    if (n === 1) await this.cache.redis.expire(key, 40 * 86_400);
    if (n > limit) {
      await this.cache.redis.decr(key);
      return false;
    }
    return true;
  }

  async refund(userId: string) {
    await this.cache.redis.decr(this.quotaKey(userId)).catch(() => undefined);
  }

  async complete(system: string, user: string, maxTokens = 1500): Promise<string> {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': process.env.ANTHROPIC_API_KEY ?? '',
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: process.env.AI_MODEL ?? 'claude-haiku-5-5',
        max_tokens: maxTokens,
        system,
        messages: [{ role: 'user', content: user }],
      }),
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) {
      const body = await res.text();
      this.log.error(`AI request failed: ${res.status} ${body.slice(0, 300)}`);
      throw new Error(`AI request failed (${res.status})`);
    }
    const data = (await res.json()) as { content: { type: string; text?: string }[] };
    return data.content.filter((c) => c.type === 'text').map((c) => c.text).join('').trim();
  }
}

@Global()
@Module({ providers: [AiService], exports: [AiService] })
export class AiModule {}
