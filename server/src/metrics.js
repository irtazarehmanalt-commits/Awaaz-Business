import client from 'prom-client';

client.register.clear();
client.collectDefaultMetrics();

export const metrics = {
  registry: client.register,
  http: new client.Histogram({ name: 'http_request_seconds', help: 'API latency', labelNames: ['method', 'route', 'status'] }),
  events: new client.Counter({ name: 'consumer_events_total', help: 'Events handled', labelNames: ['group', 'outcome'] }),
  stage: new client.Histogram({ name: 'pipeline_stage_seconds', help: 'AI stage time', labelNames: ['stage'], buckets: [0.05, 0.25, 1, 3, 10, 30, 90] }),
  cache: new client.Counter({ name: 'summary_cache_total', help: 'Dashboard cache', labelNames: ['result'] }),
};
