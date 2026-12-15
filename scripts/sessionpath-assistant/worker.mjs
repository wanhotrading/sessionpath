import {DurableObject} from 'cloudflare:workers';
import {QuotaStore} from './quota.mjs';
import {createAssistantHandler} from './router.mjs';
import {reserveNews, handleNews} from './news-brief.mjs';

export class AssistantQuota extends DurableObject {
  async reserve({ip}) { return new QuotaStore(this.ctx.storage).reserve(ip); }
  async reserveNews(job) { return reserveNews(this.ctx.storage, job); }
}

const assistantFetch = createAssistantHandler();
export default {
  fetch(request, env, ctx) {
    if (new URL(request.url).pathname === '/api/news-brief') return handleNews(request, env);
    return assistantFetch(request, env, ctx);
  }
};
